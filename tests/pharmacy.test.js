/*
 * Medicine, stock, sale, purchase and report tests.
 * Each test uses the real server, the real test database and the real routes.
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

const futureDate = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
};

async function signedIn(role = 'owner', username = `user${role}`) {
  await db.createStaff({ username, password: PASSWORD, role });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username, password: PASSWORD });
  assert.equal(login.status, 200, 'sign in must work');
  return client;
}

async function addMedicine(client, overrides = {}) {
  const body = {
    name: 'Paracetamol 500mg',
    generic_name: 'Paracetamol',
    brand_name: 'Panadol',
    dosage_form: 'Tablet',
    strength: '500 mg',
    unit: 'Tablet',
    selling_price: 10,
    purchase_cost: 6,
    min_stock_level: 10,
    ...overrides,
  };
  const res = await client.post('/api/medicines', body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

async function stockIn(client, medicineId, quantity, expiry = futureDate(365)) {
  const res = await client.post('/api/inventory/stock-in', {
    medicine_id: medicineId,
    quantity,
    expiry_date: expiry,
    batch_number: `B-${Math.random().toString(36).slice(2, 8)}`,
    purchase_price: 6,
    selling_price: 10,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

async function sell(client, medicineId, quantity, extra = {}) {
  return client.post('/api/sales', {
    client_reference: `ref-${Math.random().toString(36).slice(2, 12)}`,
    items: [{ medicine_id: medicineId, quantity }],
    payment_method: 'cash',
    ...extra,
  });
}

test('1. add a medicine and read it back', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  assert.ok(med.code);
  assert.equal(med.name, 'Paracetamol 500mg');
  assert.equal(med.stock_quantity, 0);
  assert.equal(med.stock_status, 'out_of_stock');

  const found = await client.get('/api/medicines?q=paracetamol');
  assert.equal(found.status, 200);
  assert.equal(found.body.total, 1);
  assert.equal(found.body.data[0].code, med.code);
});

test('2. edit medicine information', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  const res = await client.put(`/api/medicines/${med.id}`, {
    name: 'Paracetamol 500mg Extra',
    selling_price: 12,
    min_stock_level: 15,
    unit: 'Tablet',
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, 'Paracetamol 500mg Extra');
  assert.equal(res.body.data.selling_price, 12);
  assert.equal(res.body.data.min_stock_level, 15);
});

test('3 to 6. sell one, then many, and check the exact remaining stock', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 30);

  const one = await sell(client, med.id, 1);
  assert.equal(one.status, 201, JSON.stringify(one.body));
  assert.equal(one.body.stock_updates[0].quantity_sold, 1);
  assert.equal(one.body.stock_updates[0].previous_stock, 30);
  assert.equal(one.body.stock_updates[0].remaining_stock, 29);
  assert.equal(one.body.stock_updates[0].status, 'In stock');

  const five = await sell(client, med.id, 5);
  assert.equal(five.status, 201);
  assert.equal(five.body.stock_updates[0].remaining_stock, 24);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 24);
  assert.equal(detail.body.data.stock_status, 'in_stock');

  const batch = await db.query('SELECT quantity_available FROM medicine_batches WHERE medicine_id = ?', [med.id]);
  assert.equal(Number(batch[0].quantity_available), 24);
});

test('7. a sale that reaches the minimum shows a low-stock alert', async () => {
  const client = await signedIn();
  const med = await addMedicine(client, { min_stock_level: 10 });
  await stockIn(client, med.id, 14);

  const sale = await sell(client, med.id, 10);
  assert.equal(sale.status, 201);
  assert.equal(sale.body.stock_updates[0].remaining_stock, 4);
  assert.equal(sale.body.stock_updates[0].status, 'Low stock');
  assert.equal(sale.body.low_stock_alerts.length, 1);
  assert.equal(sale.body.low_stock_alerts[0].type, 'low_stock');
  assert.equal(sale.body.low_stock_alerts[0].remaining_stock, 4);
  assert.equal(sale.body.low_stock_alerts[0].min_stock_level, 10);

  const alerts = await client.get('/api/notifications/alerts');
  assert.equal(alerts.status, 200);
  assert.equal(alerts.body.counts.low_stock, 1);
  assert.equal(alerts.body.low_stock[0].code, med.code);
});

test('8. selling the last units gives an out-of-stock alert', async () => {
  const client = await signedIn();
  const med = await addMedicine(client, { min_stock_level: 5 });
  await stockIn(client, med.id, 3);

  const sale = await sell(client, med.id, 3);
  assert.equal(sale.status, 201);
  assert.equal(sale.body.stock_updates[0].remaining_stock, 0);
  assert.equal(sale.body.stock_updates[0].status, 'Out of stock');
  assert.equal(sale.body.low_stock_alerts[0].type, 'out_of_stock');

  const alerts = await client.get('/api/notifications/alerts');
  assert.equal(alerts.body.counts.out_of_stock, 1);
  assert.equal(alerts.body.low_stock.length, 0);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_status, 'out_of_stock');
});

test('9. a sale above the available stock is refused and changes nothing', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 2);

  const sale = await sell(client, med.id, 5);
  assert.equal(sale.status, 409);
  assert.equal(sale.body.code, 'insufficient_stock');

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 2);

  const sales = await db.query('SELECT COUNT(*) AS c FROM sales');
  assert.equal(sales[0].c, 0);
});

test('10. a cancelled sale puts the exact stock back', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);

  const sale = await sell(client, med.id, 6);
  assert.equal(sale.body.stock_updates[0].remaining_stock, 14);

  const cancel = await client.post(`/api/sales/${sale.body.data.id}/cancel`, { reason: 'Wrong medicine' });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.data.status, 'cancelled');

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 20);

  const movements = await client.get(`/api/inventory/movements?medicine_id=${med.id}`);
  assert.equal(movements.body.data[0].type, 'return');
  assert.equal(movements.body.data[0].quantity_change, 6);
});

test('11. the same checkout sent twice deducts stock once', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);

  const ref = 'checkout-0001';
  const first = await sell(client, med.id, 3, { client_reference: ref });
  assert.equal(first.status, 201);
  assert.equal(first.body.duplicate, false);

  const second = await sell(client, med.id, 3, { client_reference: ref });
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 7);

  const rows = await db.query('SELECT COUNT(*) AS c FROM sales');
  assert.equal(rows[0].c, 1);
});

test('11b. a sale without a reference is refused', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);

  const res = await client.post('/api/sales', {
    items: [{ medicine_id: med.id, quantity: 2 }],
    payment_method: 'cash',
  });
  assert.equal(res.status, 422);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 10);

  const rows = await db.query('SELECT COUNT(*) AS c FROM sales');
  assert.equal(rows[0].c, 0);
});

test('11c. two different references make two separate sales', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);

  const first = await sell(client, med.id, 2, { client_reference: 'checkout-aaaa-1' });
  const second = await sell(client, med.id, 2, { client_reference: 'checkout-bbbb-2' });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(second.body.duplicate, false);
  assert.notEqual(first.body.data.id, second.body.data.id);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 6);

  const rows = await db.query('SELECT COUNT(*) AS c FROM sales');
  assert.equal(rows[0].c, 2);
});

test('11d. a refused sale leaves nothing behind and frees its reference', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 2);

  const ref = 'checkout-refused-1';
  const refused = await sell(client, med.id, 5, { client_reference: ref });
  assert.equal(refused.status, 409);

  const empty = await db.query('SELECT COUNT(*) AS c FROM sale_items');
  assert.equal(empty[0].c, 0);
  const payments = await db.query('SELECT COUNT(*) AS c FROM payments');
  assert.equal(payments[0].c, 0);
  const movements = await db.query("SELECT COUNT(*) AS c FROM stock_movements WHERE type = 'sale'");
  assert.equal(movements[0].c, 0);

  /* The same reference works once the sale fits the stock. */
  await stockIn(client, med.id, 5);
  const ok = await sell(client, med.id, 5, { client_reference: ref });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.duplicate, false);
});

