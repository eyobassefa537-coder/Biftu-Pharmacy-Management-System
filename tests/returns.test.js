/*
 * Returns and refunds, plus the page clamp on the list endpoints.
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
  return d.toISOString().slice(0, 10);
};

async function signedIn(role = 'owner', username = `user${role}`) {
  await db.createStaff({ username, password: PASSWORD, role });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username, password: PASSWORD });
  assert.equal(login.status, 200, 'sign in must work');
  return client;
}

async function addMedicine(client, overrides = {}) {
  const res = await client.post('/api/medicines', {
    name: 'Paracetamol 500mg',
    unit: 'Tablet',
    selling_price: 10,
    purchase_cost: 6,
    min_stock_level: 10,
    ...overrides,
  });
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
  const res = await client.post('/api/sales', {
    client_reference: `ref-${Math.random().toString(36).slice(2, 12)}`,
    items: [{ medicine_id: medicineId, quantity }],
    payment_method: 'cash',
    ...extra,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

function newRef() {
  return `rt-${Math.random().toString(36).slice(2, 12)}`;
}

async function sendReturn(client, saleId, lines, extra = {}) {
  return client.post('/api/returns', {
    sale_id: saleId,
    client_reference: newRef(),
    reason: 'Customer brought the medicine back',
    refund_method: 'cash',
    items: lines,
    ...extra,
  });
}

async function stockOf(client, medicineId) {
  const res = await client.get(`/api/medicines/${medicineId}`);
  return res.body.data.stock_quantity;
}

test('1. a partial return restocks the batch and records the refund', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);
  const sale = await sell(client, med.id, 10);
  const lineId = sale.items[0].id;

  const res = await sendReturn(client, sale.id, [{ sale_item_id: lineId, quantity: 3, condition: 'sellable' }]);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.duplicate, false);
  assert.equal(res.body.sale_fully_returned, false);

  const data = res.body.data;
  assert.equal(data.receipt_no, sale.receipt_no);
  assert.equal(Number(data.refund_amount), 30);
  assert.equal(data.refund_method, 'cash');
  assert.equal(data.created_by_name, 'Test Staff');
  assert.equal(data.items[0].quantity, 3);
  assert.equal(data.items[0].item_condition, 'sellable');
  assert.equal(Number(data.items[0].restocked), 1);
  assert.equal(data.status, 'completed');
  assert.equal(data.refunds.length, 1);
  assert.equal(Number(data.refunds[0].amount), 30);

  assert.equal(await stockOf(client, med.id), 13);

  const movements = await client.get(`/api/inventory/movements?medicine_id=${med.id}&type=return`);
  assert.equal(movements.body.data.length, 1);
  assert.equal(movements.body.data[0].quantity_change, 3);
  assert.equal(movements.body.data[0].reference_type, 'return');

  const after = await client.get(`/api/returns/sale/${sale.id}`);
  assert.equal(after.status, 200);
  assert.equal(after.body.data.items[0].returned_quantity, 3);
  assert.equal(after.body.data.items[0].remaining_quantity, 7);
  assert.equal(Number(after.body.data.sale.refunded_amount), 30);

  const saleRow = await client.get(`/api/sales/${sale.id}`);
  assert.equal(saleRow.body.data.status, 'completed');
  assert.equal(saleRow.body.data.payment_status, 'paid');
});

test('2. a complete return closes the sale and refunds the rest', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 10);
  const lineId = sale.items[0].id;

  const first = await sendReturn(client, sale.id, [{ sale_item_id: lineId, quantity: 4, condition: 'sellable' }]);
  assert.equal(first.status, 201);

  const second = await sendReturn(client, sale.id, [{ sale_item_id: lineId, quantity: 6, condition: 'sellable' }]);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.sale_fully_returned, true);
  assert.equal(Number(second.body.data.refund_amount), 60);

  assert.equal(await stockOf(client, med.id), 10);

  const saleRow = await client.get(`/api/sales/${sale.id}`);
  assert.equal(saleRow.body.data.status, 'returned');
  assert.equal(saleRow.body.data.payment_status, 'refunded');

  const rows = await db.query('SELECT COUNT(*) AS c FROM refunds WHERE sale_id = ?', [sale.id]);
  assert.equal(rows[0].c, 2);

  const sendAgain = await sendReturn(client, sale.id, [{ sale_item_id: lineId, quantity: 1 }]);
  assert.equal(sendAgain.status, 409);
  assert.equal(sendAgain.body.code, 'invalid_sale');
});

test('3. the same return sent twice refunds and restocks once', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 6);
  const ref = 'return-once-0001';

  const first = await sendReturn(
    client,
    sale.id,
    [{ sale_item_id: sale.items[0].id, quantity: 2, condition: 'sellable' }],
    { client_reference: ref }
  );
  assert.equal(first.status, 201);
  assert.equal(first.body.duplicate, false);

  const second = await sendReturn(
    client,
    sale.id,
    [{ sale_item_id: sale.items[0].id, quantity: 2, condition: 'sellable' }],
    { client_reference: ref }
  );
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);

  assert.equal(await stockOf(client, med.id), 6);

  const returns = await db.query('SELECT COUNT(*) AS c FROM returns');
  assert.equal(returns[0].c, 1);
  const refunds = await db.query('SELECT COUNT(*) AS c FROM refunds');
  assert.equal(refunds[0].c, 1);
});

test('4. invalid return quantities are refused and change nothing', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);
  const sale = await sell(client, med.id, 5);
  const lineId = sale.items[0].id;

  const tooMany = await sendReturn(client, sale.id, [{ sale_item_id: lineId, quantity: 6 }]);
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.body.code, 'invalid_return_quantity');

  const zero = await sendReturn(client, sale.id, [{ sale_item_id: lineId, quantity: 0 }]);
  assert.equal(zero.status, 422);

  const empty = await sendReturn(client, sale.id, []);
  assert.equal(empty.status, 422);

  const otherSale = await sell(client, med.id, 2);
  const wrongLine = await sendReturn(client, sale.id, [{ sale_item_id: otherSale.items[0].id, quantity: 1 }]);
  assert.equal(wrongLine.status, 400);

  const duplicateLine = await sendReturn(client, sale.id, [
    { sale_item_id: lineId, quantity: 1 },
    { sale_item_id: lineId, quantity: 1 },
  ]);
  assert.equal(duplicateLine.status, 400);

  assert.equal(await stockOf(client, med.id), 13);
  const rows = await db.query('SELECT COUNT(*) AS c FROM returns');
  assert.equal(rows[0].c, 0);
});

test('5. the refund follows the discount the customer paid', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);
  const sale = await sell(client, med.id, 10, { discount: 10 });
  assert.equal(Number(sale.total), 90);

  const res = await sendReturn(client, sale.id, [{ sale_item_id: sale.items[0].id, quantity: 4 }]);
  assert.equal(res.status, 201);
  assert.equal(Number(res.body.data.refund_amount), 36);
});

test('6. damaged medicine is refunded but never goes back to stock', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 4);

  const res = await sendReturn(client, sale.id, [
    { sale_item_id: sale.items[0].id, quantity: 2, condition: 'damaged' },
  ]);
  assert.equal(res.status, 201);
  assert.equal(res.body.data.items[0].item_condition, 'damaged');
  assert.equal(Number(res.body.data.items[0].restocked), 0);
  assert.equal(Number(res.body.data.refund_amount), 20);

  assert.equal(await stockOf(client, med.id), 6);

  const movements = await client.get(`/api/inventory/movements?medicine_id=${med.id}&type=return`);
  assert.equal(movements.body.data.length, 0);
});

test('7. a batch that expired after the sale is not restocked', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 6, futureDate(30));
  const sale = await sell(client, med.id, 2);

  await db.query('UPDATE medicine_batches SET expiry_date = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE medicine_id = ?', [
    med.id,
  ]);

  const res = await sendReturn(client, sale.id, [
    { sale_item_id: sale.items[0].id, quantity: 2, condition: 'sellable' },
  ]);
  assert.equal(res.status, 201);
  assert.equal(Number(res.body.data.items[0].restocked), 0);
  assert.equal(res.body.data.items[0].item_condition, 'quarantine');
  /* The batch is expired, so the medicine has no sellable stock at all. */
  assert.equal(await stockOf(client, med.id), 0);
  const movements = await client.get(`/api/inventory/movements?medicine_id=${med.id}&type=return`);
  assert.equal(movements.body.data.length, 0);
});

