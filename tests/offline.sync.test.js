const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');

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
  customerController.resetLimiter();
});

let medSeq = 0;

async function addMedicine(name, price, qty) {
  medSeq += 1;
  const [med] = await db.pool.query(
    `INSERT INTO medicines (code, name, generic_name, selling_price, requires_prescription, is_active)
     VALUES (?, ?, ?, ?, 0, 1)`,
    [`OFF-${medSeq}`, name, name, price]
  );
  if (qty > 0) {
    await db.pool.query(
      `INSERT INTO medicine_batches
        (medicine_id, batch_number, expiry_date, quantity_received, quantity_available, status)
       VALUES (?, 'B1', '2030-12-31', ?, ?, 'active')`,
      [med.insertId, qty, qty]
    );
  }
  return med.insertId;
}

async function stockOf(medicineId) {
  const rows = await db.query(
    `SELECT COALESCE(SUM(quantity_available), 0) AS total FROM medicine_batches WHERE medicine_id = ?`,
    [medicineId]
  );
  return Number(rows[0].total);
}

async function signedIn() {
  const staff = await db.createStaff({ role: 'owner' });
  const client = ctx.client();
  const res = await client.post('/api/auth/login', { username: staff.username, password: staff.password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return client;
}

test('migration 012 adds the offline reference column and unique key', async () => {
  const cols = await db.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_movements' AND COLUMN_NAME = 'client_reference'`
  );
  assert.equal(cols.length, 1);

  const idx = await db.query(
    `SELECT NON_UNIQUE FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_movements' AND INDEX_NAME = 'uq_stock_client_ref'`
  );
  assert.equal(idx.length, 1);
  assert.equal(Number(idx[0].NON_UNIQUE), 0);
});

test('a repeated stock-in reference adds stock once', async () => {
  const client = await signedIn();
  const medId = await addMedicine('Amoxicillin', 20, 0);
  const body = {
    medicine_id: medId,
    quantity: 5,
    expiry_date: '2030-12-31',
    batch_number: 'OFF-IN-1',
    purchase_price: 10,
    selling_price: 20,
    reason: 'Offline stock in',
    client_reference: 'offline-stockin-0001',
  };

  const first = await client.post('/api/inventory/stock-in', body);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.data.remaining_stock, 5);

  const second = await client.post('/api/inventory/stock-in', body);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.data.duplicate, true);
  assert.equal(second.body.data.remaining_stock, 5);

  assert.equal(await stockOf(medId), 5);
  const moves = await db.query('SELECT COUNT(*) AS c FROM stock_movements WHERE client_reference = ?', [
    'offline-stockin-0001',
  ]);
  assert.equal(Number(moves[0].c), 1);
  const batches = await db.query('SELECT COUNT(*) AS c FROM medicine_batches WHERE medicine_id = ?', [medId]);
  assert.equal(Number(batches[0].c), 1);
});

test('a repeated stock adjustment reference changes stock once', async () => {
  const client = await signedIn();
  const medId = await addMedicine('Ibuprofen', 8, 10);
  const body = {
    medicine_id: medId,
    quantity_change: -2,
    reason: 'Broken tablets found',
    client_reference: 'offline-adjust-0001',
  };

  const first = await client.post('/api/inventory/adjust', body);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.data.remaining_stock, 8);

  const second = await client.post('/api/inventory/adjust', body);
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.data.duplicate, true);
  assert.equal(second.body.data.remaining_stock, 8);

  assert.equal(await stockOf(medId), 8);
  const moves = await db.query('SELECT COUNT(*) AS c FROM stock_movements WHERE client_reference = ?', [
    'offline-adjust-0001',
  ]);
  assert.equal(Number(moves[0].c), 1);
});

test('a repeated sale reference is saved once (offline retry)', async () => {
  const client = await signedIn();
  const medId = await addMedicine('Paracetamol', 12.5, 10);
  const body = {
    client_reference: 'offline-sale-0001',
    items: [{ medicine_id: medId, quantity: 2 }],
    payment_method: 'cash',
  };

  const first = await client.post('/api/sales', body);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.duplicate, false);

  const second = await client.post('/api/sales', body);
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);

  assert.equal(await stockOf(medId), 8);
  const sales = await db.query('SELECT COUNT(*) AS c FROM sales');
  assert.equal(Number(sales[0].c), 1);
});