test('11e. a cashier gets a small dashboard and no reports', async () => {
  const owner = await signedIn('owner', 'owner2');
  const med = await addMedicine(owner);
  await stockIn(owner, med.id, 10);
  await sell(owner, med.id, 2);

  const cashier = await signedIn('cashier', 'cashier2');
  const dashboard = await cashier.get('/api/reports/dashboard');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.scope, 'cashier');
  assert.equal(dashboard.body.today.sale_count, 1);
  assert.equal(Number(dashboard.body.today.total), 20);
  assert.equal(dashboard.body.recent_sales.length, 1);
  assert.equal(dashboard.body.recent_sales[0].receipt_no.startsWith('RX-'), true);
  assert.equal(dashboard.body.available_medicines, 1);
  assert.equal(typeof dashboard.body.alerts.counts.low_stock, 'number');
  assert.equal(dashboard.body.month, undefined);
  assert.equal(dashboard.body.medicines, undefined);

  assert.equal((await cashier.get('/api/reports/sales')).status, 403);
  assert.equal((await cashier.get('/api/reports/valuation')).status, 403);
});

test('11f. the medicine total matches the stock filter and the page', async () => {
  const client = await signedIn();
  await addMedicine(client, { name: 'Out One' });
  await addMedicine(client, { name: 'Out Two' });
  const low = await addMedicine(client, { name: 'Low One', min_stock_level: 10 });
  await stockIn(client, low.id, 3);
  const full = await addMedicine(client, { name: 'Full One', min_stock_level: 10 });
  await stockIn(client, full.id, 20);

  /* An expired batch on the low-stock medicine. */
  await db.pool.query(
    `INSERT INTO medicine_batches
      (medicine_id, batch_number, expiry_date, quantity_received, quantity_available,
       purchase_price, selling_price, status, received_at)
     VALUES (?, 'OLD-2', DATE_SUB(CURDATE(), INTERVAL 5 DAY), 4, 4, 6, 10, 'active', NOW())`,
    [low.id]
  );

  const out = await client.get('/api/medicines?stock=out');
  assert.equal(out.body.total, 2);
  assert.equal(out.body.data.length, 2);
  assert.equal(out.body.pages, 1);

  const lowRes = await client.get('/api/medicines?stock=low');
  assert.equal(lowRes.body.total, 1);
  assert.equal(lowRes.body.data.length, 1);
  assert.equal(lowRes.body.data[0].name, 'Low One');

  const expired = await client.get('/api/medicines?stock=expired');
  assert.equal(expired.body.total, 1);
  assert.equal(expired.body.data[0].name, 'Low One');

  const page1 = await client.get('/api/medicines?stock=out&limit=1&page=1');
  assert.equal(page1.body.total, 2);
  assert.equal(page1.body.pages, 2);
  assert.equal(page1.body.data.length, 1);
  const page2 = await client.get('/api/medicines?stock=out&limit=1&page=2');
  assert.equal(page2.body.total, 2);
  assert.equal(page2.body.data.length, 1);
  assert.notEqual(page1.body.data[0].id, page2.body.data[0].id);

  const search = await client.get('/api/medicines?q=One&limit=2&page=2');
  assert.equal(search.body.total, 3);
  assert.equal(search.body.pages, 2);
  assert.equal(search.body.data.length, 1);
});

