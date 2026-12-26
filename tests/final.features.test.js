/*
 * Tests for the final features: settings (TIN and VAT), VAT on a sale,
 * sale notes, purchase draft and receive, customers, analytics and
 * notifications.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');

const PASSWORD = 'Secret#1234';
let ctx;

test.before(async () => {
  ctx = await start();
});

test.after(async () => {
  await ctx.close();
  await db.close();
});

test.beforeEach(async () => {
  await db.reset();
  authController.resetLimiter();
});

function today() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function futureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

async function signedIn(role = 'owner', username = `final-${role}`) {
  await db.createStaff({ username, password: PASSWORD, role, fullName: `Test ${role}` });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username, password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return client;
}

async function addMedicine(client, overrides = {}) {
  const res = await client.post('/api/medicines', {
    name: 'Amoxicillin 250mg',
    generic_name: 'Amoxicillin',
    brand_name: 'Amoxil',
    dosage_form: 'Capsule',
    strength: '250 mg',
    unit: 'Capsule',
    selling_price: 115,
    purchase_cost: 60,
    min_stock_level: 2,
    ...overrides,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

async function stockIn(client, medicineId, quantity) {
  const res = await client.post('/api/inventory/stock-in', {
    medicine_id: medicineId,
    quantity,
    expiry_date: futureDate(365),
    batch_number: `F-${Math.random().toString(36).slice(2, 8)}`,
    purchase_price: 60,
    selling_price: 115,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

async function sell(client, items, extra = {}) {
  return client.post('/api/sales', {
    client_reference: `ref-${Math.random().toString(36).slice(2, 12)}`,
    items,
    payment_method: 'cash',
    ...extra,
  });
}

async function supplier(client) {
  const res = await client.post('/api/suppliers', { name: 'Jimma Wholesale' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

/* ---------------- settings, TIN and VAT ---------------- */

test('settings: the owner reads the shop facts', async () => {
  const client = await signedIn();
  const res = await client.get('/api/settings');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, 'Biftu Pharmacy');
  assert.equal(res.body.data.currency, 'ETB');
  assert.equal(res.body.data.vat_registered, false);
  assert.equal(res.body.data.vat_rate, 0);
  assert.equal(res.body.data.tin, null);
});

test('settings: a TIN that is not digits is refused, a real format is kept', async () => {
  const client = await signedIn();
  const bad = await client.put('/api/settings', { name: 'Biftu Pharmacy', tin: 'ABC-123' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'invalid_tin');

  const good = await client.put('/api/settings', { name: 'Biftu Pharmacy', tin: '123 456 7890' });
  assert.equal(good.status, 200);
  assert.equal(good.body.data.tin, '1234567890');
});

test('settings: VAT cannot be turned on without a rate, and a rate is kept', async () => {
  const client = await signedIn();
  const missing = await client.put('/api/settings', { name: 'Biftu Pharmacy', vat_registered: true, vat_rate: 0 });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.code, 'missing_vat_rate');

  const good = await client.put('/api/settings', {
    name: 'Biftu Pharmacy',
    vat_registered: true,
    vat_rate: 15,
    tin: '1234567890',
  });
  assert.equal(good.status, 200);
  assert.equal(good.body.data.vat_registered, true);
  assert.equal(good.body.data.vat_rate, 15);

  const receipt = await client.get('/api/settings/receipt');
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.data.vat_rate, 15);
  assert.equal(receipt.body.data.tin, '1234567890');
});

test('settings: a cashier cannot change them', async () => {
  const client = await signedIn('cashier');
  assert.equal((await client.get('/api/settings')).status, 403);
  assert.equal((await client.put('/api/settings', { name: 'X' })).status, 403);
});

/* ---------------- VAT on a sale ---------------- */

test('a sale keeps the VAT of the moment, and VAT off means no VAT', async () => {
  const owner = await signedIn();
  const vatOn = await owner.put('/api/settings', {
    name: 'Biftu Pharmacy',
    vat_registered: true,
    vat_rate: 15,
  });
  assert.equal(vatOn.status, 200);

  const med = await addMedicine(owner);
  await stockIn(owner, med.id, 10);

  /* The shelf price 115 includes 15% VAT: 100 net + 15 VAT. */
  const sale = await sell(owner, [{ medicine_id: med.id, quantity: 1 }]);
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  assert.equal(sale.body.data.vat_rate, 15);
  assert.equal(sale.body.data.vat_amount, 15);
  assert.equal(sale.body.data.subtotal_excl_vat, 100);
  assert.equal(sale.body.data.total, 115);

  /* The old sale keeps its VAT after VAT is turned off. */
  await owner.put('/api/settings', { name: 'Biftu Pharmacy', vat_registered: false, vat_rate: 15 });
  const old = await owner.get(`/api/sales/${sale.body.data.id}`);
  assert.equal(old.body.data.vat_amount, 15);

  const sale2 = await sell(owner, [{ medicine_id: med.id, quantity: 1 }]);
  assert.equal(sale2.status, 201);
  assert.equal(sale2.body.data.vat_rate, 0);
  assert.equal(sale2.body.data.vat_amount, 0);
  assert.equal(sale2.body.data.total, 115);
});