test('a repeated purchase reference adds stock once (offline retry)', async () => {
  const client = await signedIn();
  const medId = await addMedicine('Cefixime', 30, 0);
  const supplier = await client.post('/api/suppliers', { name: 'Jimma Pharma Supply' });
  assert.equal(supplier.status, 201, JSON.stringify(supplier.body));

  const body = {
    client_reference: 'offline-purchase-0001',
    supplier_id: supplier.body.data.id,
    status: 'received',
    items: [
      {
        medicine_id: medId,
        quantity: 5,
        batch_number: 'OFF-PO-1',
        expiry_date: '2030-12-31',
        purchase_price: 20,
        selling_price: 30,
      },
    ],
  };

  const first = await client.post('/api/purchases', body);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.duplicate, false);

  const second = await client.post('/api/purchases', body);
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);

  assert.equal(await stockOf(medId), 5);
  const purchases = await db.query('SELECT COUNT(*) AS c FROM purchases');
  assert.equal(Number(purchases[0].c), 1);
});

async function placeOrder(medId, quantity) {
  const customer = await db.createCustomer({ phone: '+251970000001', fullName: 'Test Customer' });
  const client = ctx.client();
  const login = await client.post('/api/customer/auth/login', {
    phone: customer.phone,
    password: customer.password,
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const res = await client.post('/api/customer/orders', {
    items: [{ medicine_id: medId, quantity }],
    payment_method: 'pickup',
    client_reference: `order-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    delivery_name: 'Test Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

test('repeating an order action does not take stock twice', async () => {
  const client = await signedIn();
  const medId = await addMedicine('Metformin', 15, 10);
  const order = await placeOrder(medId, 3);

  const first = await client.patch(`/api/orders/${order.id}/status`, { action: 'approve' });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.data.status, 'approved');
  assert.equal(await stockOf(medId), 7);

  const second = await client.patch(`/api/orders/${order.id}/status`, { action: 'approve' });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.data.status, 'approved');
  assert.equal(await stockOf(medId), 7);

  const approved = await db.query(
    `SELECT COUNT(*) AS c FROM order_status_history WHERE order_id = ? AND status = 'approved'`,
    [order.id]
  );
  assert.equal(Number(approved[0].c), 1);

  const deliver1 = await client.patch(`/api/orders/${order.id}/status`, { action: 'deliver' });
  assert.equal(deliver1.status, 200, JSON.stringify(deliver1.body));
  const deliver2 = await client.patch(`/api/orders/${order.id}/status`, { action: 'deliver' });
  assert.equal(deliver2.status, 200, JSON.stringify(deliver2.body));
  assert.equal(deliver2.body.data.status, 'delivered');

  const delivered = await db.query(
    `SELECT COUNT(*) AS c FROM order_status_history WHERE order_id = ? AND status = 'delivered'`,
    [order.id]
  );
  assert.equal(Number(delivered[0].c), 1);
});

test('an offline order approval conflicts when the stock is gone', async () => {
  const client = await signedIn();
  const medId = await addMedicine('Omeprazole', 18, 5);
  const order = await placeOrder(medId, 4);

  const sale = await client.post('/api/sales', {
    client_reference: 'offline-sale-before-approve',
    items: [{ medicine_id: medId, quantity: 3 }],
    payment_method: 'cash',
  });
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  assert.equal(await stockOf(medId), 2);

  const approve = await client.patch(`/api/orders/${order.id}/status`, { action: 'approve' });
  assert.equal(approve.status, 409, JSON.stringify(approve.body));
  assert.equal(approve.body.code, 'insufficient_stock');

  const rows = await db.query('SELECT status FROM orders WHERE id = ?', [order.id]);
  assert.equal(rows[0].status, 'pending');
});
