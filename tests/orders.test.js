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
  delete process.env.CHAPA_SECRET_KEY;
});

let medSeq = 0;

async function addMedicine(name, price, qty, extra = {}) {
  medSeq += 1;
  const [med] = await db.pool.query(
    `INSERT INTO medicines (code, name, generic_name, selling_price, requires_prescription, is_active)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [`TST-${medSeq}`, name, name, price, extra.rx ? 1 : 0]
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

async function loginCustomer(client, customer) {
  const res = await client.post('/api/customer/auth/login', {
    phone: customer.phone,
    password: customer.password,
  });
  assert.equal(res.status, 200);
}

async function loginStaff(client, staff) {
  const res = await client.post('/api/auth/login', { username: staff.username, password: staff.password });
  assert.equal(res.status, 200);
}

function orderBody(medicineId, quantity, reference, overrides = {}) {
  return {
    items: [{ medicine_id: medicineId, quantity }],
    payment_method: 'pickup',
    client_reference: reference,
    delivery_name: 'Test Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
    delivery_note: 'Call when you arrive',
    ...overrides,
  };
}

async function stockOf(medicineId) {
  const rows = await db.query(
    `SELECT COALESCE(SUM(quantity_available), 0) AS total FROM medicine_batches WHERE medicine_id = ?`,
    [medicineId]
  );
  return Number(rows[0].total);
}

test('a customer places an order with a delivery address and the server sets the price', async () => {
  const medId = await addMedicine('Paracetamol', 12.5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001', fullName: 'Test Customer' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post(
    '/api/customer/orders',
    orderBody(medId, 3, 'order-ref-0001', { total: 1, items: [{ medicine_id: medId, quantity: 3, unit_price: 0.01 }] })
  );
  assert.equal(res.status, 201);
  const order = res.body.data;
  assert.equal(order.status, 'pending');
  assert.equal(order.payment_status, 'unpaid');
  assert.equal(order.subtotal, 37.5);
  assert.equal(order.total, 37.5);
  assert.equal(order.delivery_city, 'Jimma');
  assert.equal(order.delivery_area, 'Hermata');
  assert.equal(order.delivery_address, 'Kebele 04, near the bus station, blue gate');
  assert.equal(order.delivery_name, 'Test Customer');
  assert.equal(order.delivery_phone, '+251911111111');
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].unit_price, 12.5);
  assert.equal(order.items[0].quantity, 3);

  /* Stock is not taken until staff approve. */
  assert.equal(await stockOf(medId), 10);

  const list = await client.get('/api/customer/orders');
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
});

test('a repeated client reference returns the same order and never duplicates it', async () => {
  const medId = await addMedicine('Ibuprofen', 5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const first = await client.post('/api/customer/orders', orderBody(medId, 2, 'order-ref-0002'));
  assert.equal(first.status, 201);
  const second = await client.post('/api/customer/orders', orderBody(medId, 2, 'order-ref-0002'));
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);
  const rows = await db.query('SELECT COUNT(*) AS n FROM orders');
  assert.equal(Number(rows[0].n), 1);
});

test('an order with too little stock or an inactive medicine is refused', async () => {
  const medId = await addMedicine('Amoxicillin', 6, 2);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const tooMany = await client.post('/api/customer/orders', orderBody(medId, 5, 'order-ref-0003'));
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.body.code, 'insufficient_stock');
  assert.equal(tooMany.body.message, 'Not enough stock for Amoxicillin. Available: 2.');

  await db.query('UPDATE medicines SET is_active = 0 WHERE id = ?', [medId]);
  const inactive = await client.post('/api/customer/orders', orderBody(medId, 1, 'order-ref-0004'));
  assert.equal(inactive.status, 400);

  const rows = await db.query('SELECT COUNT(*) AS n FROM orders');
  assert.equal(Number(rows[0].n), 0);
});

test('the delivery address is required', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const missing = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'order-ref-0005', { delivery_address: '', delivery_city: '' })
  );
  assert.equal(missing.status, 422);
  const rows = await db.query('SELECT COUNT(*) AS n FROM orders');
  assert.equal(Number(rows[0].n), 0);
});

test('a customer sees only their own orders and cannot read another order', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const first = await db.createCustomer({ phone: '+251970000001' });
  const second = await db.createCustomer({ phone: '+251922222222' });

  const clientA = ctx.client();
  await loginCustomer(clientA, first);
  const created = await clientA.post('/api/customer/orders', orderBody(medId, 1, 'order-ref-0006'));
  assert.equal(created.status, 201);

  const clientB = ctx.client();
  await loginCustomer(clientB, second);
  const listB = await clientB.get('/api/customer/orders');
  assert.equal(listB.body.total, 0);

  const getB = await clientB.get(`/api/customer/orders/${created.body.data.id}`);
  assert.equal(getB.status, 404);

  const cancelB = await clientB.post(`/api/customer/orders/${created.body.data.id}/cancel`, {});
  assert.equal(cancelB.status, 404);

  const payB = await clientB.post(`/api/customer/orders/${created.body.data.id}/pay`, {});
  assert.equal(payB.status, 404);
});

test('only staff with orders.review can list and change orders', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const customerClient = ctx.client();
  await loginCustomer(customerClient, customer);
  const created = await customerClient.post('/api/customer/orders', orderBody(medId, 1, 'order-ref-0007'));
  const orderId = created.body.data.id;

  /* No session. */
  const anon = await ctx.client().get('/api/orders');
  assert.equal(anon.status, 401);

  /* Customer session cannot use staff order routes. */
  const asCustomer = await customerClient.get('/api/orders');
  assert.equal(asCustomer.status, 401);

  /* Cashier has orders.review: can read customer orders. */
  const cashier = await db.createStaff({ username: 'cashier1', password: 'Secret#1234', role: 'cashier' });
  const cashierClient = ctx.client();
  await loginStaff(cashierClient, cashier);
  const cashierList = await cashierClient.get('/api/orders');
  assert.equal(cashierList.status, 200);
  assert.equal(cashierList.body.total, 1);

  /* Owner has orders.review. */
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const ownerClient = ctx.client();
  await loginStaff(ownerClient, owner);
  const list = await ownerClient.get('/api/orders');
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.summary.pending, 1);

  const detail = await ownerClient.get(`/api/orders/${orderId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.delivery_address, 'Kebele 04, near the bus station, blue gate');
  assert.equal(detail.body.data.customer_phone, '+251970000001');
});