test('a long sale note is refused, a note within the limit is kept', async () => {
  const owner = await signedIn();
  const med = await addMedicine(owner);
  await stockIn(owner, med.id, 5);

  const tooLong = await sell(owner, [{ medicine_id: med.id, quantity: 1 }], { note: 'x'.repeat(501) });
  assert.equal(tooLong.status, 422);

  const ok = await sell(owner, [{ medicine_id: med.id, quantity: 1 }], { note: 'Customer will collect at 5 pm.' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.note, 'Customer will collect at 5 pm.');
});

/* ---------------- purchases: draft then receive ---------------- */

test('a draft purchase adds no stock; receiving adds the stock once', async () => {
  const owner = await signedIn();
  const med = await addMedicine(owner);
  const shop = await supplier(owner);

  const draft = await owner.post('/api/purchases', {
    client_reference: 'purchase-ref-0001',
    status: 'draft',
    supplier_id: shop.id,
    items: [
      {
        medicine_id: med.id,
        quantity: 20,
        batch_number: 'DR-001',
        expiry_date: futureDate(400),
        purchase_price: 60,
        selling_price: 115,
      },
    ],
  });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  assert.equal(draft.body.data.status, 'draft');

  const before = await owner.get(`/api/medicines/${med.id}`);
  assert.equal(before.body.data.stock_quantity, 0, 'a draft must not add stock');

  const received = await owner.post(`/api/purchases/${draft.body.data.id}/receive`, {});
  assert.equal(received.status, 200, JSON.stringify(received.body));
  assert.equal(received.body.data.status, 'received');

  const after = await owner.get(`/api/medicines/${med.id}`);
  assert.equal(after.body.data.stock_quantity, 20);

  /* A second receive must not add the goods again. */
  const again = await owner.post(`/api/purchases/${draft.body.data.id}/receive`, {});
  assert.equal(again.status, 200);
  const final = await owner.get(`/api/medicines/${med.id}`);
  assert.equal(final.body.data.stock_quantity, 20);
});

test('purchase payment is recorded and the balance is shown', async () => {
  const owner = await signedIn();
  const med = await addMedicine(owner);
  const shop = await supplier(owner);

  const created = await owner.post('/api/purchases', {
    client_reference: 'purchase-ref-0002',
    supplier_id: shop.id,
    items: [
      {
        medicine_id: med.id,
        quantity: 10,
        batch_number: 'PAY-001',
        expiry_date: futureDate(400),
        purchase_price: 60,
        selling_price: 115,
      },
    ],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.payment_status, 'unpaid');

  const paid = await owner.put(`/api/purchases/${created.body.data.id}/payment`, {
    paid_amount: 300,
    payment_method: 'telebirr',
  });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.data.payment_status, 'partial');
  assert.equal(paid.body.data.paid_amount, 300);

  const list = await owner.get('/api/purchases');
  assert.equal(list.body.summary.unpaid_total, 300);
});

/* ---------------- customers ---------------- */

test('staff with permission read customers, a cashier cannot', async () => {
  const owner = await signedIn();
  const person = await db.createCustomer({ fullName: 'Marta Bekele', phone: '+251911000111' });

  const list = await owner.get('/api/customers');
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.data[0].full_name, 'Marta Bekele');
  assert.equal(list.body.data[0].password_hash, undefined);

  const found = await owner.get('/api/customers?q=marta');
  assert.equal(found.body.total, 1);

  const detail = await owner.get(`/api/customers/${person.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.phone, '+251911000111');
  assert.ok(Array.isArray(detail.body.data.sales));

  const cashier = await signedIn('cashier', 'final-cashier-2');
  assert.equal((await cashier.get('/api/customers')).status, 403);
});

test('a customer record needs a signed-in staff member', async () => {
  const person = await db.createCustomer({ fullName: 'Hidden Person' });
  const guest = ctx.client();
  assert.equal((await guest.get('/api/customers')).status, 401);
  assert.equal((await guest.get(`/api/customers/${person.id}`)).status, 401);
});

/* ---------------- analytics ---------------- */

test('the sales analytics matches the test transactions', async () => {
  const owner = await signedIn();
  const medA = await addMedicine(owner, { name: 'Cough Syrup', selling_price: 100, purchase_cost: 40 });
  const medB = await addMedicine(owner, { name: 'Vitamin C', selling_price: 50, purchase_cost: 20 });
  const idle = await addMedicine(owner, { name: 'Never Sold', selling_price: 30, purchase_cost: 10 });
  await stockIn(owner, medA.id, 10);
  await stockIn(owner, medB.id, 10);

  const saleA = await sell(owner, [
    { medicine_id: medA.id, quantity: 2 },
    { medicine_id: medB.id, quantity: 1 },
  ]);
  assert.equal(saleA.status, 201, JSON.stringify(saleA.body));
  const saleB = await sell(owner, [{ medicine_id: medA.id, quantity: 1 }]);
  assert.equal(saleB.status, 201);

  const report = await owner.get(`/api/reports/analytics?from=${today()}&to=${today()}&limit=all`);
  assert.equal(report.status, 200, JSON.stringify(report.body));
  assert.equal(report.body.items.length, 2);
  assert.equal(report.body.totals.revenue, 350);
  assert.equal(report.body.totals.transactions, 2);
  assert.equal(report.body.totals.items_sold, 4);

  const first = report.body.items[0];
  assert.equal(first.name, 'Cough Syrup');
  assert.equal(first.quantity, 3);
  assert.equal(first.revenue, 300);
  assert.equal(first.transactions, 2);
  /* The batch cost is 60 per unit from stock-in, so 3 sold cost 180. */
  assert.equal(first.cost, 180);
  assert.equal(first.profit, 120);
  assert.equal(first.percent_of_revenue, 85.71);
  assert.equal(first.current_stock, 7);

  const detail = await owner.get(`/api/reports/analytics/medicines/${medA.id}?from=${today()}&to=${today()}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.item.quantity, 3);
  assert.ok(Array.isArray(detail.body.batches));

  const noSales = await owner.get(`/api/reports/no-sales?from=${today()}&to=${today()}`);
  assert.equal(noSales.status, 200);
  assert.ok(noSales.body.rows.some((row) => row.name === 'Never Sold'));
  assert.equal(noSales.body.rows.some((row) => row.name === 'Vitamin C'), false);

  const slow = await owner.get(`/api/reports/slow-moving?from=${today()}&to=${today()}`);
  assert.equal(slow.status, 200);
  assert.equal(slow.body.rows.length, 2);
  assert.ok(idle.id);

  const profit = await owner.get(`/api/reports/profit?from=${today()}&to=${today()}&group=day`);
  assert.equal(profit.status, 200);
  assert.equal(profit.body.totals.revenue, 350);
  assert.equal(profit.body.totals.vat, 0);
  /* 4 units cost 60 each: 240. 350 - 240 = 110. */
  assert.equal(profit.body.totals.cost, 240);
  assert.equal(profit.body.totals.profit, 110);
  assert.equal(profit.body.rows.length, 1);
});

