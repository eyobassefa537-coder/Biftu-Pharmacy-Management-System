/*
 * Financial reports: gross sales, refunds and net sales.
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
    min_stock_level: 5,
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

async function sendReturn(client, saleId, lineId, quantity, extra = {}) {
  return client.post('/api/returns', {
    sale_id: saleId,
    client_reference: `rt-${Math.random().toString(36).slice(2, 12)}`,
    reason: 'Customer brought the medicine back',
    refund_method: 'cash',
    items: [{ sale_item_id: lineId, quantity, condition: 'sellable' }],
    ...extra,
  });
}

test('1. the daily sales report subtracts refunds', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 40);

  const sale = await sell(client, med.id, 10);
  const back = await sendReturn(client, sale.id, sale.items[0].id, 3);
  assert.equal(back.status, 201);
  assert.equal(Number(back.body.data.refund_amount), 30);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.status, 200);
  assert.equal(report.body.totals.sale_count, 1);
  assert.equal(report.body.totals.gross_total, 100);
  assert.equal(report.body.totals.refund_total, 30);
  assert.equal(report.body.totals.net_total, 70);
  assert.equal(report.body.totals.total, 70);
  assert.equal(report.body.rows[0].refund_total, 30);
  assert.equal(report.body.rows[0].net_total, 70);

  const today = report.body.daily[0];
  assert.equal(today.sale_count, 1);
  assert.equal(today.gross_total, 100);
  assert.equal(today.refund_total, 30);
  assert.equal(today.net_total, 70);

  const list = await client.get('/api/sales');
  assert.equal(list.body.summary.gross_total, 100);
  assert.equal(list.body.summary.refund_total, 30);
  assert.equal(list.body.summary.total_sales, 70);
});

test('2. the monthly report subtracts refunds', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);

  const first = await sell(client, med.id, 6);
  const second = await sell(client, med.id, 4);
  await sendReturn(client, first.id, first.items[0].id, 2);
  await sendReturn(client, second.id, second.items[0].id, 4);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.body.monthly.length, 1);
  const month = report.body.monthly[0];
  assert.equal(month.gross_total, 100);
  assert.equal(month.refund_total, 60);
  assert.equal(month.net_total, 40);

  assert.equal(report.body.weekly.length, 1);
  assert.equal(report.body.weekly[0].net_total, 40);
  assert.equal(report.body.totals.net_total, 40);
});

test('3. several partial refunds on one sale are added, not doubled', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);
  const sale = await sell(client, med.id, 10);

  const one = await sendReturn(client, sale.id, sale.items[0].id, 2);
  const two = await sendReturn(client, sale.id, sale.items[0].id, 3);
  assert.equal(one.status, 201);
  assert.equal(two.status, 201);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.body.totals.gross_total, 100);
  assert.equal(report.body.totals.refund_total, 50);
  assert.equal(report.body.totals.net_total, 50);

  const dashboard = await client.get('/api/reports/dashboard');
  assert.equal(dashboard.body.today.gross_total, 100);
  assert.equal(dashboard.body.today.refund_total, 50);
  assert.equal(dashboard.body.today.total, 50);
});

test('4. a complete return gives zero net sales', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 5);

  await sendReturn(client, sale.id, sale.items[0].id, 5);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.body.totals.gross_total, 50);
  assert.equal(report.body.totals.refund_total, 50);
  assert.equal(report.body.totals.net_total, 0);

  const dashboard = await client.get('/api/reports/dashboard');
  assert.equal(dashboard.body.today.gross_total, 50);
  assert.equal(dashboard.body.today.refund_total, 50);
  assert.equal(dashboard.body.today.total, 0);
});

test('5. a duplicate return does not subtract twice', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);
  const sale = await sell(client, med.id, 10);
  const reference = 'report-duplicate-1';

  const first = await sendReturn(client, sale.id, sale.items[0].id, 4, { client_reference: reference });
  const second = await sendReturn(client, sale.id, sale.items[0].id, 4, { client_reference: reference });
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.body.totals.refund_total, 40);
  assert.equal(report.body.totals.net_total, 60);

  const rows = await db.query('SELECT COUNT(*) AS c FROM refunds');
  assert.equal(rows[0].c, 1);
});

test('6. cancelled sales are not counted as sales or as refunds', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);

  const kept = await sell(client, med.id, 3);
  const cancelled = await sell(client, med.id, 4);
  const cancel = await client.post(`/api/sales/${cancelled.id}/cancel`, { reason: 'Wrong medicine' });
  assert.equal(cancel.status, 200);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.body.totals.sale_count, 1);
  assert.equal(report.body.totals.cancelled_count, 1);
  assert.equal(report.body.totals.gross_total, 30);
  assert.equal(report.body.totals.refund_total, 0);
  assert.equal(report.body.totals.net_total, 30);
  assert.equal(report.body.daily[0].gross_total, 30);
  assert.equal(report.body.daily[0].net_total, 30);

  const dashboard = await client.get('/api/reports/dashboard');
  assert.equal(dashboard.body.today.sale_count, 1);
  assert.equal(dashboard.body.today.total, 30);
  assert.equal(Number(kept.total), 30);
});

test('7. the dashboard and the sales report agree', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);

  const first = await sell(client, med.id, 8);
  await sell(client, med.id, 2);
  await sendReturn(client, first.id, first.items[0].id, 3);

  const dashboard = await client.get('/api/reports/dashboard');
  const report = await client.get('/api/reports/sales');

  assert.equal(dashboard.body.today.gross_total, report.body.totals.gross_total);
  assert.equal(dashboard.body.today.refund_total, report.body.totals.refund_total);
  assert.equal(dashboard.body.today.total, report.body.totals.net_total);
  assert.equal(dashboard.body.month.gross_total, report.body.totals.gross_total);
  assert.equal(dashboard.body.month.total, report.body.totals.net_total);

  const cashierClient = await signedIn('cashier', 'cashier-reports');
  const cashierDash = await cashierClient.get('/api/reports/dashboard');
  assert.equal(cashierDash.body.today.total, report.body.totals.net_total);
  assert.equal(cashierDash.body.today.refund_total, report.body.totals.refund_total);
});

test('8. inventory valuation follows real stock, not refund money', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 20);
  const sale = await sell(client, med.id, 5);

  const before = await client.get('/api/reports/valuation');
  assert.equal(before.body.totals.quantity, 15);

  await sendReturn(client, sale.id, sale.items[0].id, 2, {});

  const after = await client.get('/api/reports/valuation');
  assert.equal(after.body.totals.quantity, 17);
  assert.equal(after.body.totals.cost_value, 17 * 6);
  assert.equal(after.body.totals.retail_value, 17 * 10);

  const inventory = await client.get('/api/reports/inventory');
  assert.equal(inventory.body.rows[0].quantity, 17);
  assert.equal(inventory.body.totals.cost_value, 17 * 6);
});