test('8. return history lists the return with staff and refund', async () => {
  const client = await signedIn('pharmacist', 'pharm-returns');
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 5);
  const created = await sendReturn(client, sale.id, [{ sale_item_id: sale.items[0].id, quantity: 2 }]);
  assert.equal(created.status, 201);

  const list = await client.get('/api/returns');
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.data[0].return_no, created.body.data.return_no);
  assert.equal(list.body.data[0].receipt_no, sale.receipt_no);
  assert.equal(list.body.data[0].staff_name, 'Test Staff');
  assert.equal(Number(list.body.data[0].refund_amount), 20);

  const byReceipt = await client.get(`/api/returns?q=${encodeURIComponent(sale.receipt_no)}`);
  assert.equal(byReceipt.body.total, 1);
  const none = await client.get('/api/returns?q=RX-0000-000');
  assert.equal(none.body.total, 0);
  assert.equal(none.body.page, 1);
});

test('9. a cashier can read the return history but cannot refund', async () => {
  const owner = await signedIn('owner', 'owner-returns');
  const med = await addMedicine(owner);
  await stockIn(owner, med.id, 10);
  const sale = await sell(owner, med.id, 4);

  const cashier = await signedIn('cashier', 'cashier-returns');
  assert.equal((await cashier.get('/api/returns')).status, 200);

  const res = await cashier.post('/api/returns', {
    sale_id: sale.id,
    client_reference: newRef(),
    reason: 'Customer changed their mind',
    items: [{ sale_item_id: sale.items[0].id, quantity: 1 }],
  });
  assert.equal(res.status, 403);

  const anonymous = ctx.client();
  assert.equal((await anonymous.get('/api/returns')).status, 401);
});