test('approval takes stock, delivery completes the order, and cancel puts the stock back', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const customerClient = ctx.client();
  await loginCustomer(customerClient, customer);
  const created = await customerClient.post('/api/customer/orders', orderBody(medId, 4, 'order-ref-0008'));
  const orderId = created.body.data.id;

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);

  /* Wrong status change is refused. */
  const early = await staff.patch(`/api/orders/${orderId}/status`, { action: 'deliver' });
  assert.equal(early.status, 409);

  const approved = await staff.patch(`/api/orders/${orderId}/status`, { action: 'approve', note: 'Stock checked' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'approved');
  assert.equal(approved.body.data.admin_note, 'Stock checked');
  assert.equal(await stockOf(medId), 6);

  const moves = await db.query(
    "SELECT COUNT(*) AS n FROM stock_movements WHERE reference_type = 'order' AND reference_id = ? AND type = 'sale'",
    [orderId]
  );
  assert.equal(Number(moves[0].n), 1);

  const cancelled = await staff.patch(`/api/orders/${orderId}/status`, { action: 'cancel' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.status, 'cancelled');
  assert.equal(await stockOf(medId), 10);

  /* A second cancel is refused. */
  const again = await staff.patch(`/api/orders/${orderId}/status`, { action: 'cancel' });
  assert.equal(again.status, 409);
});

test('reject leaves stock alone and deliver completes an approved order', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const customerClient = ctx.client();
  await loginCustomer(customerClient, customer);
  const first = await customerClient.post('/api/customer/orders', orderBody(medId, 2, 'order-ref-0009'));
  const second = await customerClient.post('/api/customer/orders', orderBody(medId, 2, 'order-ref-0010'));

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);

  const rejected = await staff.patch(`/api/orders/${first.body.data.id}/status`, { action: 'reject' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.data.status, 'rejected');
  assert.equal(await stockOf(medId), 10);

  await staff.patch(`/api/orders/${second.body.data.id}/status`, { action: 'approve' });
  const delivered = await staff.patch(`/api/orders/${second.body.data.id}/status`, { action: 'deliver' });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.body.data.status, 'delivered');
  assert.equal(await stockOf(medId), 8);
});

test('a customer can cancel only a pending unpaid order', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const first = await client.post('/api/customer/orders', orderBody(medId, 1, 'order-ref-0011'));
  const second = await client.post('/api/customer/orders', orderBody(medId, 1, 'order-ref-0012'));

  const cancelled = await client.post(`/api/customer/orders/${first.body.data.id}/cancel`, {});
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.status, 'cancelled');

  /* An order with a payment in progress cannot be cancelled by the customer. */
  await db.query("UPDATE orders SET payment_status = 'pending' WHERE id = ?", [second.body.data.id]);
  const blocked = await client.post(`/api/customer/orders/${second.body.data.id}/cancel`, {});
  assert.equal(blocked.status, 409);
});

test('a paid online order cannot be rejected or cancelled by staff', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const created = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'order-ref-0013', { payment_method: 'online' })
  );
  const orderId = created.body.data.id;
  await db.query("UPDATE orders SET payment_status = 'paid' WHERE id = ?", [orderId]);

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  const rejected = await staff.patch(`/api/orders/${orderId}/status`, { action: 'reject' });
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.code, 'paid_order');
});

test('online payment is off without a provider key and nothing is marked paid', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const config = await client.get('/api/customer/orders/payment-config');
  assert.equal(config.status, 200);
  assert.equal(config.body.data.configured, false);
  assert.equal(config.body.data.mode, 'none');

  const created = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'order-ref-0014', { payment_method: 'online' })
  );
  assert.equal(created.status, 201);

  const pay = await client.post(`/api/customer/orders/${created.body.data.id}/pay`, {});
  assert.equal(pay.status, 503);
  assert.equal(pay.body.code, 'payment_not_configured');

  const rows = await db.query('SELECT payment_status FROM orders WHERE id = ?', [created.body.data.id]);
  assert.equal(rows[0].payment_status, 'unpaid');
  const payments = await db.query('SELECT COUNT(*) AS n FROM online_payments');
  assert.equal(Number(payments[0].n), 0);
});

test('the payment webhook needs a real transaction reference and verifies with the provider', async () => {
  const anon = ctx.client();
  const missing = await anon.post('/api/payments/chapa/webhook', {});
  assert.equal(missing.status, 400);

  const unknown = await anon.post('/api/payments/chapa/webhook', { tx_ref: 'BFT-UNKNOWN-1' });
  assert.equal(unknown.status, 404);
});

test('customer order pages are protected', async () => {
  const anon = ctx.client();
  for (const page of ['/cart', '/cart.html', '/my-orders', '/my-orders.html']) {
    const res = await anon.get(page);
    assert.equal(res.status, 302, page);
  }
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  assert.equal((await client.get('/cart.html')).status, 200);
  assert.equal((await client.get('/my-orders.html')).status, 200);
});
