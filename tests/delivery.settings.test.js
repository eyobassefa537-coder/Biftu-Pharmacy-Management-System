/*
 * Delivery settings and delivery fee calculation.
 * The fee is read from the settings row and never from the browser.
 */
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

async function addMedicine(name, price, qty) {
  medSeq += 1;
  const [med] = await db.pool.query(
    `INSERT INTO medicines (code, name, generic_name, selling_price, requires_prescription, is_active)
     VALUES (?, ?, ?, ?, 0, 1)`,
    [`DS-${medSeq}`, name, name, price]
  );
  await db.pool.query(
    `INSERT INTO medicine_batches
      (medicine_id, batch_number, expiry_date, quantity_received, quantity_available, status)
     VALUES (?, 'B1', '2030-12-31', ?, ?, 'active')`,
    [med.insertId, qty, qty]
  );
  return med.insertId;
}

async function loginStaff(client, staff) {
  const res = await client.post('/api/auth/login', { username: staff.username, password: staff.password });
  assert.equal(res.status, 200);
}

async function loginCustomer(client, customer) {
  const res = await client.post('/api/customer/auth/login', {
    phone: customer.phone,
    password: customer.password,
  });
  assert.equal(res.status, 200);
}

function orderBody(medId, quantity, reference, overrides = {}) {
  return {
    items: [{ medicine_id: medId, quantity }],
    payment_method: 'pickup',
    client_reference: reference,
    delivery_name: 'Delivery Test Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
    ...overrides,
  };
}

async function orderCount() {
  const rows = await db.query('SELECT COUNT(*) AS total FROM orders');
  return Number(rows[0].total);
}