test('12. a received purchase adds stock and a batch', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);

  const supplier = await client.post('/api/suppliers', { name: 'Jimma Pharma Supply', phone: '+251911000111' });
  assert.equal(supplier.status, 201);

  const purchase = await client.post('/api/purchases', {
    client_reference: 'purchase-test-0001',
    supplier_id: supplier.body.data.id,
    supplier_invoice_no: 'INV-8891',
    items: [
      {
        medicine_id: med.id,
        batch_number: 'LOT-9001',
        quantity: 40,
        expiry_date: futureDate(500),
        purchase_price: 6,
        selling_price: 10,
      },
    ],
  });
  assert.equal(purchase.status, 201, JSON.stringify(purchase.body));
  assert.equal(purchase.body.data.status, 'received');
  assert.equal(Number(purchase.body.data.total), 240);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 40);
  assert.equal(detail.body.data.batches[0].batch_number, 'LOT-9001');

  const movements = await client.get(`/api/inventory/movements?medicine_id=${med.id}&type=purchase`);
  assert.equal(movements.body.data[0].quantity_change, 40);
  assert.equal(movements.body.data[0].reference_type, 'purchase');
});

test('13. expired stock is reported and cannot be sold', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);

  const [batch] = await db.pool.query(
    `INSERT INTO medicine_batches
      (medicine_id, batch_number, expiry_date, quantity_received, quantity_available,
       purchase_price, selling_price, status, received_at)
     VALUES (?, 'OLD-1', DATE_SUB(CURDATE(), INTERVAL 10 DAY), 5, 5, 6, 10, 'active', NOW())`,
    [med.id]
  );
  assert.ok(batch.insertId);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 0);
  assert.equal(detail.body.data.expired_quantity, 5);

  const alerts = await client.get('/api/inventory/alerts');
  assert.equal(alerts.body.counts.expired, 1);
  assert.equal(alerts.body.expired[0].code, med.code);

  const sale = await sell(client, med.id, 1);
  assert.equal(sale.status, 409);
  assert.equal(sale.body.code, 'insufficient_stock');
});

