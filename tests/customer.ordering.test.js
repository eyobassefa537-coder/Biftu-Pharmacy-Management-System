/*
 * Customer ordering workflow: cart -> checkout -> submit -> My Orders.
 * These tests use the existing order API only. No new endpoint is added.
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
    [`CO-${medSeq}`, name, name, price]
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

function deliveryInfo(overrides = {}) {
  return {
    delivery_name: 'Order Test Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
    delivery_note: 'Call when you arrive',
    ...overrides,
  };
}

async function orderCount() {
  const rows = await db.query('SELECT COUNT(*) AS total FROM orders');
  return Number(rows[0].total);
}

test('an empty cart is refused and no order is saved', async () => {
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post('/api/customer/orders', {
    items: [],
    payment_method: 'pickup',
    client_reference: 'empty-cart-0001',
    ...deliveryInfo(),
  });
  assert.equal(res.status, 422);
  assert.equal(await orderCount(), 0);
});

test('an order above the available stock is refused and no order is saved', async () => {
  const medId = await addMedicine('Paracetamol', 12.5, 3);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post('/api/customer/orders', {
    items: [{ medicine_id: medId, quantity: 4 }],
    payment_method: 'pickup',
    client_reference: 'stock-short-0001',
    ...deliveryInfo(),
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'insufficient_stock');
  assert.match(res.body.message, /Available: 3/);
  assert.equal(await orderCount(), 0);

  /* Stock was not changed by the refused order. */
  const rows = await db.query(
    'SELECT COALESCE(SUM(quantity_available), 0) AS total FROM medicine_batches WHERE medicine_id = ?',
    [medId]
  );
  assert.equal(Number(rows[0].total), 3);
});

test('a duplicate submission with the same reference creates one order', async () => {
  const medId = await addMedicine('Ibuprofen', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const body = {
    items: [{ medicine_id: medId, quantity: 2 }],
    payment_method: 'pickup',
    client_reference: 'double-submit-0001',
    ...deliveryInfo(),
  };

  const first = await client.post('/api/customer/orders', body);
  assert.equal(first.status, 201);
  assert.equal(first.body.duplicate, false);
  assert.ok(first.body.data.order_no);
  assert.ok(first.body.data.order_no.startsWith('OD'));

  const second = await client.post('/api/customer/orders', body);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);
  assert.equal(second.body.data.order_no, first.body.data.order_no);

  /* One order row and one line item, with the right quantity and total. */
  assert.equal(await orderCount(), 1);
  const items = await db.query('SELECT quantity, unit_price, subtotal FROM order_items WHERE order_id = ?', [
    first.body.data.id,
  ]);
  assert.equal(items.length, 1);
  assert.equal(Number(items[0].quantity), 2);
  assert.equal(Number(items[0].subtotal), 20);
  assert.equal(Number(first.body.data.total), 20);
});

test('cash (pay at pickup) order saves the payment method, delivery details and totals', async () => {
  const firstMed = await addMedicine('Amoxicillin', 6, 10);
  const secondMed = await addMedicine('Vitamin C', 4.5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const created = await client.post('/api/customer/orders', {
    items: [
      { medicine_id: firstMed, quantity: 2 },
      { medicine_id: secondMed, quantity: 3 },
    ],
    payment_method: 'pickup',
    client_reference: 'cash-order-0001',
    ...deliveryInfo({ delivery_note: 'Gate is blue' }),
  });
  assert.equal(created.status, 201);
  const order = created.body.data;
  assert.equal(order.payment_method, 'pickup');
  assert.equal(order.payment_status, 'unpaid');
  assert.equal(order.status, 'pending');
  assert.equal(Number(order.subtotal), 25.5);
  assert.equal(Number(order.delivery_fee), 0);
  assert.equal(Number(order.total), 25.5);
  assert.equal(order.delivery_name, 'Order Test Customer');
  assert.equal(order.delivery_phone, '+251911111111');
  assert.equal(order.delivery_city, 'Jimma');
  assert.equal(order.delivery_area, 'Hermata');
  assert.equal(order.delivery_address, 'Kebele 04, near the bus station, blue gate');
  assert.equal(order.delivery_note, 'Gate is blue');

  /* The saved order items hold the medicine names and quantities for My Orders. */
  assert.equal(order.items.length, 2);
  const byId = new Map(order.items.map((item) => [Number(item.medicine_id), item]));
  assert.equal(byId.get(firstMed).medicine_name, 'Amoxicillin');
  assert.equal(Number(byId.get(firstMed).quantity), 2);
  assert.equal(byId.get(secondMed).medicine_name, 'Vitamin C');
  assert.equal(Number(byId.get(secondMed).quantity), 3);

  /* The confirmation read shows the order number and delivery info again. */
  const confirmation = await client.get(`/api/customer/orders/${order.id}`);
  assert.equal(confirmation.status, 200);
  assert.equal(confirmation.body.data.order_no, order.order_no);
  assert.ok(confirmation.body.data.created_at);
  assert.equal(Number(confirmation.body.data.total), 25.5);

  /* My Orders list carries the same fields. */
  const list = await client.get('/api/customer/orders');
  assert.equal(list.status, 200);
  const listed = list.body.data.find((o) => Number(o.id) === Number(order.id));
  assert.ok(listed);
  assert.equal(listed.order_no, order.order_no);
  assert.equal(listed.payment_method, 'pickup');
  assert.equal(listed.payment_status, 'unpaid');
  assert.equal(listed.delivery_note, 'Gate is blue');
  assert.equal(listed.items.length, 2);
});

test('bank transfer order saves the method and stays unpaid until a proof is verified', async () => {
  const medId = await addMedicine('Paracetamol', 12.5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const created = await client.post('/api/customer/orders', {
    items: [{ medicine_id: medId, quantity: 2 }],
    payment_method: 'bank_transfer',
    client_reference: 'bank-order-0001',
    ...deliveryInfo(),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.payment_method, 'bank_transfer');
  assert.equal(created.body.data.payment_status, 'unpaid');
  assert.equal(Number(created.body.data.total), 25);
  assert.ok(created.body.data.order_no.startsWith('OD'));
});

test('a delivery address that is not complete is refused', async () => {
  const medId = await addMedicine('Paracetamol', 12.5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post('/api/customer/orders', {
    items: [{ medicine_id: medId, quantity: 1 }],
    payment_method: 'pickup',
    client_reference: 'bad-delivery-0001',
    ...deliveryInfo({ delivery_phone: '12', delivery_city: '' }),
  });
  assert.equal(res.status, 422);
  assert.equal(await orderCount(), 0);
});
