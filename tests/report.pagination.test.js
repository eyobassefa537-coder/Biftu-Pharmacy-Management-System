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

async function signedIn() {
  await db.createStaff({ username: 'owner1', password: PASSWORD, role: 'owner' });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username: 'owner1', password: PASSWORD });
  assert.equal(login.status, 200);
  return client;
}

async function addMedicine(client) {
  const res = await client.post('/api/medicines', { name: 'Report Medicine', selling_price: 10 });
  assert.equal(res.status, 201);
  return res.body.data;
}

async function stockIn(client, medicineId, quantity) {
  const res = await client.post('/api/inventory/stock-in', {
    medicine_id: medicineId,
    quantity,
    expiry_date: '2030-01-01',
    batch_number: `B-${Math.random().toString(36).slice(2, 8)}`,
    purchase_price: 6,
    selling_price: 10,
  });
  assert.equal(res.status, 201);
}

test('sales report paginates and keeps accurate totals', async () => {
  const client = await signedIn();
  const medicine = await addMedicine(client);
  await stockIn(client, medicine.id, 10);

  for (let i = 0; i < 5; i++) {
    const sale = await client.post('/api/sales', {
      client_reference: `ref-page-${i}`,
      items: [{ medicine_id: medicine.id, quantity: 1 }],
      payment_method: 'cash',
    });
    assert.equal(sale.status, 201);
  }

  const page = await client.get('/api/reports/sales?page=2&limit=2');
  assert.equal(page.status, 200);
  assert.equal(page.body.rows.length, 2);
  assert.equal(page.body.total, 5);
  assert.equal(page.body.pages, 3);
  assert.equal(page.body.page, 2);
  assert.equal(page.body.totals.sale_count, 5);
  assert.equal(page.body.totals.total, 50);
});

test('stock movement report paginates', async () => {
  const client = await signedIn();
  const medicine = await addMedicine(client);
  await stockIn(client, medicine.id, 3);

  const page = await client.get('/api/reports/stock-movements?page=1&limit=1');
  assert.equal(page.status, 200);
  assert.equal(page.body.rows.length, 1);
  assert.ok(page.body.total >= 1);
  assert.ok(page.body.pages >= 1);
});

test('purchase report paginates', async () => {
  const client = await signedIn();
  const supplier = await client.post('/api/suppliers', { name: 'Supplier One' });
  assert.equal(supplier.status, 201);

  const medicine = await addMedicine(client);
  for (let i = 0; i < 3; i++) {
    const purchase = await client.post('/api/purchases', {
      client_reference: `ref-purchase-${i}`,
      supplier_id: supplier.body.data.id,
      order_date: '2026-12-12',
      items: [{ medicine_id: medicine.id, quantity: 1, unit_cost: 5, expiry_date: '2030-01-01' }],
    });
    assert.equal(purchase.status, 201);
  }

  const page = await client.get('/api/reports/purchases?page=2&limit=1');
  assert.equal(page.status, 200);
  assert.equal(page.body.rows.length, 1);
  assert.equal(page.body.total, 3);
  assert.equal(page.body.pages, 3);
});