test('10. a cancelled sale cannot take a return', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 4);
  await client.post(`/api/sales/${sale.id}/cancel`, { reason: 'Wrong medicine' });

  const res = await sendReturn(client, sale.id, [{ sale_item_id: sale.items[0].id, quantity: 2 }]);
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'invalid_sale');
});

test('11. a stale page moves to the last page on every list', async () => {
  const client = await signedIn();
  await addMedicine(client, { name: 'Alpha One' });
  await addMedicine(client, { name: 'Beta Two' });
  await addMedicine(client, { name: 'Gamma Three' });

  const medPage = await client.get('/api/medicines?limit=2&page=99');
  assert.equal(medPage.status, 200);
  assert.equal(medPage.body.total, 3);
  assert.equal(medPage.body.pages, 2);
  assert.equal(medPage.body.page, 2);
  assert.equal(medPage.body.data.length, 1);

  const filtered = await client.get('/api/medicines?limit=2&page=5&q=Alpha');
  assert.equal(filtered.body.total, 1);
  assert.equal(filtered.body.page, 1);
  assert.equal(filtered.body.data.length, 1);

  const salesPage = await client.get('/api/sales?limit=2&page=7');
  assert.equal(salesPage.body.page, 1);
  assert.equal(salesPage.body.total, 0);
  assert.equal(salesPage.body.data.length, 0);

  const returnsPage = await client.get('/api/returns?limit=2&page=9');
  assert.equal(returnsPage.body.page, 1);
  assert.equal(returnsPage.body.data.length, 0);

  const movements = await client.get('/api/inventory/movements?limit=2&page=99');
  assert.equal(movements.body.page, 1);
  assert.equal(movements.body.total, 0);

  const suppliers = await client.get('/api/suppliers?limit=2&page=99');
  assert.equal(suppliers.body.page, 1);

  const purchases = await client.get('/api/purchases?limit=2&page=99');
  assert.equal(purchases.body.page, 1);
});

test('12. a return after a delete-like shrink keeps a real page', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);

  const sales = [];
  for (let i = 0; i < 3; i += 1) {
    sales.push(await sell(client, med.id, 1));
  }
  for (const sale of sales) {
    await sendReturn(client, sale.id, [{ sale_item_id: sale.items[0].id, quantity: 1 }]);
  }

  const page2 = await client.get('/api/returns?limit=2&page=2');
  assert.equal(page2.body.total, 3);
  assert.equal(page2.body.pages, 2);
  assert.equal(page2.body.page, 2);
  assert.equal(page2.body.data.length, 1);

  const empty = await client.get('/api/returns?limit=2&page=2&q=RT-0000');
  assert.equal(empty.body.total, 0);
  assert.equal(empty.body.page, 1);
  assert.equal(empty.body.pages, 1);
  assert.equal(empty.body.data.length, 0);
});