test('analytics: a refund lowers revenue and profit', async () => {
  const owner = await signedIn();
  const med = await addMedicine(owner, { selling_price: 115, purchase_cost: 60 });
  await stockIn(owner, med.id, 10);
  const sale = await sell(owner, [{ medicine_id: med.id, quantity: 2 }]);
  assert.equal(sale.status, 201);
  const item = sale.body.data.items[0];

  const returned = await owner.post('/api/returns', {
    client_reference: 'return-ref-0001',
    sale_id: sale.body.data.id,
    reason: 'Customer changed their mind',
    items: [{ sale_item_id: item.id, quantity: 1, condition: 'sellable' }],
    refund_method: 'cash',
  });
  assert.equal(returned.status, 201, JSON.stringify(returned.body));

  const report = await owner.get(`/api/reports/analytics?from=${today()}&to=${today()}&limit=all`);
  assert.equal(report.status, 200);
  /* 2 x 115 sold, 115 refunded, so 115 stays as revenue. */
  assert.equal(report.body.totals.revenue, 115);
  assert.equal(report.body.totals.refunds, 115);
  /* Cost is 60 sold minus the 60 that went back to the shelf. */
  assert.equal(report.body.totals.cost, 60);
  assert.equal(report.body.totals.profit, 55);
});

test('analytics needs reports.view', async () => {
  const cashier = await signedIn('cashier');
  assert.equal((await cashier.get('/api/reports/analytics')).status, 403);
  assert.equal((await cashier.get('/api/reports/profit')).status, 403);
});

/* ---------------- notifications ---------------- */

test('notifications show low stock and a draft purchase, with counts', async () => {
  const owner = await signedIn();
  const med = await addMedicine(owner, { min_stock_level: 10 });
  await stockIn(owner, med.id, 4);

  const shop = await supplier(owner);
  await owner.post('/api/purchases', {
    client_reference: 'purchase-ref-0003',
    status: 'draft',
    supplier_id: shop.id,
    items: [
      {
        medicine_id: med.id,
        quantity: 5,
        batch_number: 'NOTE-001',
        expiry_date: futureDate(400),
        purchase_price: 60,
        selling_price: 115,
      },
    ],
  });

  const res = await owner.get('/api/notifications');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.counts.low_stock, 1);
  assert.equal(res.body.counts.pending_purchases, 1);
  assert.ok(res.body.items.some((item) => item.kind === 'low_stock' && item.action.view));
  assert.ok(res.body.items.some((item) => item.kind === 'pending_purchase'));

  const count = await owner.get('/api/notifications/count');
  assert.equal(count.status, 200);
  assert.equal(count.body.counts.low_stock, 1);

  const cashier = await signedIn('cashier', 'final-cashier-3');
  const cashierView = await cashier.get('/api/notifications');
  assert.equal(cashierView.status, 200);
});