test('13b. stock that expires soon appears in the near-expiry list', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 8, futureDate(20));

  const alerts = await client.get('/api/inventory/alerts');
  assert.equal(alerts.body.counts.expiring, 1);
  assert.equal(alerts.body.expiring[0].days_to_expiry, 20);

  const report = await client.get('/api/reports/expiring');
  assert.equal(report.status, 200);
  assert.equal(report.body.rows.length, 1);
});

test('14. a cashier cannot add a medicine but can sell', async () => {
  const owner = await signedIn('owner', 'owner1');
  const med = await addMedicine(owner);
  await stockIn(owner, med.id, 10);

  const cashier = await signedIn('cashier', 'cashier1');

  const forbidden = await cashier.post('/api/medicines', { name: 'Fake', selling_price: 5 });
  assert.equal(forbidden.status, 403);

  const allowed = await sell(cashier, med.id, 2);
  assert.equal(allowed.status, 201);

  const adjust = await cashier.post('/api/inventory/adjust', {
    medicine_id: med.id,
    quantity_change: 5,
    reason: 'Found extra stock',
  });
  assert.equal(adjust.status, 403);

  const reports = await cashier.get('/api/reports/sales');
  assert.equal(reports.status, 403);
});

test('15. the inventory history shows the reason, staff and sale reference', async () => {
  const client = await signedIn('pharmacist', 'pharmacist1');
  const med = await addMedicine(client, { selling_price: 10 });
  await stockIn(client, med.id, 10);

  const sale = await sell(client, med.id, 4);
  assert.equal(sale.status, 201);

  const rows = await client.get(`/api/inventory/movements?medicine_id=${med.id}`);
  assert.equal(rows.status, 200);
  const stockInRow = rows.body.data.find((r) => r.type === 'purchase');
  const saleRow = rows.body.data.find((r) => r.type === 'sale');

  assert.ok(stockInRow);
  assert.equal(stockInRow.quantity_before, 0);
  assert.equal(stockInRow.quantity_after, 10);
  assert.equal(stockInRow.staff_name, 'Test Staff');

  assert.ok(saleRow);
  assert.equal(saleRow.quantity_change, -4);
  assert.equal(saleRow.quantity_before, 10);
  assert.equal(saleRow.quantity_after, 6);
  assert.equal(saleRow.staff_name, 'Test Staff');
  assert.equal(saleRow.reference_type, 'sale');
  assert.equal(saleRow.reference_no, sale.body.data.receipt_no);

  const adjust = await client.post('/api/inventory/adjust', {
    medicine_id: med.id,
    quantity_change: 2,
    expiry_date: futureDate(300),
    reason: 'Free samples received',
  });
  assert.equal(adjust.status, 200, JSON.stringify(adjust.body));
  assert.equal(adjust.body.data.remaining_stock, 8);
  assert.equal(adjust.body.data.stock_status, 'low_stock');
});

test('16. a manual adjustment without a reason is refused', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 5);

  const res = await client.post('/api/inventory/adjust', { medicine_id: med.id, quantity_change: -2, reason: 'x' });
  assert.equal(res.status, 422);

  const negative = await client.post('/api/inventory/adjust', {
    medicine_id: med.id,
    quantity_change: -99,
    reason: 'Broken tablets',
  });
  assert.equal(negative.status, 409);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 5);
});

test('17. reports return usable data', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 3);
  await client.post('/api/sales', {
    client_reference: 'ref-report-0001',
    items: [{ medicine_id: med.id, quantity: 3 }],
    payment_method: 'cash',
  });

  const inventory = await client.get('/api/reports/inventory');
  assert.equal(inventory.status, 200);
  assert.equal(inventory.body.rows.length, 1);

  const low = await client.get('/api/reports/low-stock');
  assert.equal(low.body.rows.length, 0);
  const out = await client.get('/api/reports/out-of-stock');
  assert.equal(out.body.rows.length, 1);

  const sales = await client.get('/api/reports/sales');
  assert.equal(sales.body.totals.sale_count, 1);
  assert.equal(sales.body.totals.total, 30);

  const valuation = await client.get('/api/reports/valuation');
  assert.equal(valuation.status, 200);
  assert.equal(valuation.body.totals.cost_value, 0);

  const dashboard = await client.get('/api/reports/dashboard');
  assert.equal(dashboard.status, 200);
  assert.equal(Number(dashboard.body.today.total), 30);
  assert.equal(dashboard.body.alerts.counts.out_of_stock, 1);
});

test('18. a disabled medicine cannot be sold', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 5);

  const off = await client.patch(`/api/medicines/${med.id}/status`, { is_active: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.data.is_active, false);

  const sale = await sell(client, med.id, 1);
  assert.equal(sale.status, 400);
});