test('the owner can read, save and update delivery settings; staff without permission cannot', async () => {
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);

  /* Defaults of a fresh install: delivery on, no hardcoded fee. */
  const initial = await staff.get('/api/settings');
  assert.equal(initial.status, 200);
  assert.equal(initial.body.data.delivery_enabled, true);
  assert.equal(Number(initial.body.data.delivery_fee), 0);
  assert.equal(initial.body.data.free_delivery_threshold, null);
  assert.equal(Number(initial.body.data.min_order_amount), 0);

  const saved = await staff.put('/api/settings', {
    name: 'Biftu Pharmacy',
    delivery_enabled: true,
    delivery_fee: 35.5,
    free_delivery_threshold: 250,
    min_order_amount: 20,
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.delivery_enabled, true);
  assert.equal(Number(saved.body.data.delivery_fee), 35.5);
  assert.equal(Number(saved.body.data.free_delivery_threshold), 250);
  assert.equal(Number(saved.body.data.min_order_amount), 20);

  const updated = await staff.put('/api/settings', {
    name: 'Biftu Pharmacy',
    delivery_enabled: false,
    delivery_fee: 40,
    free_delivery_threshold: '',
    min_order_amount: 0,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.delivery_enabled, false);
  assert.equal(Number(updated.body.data.delivery_fee), 40);
  assert.equal(updated.body.data.free_delivery_threshold, null);
  assert.equal(Number(updated.body.data.min_order_amount), 0);

  /* A partial save keeps the saved delivery values. */
  const partial = await staff.put('/api/settings', { name: 'Biftu Pharmacy', delivery_fee: 30 });
  assert.equal(partial.status, 200);
  assert.equal(partial.body.data.delivery_enabled, false);
  assert.equal(Number(partial.body.data.delivery_fee), 30);

  /* Negative values are refused. */
  const badFee = await staff.put('/api/settings', { name: 'Biftu Pharmacy', delivery_fee: -1 });
  assert.equal(badFee.status, 400);
  assert.equal(badFee.body.code, 'invalid_delivery_fee');
  const badFree = await staff.put('/api/settings', { name: 'Biftu Pharmacy', free_delivery_threshold: -5 });
  assert.equal(badFree.status, 400);
  assert.equal(badFree.body.code, 'invalid_free_delivery');
  const badMin = await staff.put('/api/settings', { name: 'Biftu Pharmacy', min_order_amount: -1 });
  assert.equal(badMin.status, 400);
  assert.equal(badMin.body.code, 'invalid_min_order');

  /* A cashier cannot change settings; an anonymous visitor cannot read them. */
  const cashier = await db.createStaff({ username: 'cashier1', password: 'Secret#1234', role: 'cashier' });
  const cashierClient = ctx.client();
  await loginStaff(cashierClient, cashier);
  assert.equal((await cashierClient.put('/api/settings', { name: 'Biftu Pharmacy', delivery_fee: 1 })).status, 403);
  assert.equal((await cashierClient.get('/api/settings')).status, 403);
  assert.equal((await ctx.client().get('/api/settings')).status, 401);
});

test('checkout uses the saved delivery fee, free threshold and minimum order; browser values are ignored', async () => {
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  await staff.put('/api/settings', {
    name: 'Biftu Pharmacy',
    delivery_enabled: true,
    delivery_fee: 25,
    free_delivery_threshold: 200,
    min_order_amount: 10,
  });

  const medId = await addMedicine('Paracetamol', 50, 20);
  const smallMed = await addMedicine('Vitamin C', 5, 20);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  /* The customer page reads the same settings from the database. */
  const config = await client.get('/api/customer/orders/payment-config');
  assert.equal(config.status, 200);
  assert.equal(config.body.data.delivery.enabled, true);
  assert.equal(Number(config.body.data.delivery.fee), 25);
  assert.equal(Number(config.body.data.delivery.free_above), 200);
  assert.equal(Number(config.body.data.delivery.min_order_amount), 10);

  /* Subtotal 100: fee 25, grand total 125. A fee or total in the body is ignored. */
  const first = await client.post(
    '/api/customer/orders',
    orderBody(medId, 2, 'delivery-fee-0001', { delivery_fee: 0, total: 1, grand_total: 1 })
  );
  assert.equal(first.status, 201);
  assert.equal(Number(first.body.data.subtotal), 100);
  assert.equal(Number(first.body.data.delivery_fee), 25);
  assert.equal(Number(first.body.data.total), 125);

  /* Subtotal exactly at the free delivery threshold: fee 0, total 200. */
  const free = await client.post('/api/customer/orders', orderBody(medId, 4, 'delivery-fee-0002'));
  assert.equal(free.status, 201);
  assert.equal(Number(free.body.data.subtotal), 200);
  assert.equal(Number(free.body.data.delivery_fee), 0);
  assert.equal(Number(free.body.data.total), 200);

  /* Above the threshold also free. */
  const above = await client.post('/api/customer/orders', orderBody(medId, 5, 'delivery-fee-0003'));
  assert.equal(above.status, 201);
  assert.equal(Number(above.body.data.delivery_fee), 0);
  assert.equal(Number(above.body.data.total), 250);

  /* Below the minimum order amount: refused and no order row is saved. */
  const before = await orderCount();
  const below = await client.post(
    '/api/customer/orders',
    orderBody(smallMed, 1, 'delivery-fee-0004')
  );
  assert.equal(below.status, 400);
  assert.equal(below.body.code, 'below_minimum_order');
  assert.match(below.body.message, /minimum order amount is 10 ETB/i);
  assert.equal(await orderCount(), before);

  /* Changing the fee later never changes an old order. */
  await staff.put('/api/settings', { name: 'Biftu Pharmacy', delivery_fee: 40 });
  const old = await client.get(`/api/customer/orders/${first.body.data.id}`);
  assert.equal(Number(old.body.data.delivery_fee), 25);
  assert.equal(Number(old.body.data.total), 125);
});

test('when delivery is disabled only pay at pickup is accepted and no fee is charged', async () => {
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  await staff.put('/api/settings', {
    name: 'Biftu Pharmacy',
    delivery_enabled: false,
    delivery_fee: 30,
    free_delivery_threshold: 500,
    min_order_amount: 0,
  });
  const medId = await addMedicine('Paracetamol', 40, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const config = await client.get('/api/customer/orders/payment-config');
  assert.equal(config.body.data.delivery.enabled, false);

  /* Online and bank transfer orders are refused while delivery is off. */
  const online = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'delivery-off-0001', { payment_method: 'online' })
  );
  assert.equal(online.status, 400);
  assert.equal(online.body.code, 'delivery_disabled');
  const bank = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'delivery-off-0002', { payment_method: 'bank_transfer' })
  );
  assert.equal(bank.status, 400);
  assert.equal(bank.body.code, 'delivery_disabled');

  /* Pay at pickup works and pays no delivery fee. */
  const pickup = await client.post('/api/customer/orders', orderBody(medId, 1, 'delivery-off-0003'));
  assert.equal(pickup.status, 201);
  assert.equal(Number(pickup.body.data.subtotal), 40);
  assert.equal(Number(pickup.body.data.delivery_fee), 0);
  assert.equal(Number(pickup.body.data.total), 40);
  assert.equal(pickup.body.data.payment_method, 'pickup');
});
