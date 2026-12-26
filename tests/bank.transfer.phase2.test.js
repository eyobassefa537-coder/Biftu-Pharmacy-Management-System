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

/* A real 1x1 PNG made for the test. No production data uses it. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function uploadProof(client, orderId, reference, amount, filename = 'receipt.png', buffer = TINY_PNG) {
  const params = new URLSearchParams({ bank_reference: reference, filename });
  if (amount !== undefined) params.set('amount', String(amount));
  return client.request(`/api/customer/orders/${orderId}/payment-proof?${params.toString()}`, {
    method: 'POST',
    rawBody: buffer,
    headers: { 'content-type': 'image/png' },
  });
}

let medSeq = 0;

async function addMedicine(name, price, qty) {
  medSeq += 1;
  const [med] = await db.pool.query(
    `INSERT INTO medicines (code, name, generic_name, selling_price, requires_prescription, is_active)
     VALUES (?, ?, ?, ?, 0, 1)`,
    [`BT-${medSeq}`, name, name, price]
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
    payment_method: 'bank_transfer',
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

test('bank transfer checkout stores the method and shows owner bank details to the customer', async () => {
  const medId = await addMedicine('Paracetamol', 12.5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  /* Before the owner enters details, the customer sees not configured and no fake account. */
  const before = await client.get('/api/customer/orders/payment-config');
  assert.equal(before.status, 200);
  assert.equal(before.body.data.bank.configured, false);
  assert.equal(before.body.data.bank.bank_account_number, null);

  /* Owner saves real bank details. */
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  const saved = await staff.put('/api/settings', {
    bank_name: 'Test Bank',
    bank_account_name: 'Biftu Pharmacy',
    bank_account_number: '1000000001',
    bank_branch: 'Jimma',
    bank_transfer_instructions: 'Use your order number as reference.',
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.bank_name, 'Test Bank');

  /* The customer now sees the real details and can choose bank transfer. */
  const after = await client.get('/api/customer/orders/payment-config');
  assert.equal(after.body.data.bank.configured, true);
  assert.equal(after.body.data.bank.bank_name, 'Test Bank');

  const created = await client.post('/api/customer/orders', orderBody(medId, 2, 'bank-ref-0001'));
  assert.equal(created.status, 201);
  assert.equal(created.body.data.payment_method, 'bank_transfer');
  assert.equal(created.body.data.payment_status, 'unpaid');
  assert.equal(created.body.data.status, 'pending');
  assert.equal(created.body.data.total, 25);
});

test('customer submits a payment proof tied to their order and staff verify it', async () => {
  const medId = await addMedicine('Ibuprofen', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const created = await client.post('/api/customer/orders', orderBody(medId, 2, 'bank-ref-0002'));
  const orderId = created.body.data.id;

  const proof = await uploadProof(client, orderId, 'BANK-TXN-001', 20, 'receipt.png');
  assert.equal(proof.status, 201);
  assert.equal(proof.body.data.status, 'submitted');

  const rows = await db.query('SELECT order_id, customer_id, bank_reference, amount, original_name, mime_type, file_size, file_path, status FROM order_payment_proofs WHERE order_id = ?', [orderId]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].order_id, orderId);
  assert.equal(rows[0].customer_id, customer.id);
  assert.equal(rows[0].bank_reference, 'BANK-TXN-001');
  assert.equal(Number(rows[0].amount), 20);
  assert.equal(rows[0].original_name, 'receipt.png');
  assert.equal(rows[0].mime_type, 'image/png');
  assert.equal(rows[0].file_size, TINY_PNG.length);
  assert.ok(rows[0].file_path);

  const orderAfter = await db.query('SELECT payment_status FROM orders WHERE id = ?', [orderId]);
  assert.equal(orderAfter[0].payment_status, 'pending_verification');

  /* The same reference for the same order is refused. */
  const dup = await uploadProof(client, orderId, 'BANK-TXN-001', 20, 'again.png');
  assert.equal(dup.status, 409);

  /* Staff with orders.review see the proof and verify it. */
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  const listed = await staff.get(`/api/orders/${orderId}/payment-proofs`);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.length, 1);
  const proofId = listed.body.data[0].id;

  const verified = await staff.post(`/api/orders/${orderId}/payment-proofs/${proofId}/verify`, {});
  assert.equal(verified.status, 200);
  assert.equal(verified.body.data.status, 'verified');

  const paid = await db.query('SELECT payment_status, payment_verified_by FROM orders WHERE id = ?', [orderId]);
  assert.equal(paid[0].payment_status, 'paid');
  assert.equal(paid[0].payment_verified_by, owner.id);

  /* A proof cannot be verified a second time. */
  const again = await staff.post(`/api/orders/${orderId}/payment-proofs/${proofId}/verify`, {});
  assert.equal(again.status, 409);
});

test('staff reject a proof, the order returns to pending, and proof cannot be verified for another order', async () => {
  const medId = await addMedicine('Amoxicillin', 6, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const created = await client.post('/api/customer/orders', orderBody(medId, 1, 'bank-ref-0003'));
  const orderId = created.body.data.id;
  await uploadProof(client, orderId, 'BANK-TXN-002', 6);

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  const listed = await staff.get(`/api/orders/${orderId}/payment-proofs`);
  const proofId = listed.body.data[0].id;

  /* Wrong order in the URL is refused. */
  const wrongOrder = await staff.post(`/api/orders/999999/payment-proofs/${proofId}/verify`, {});
  assert.equal(wrongOrder.status, 404);

  const rejected = await staff.post(`/api/orders/${orderId}/payment-proofs/${proofId}/reject`, {
    note: 'Reference not found on the statement.',
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.data.status, 'rejected');

  const order = await db.query('SELECT payment_status FROM orders WHERE id = ?', [orderId]);
  assert.equal(order[0].payment_status, 'pending');
  const proof = await db.query('SELECT status, staff_note FROM order_payment_proofs WHERE id = ?', [proofId]);
  assert.equal(proof[0].status, 'rejected');
  assert.equal(proof[0].staff_note, 'Reference not found on the statement.');
});

test('proof submission requires the right customer, a bank transfer order and a valid reference', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const first = await db.createCustomer({ phone: '+251970000001' });
  const second = await db.createCustomer({ phone: '+251922222222' });
  const clientA = ctx.client();
  await loginCustomer(clientA, first);
  const created = await clientA.post('/api/customer/orders', orderBody(medId, 1, 'bank-ref-0004'));
  const orderId = created.body.data.id;

  /* Another customer cannot see or submit a proof for this order. */
  const clientB = ctx.client();
  await loginCustomer(clientB, second);
  const blocked = await uploadProof(clientB, orderId, 'BANK-TXN-003', 10);
  assert.equal(blocked.status, 404);

  /* A short reference is refused by validation. */
  const shortRef = await uploadProof(clientA, orderId, 'ab', 10);
  assert.equal(shortRef.status, 422);

  /* A non bank-transfer order refuses a proof. */
  const pickup = await clientA.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'bank-ref-0005', { payment_method: 'pickup' })
  );
  const notBank = await uploadProof(clientA, pickup.body.data.id, 'BANK-TXN-004', 10);
  assert.equal(notBank.status, 400);

  const anon = await uploadProof(ctx.client(), orderId, 'BANK-TXN-005', 10);
  assert.equal(anon.status, 401);
});

test('order status moves through preparing, ready, out for delivery and delivered', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const created = await client.post('/api/customer/orders', orderBody(medId, 2, 'bank-ref-0006'));
  const orderId = created.body.data.id;

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);

  assert.equal((await staff.patch(`/api/orders/${orderId}/status`, { action: 'approve' })).status, 200);
  assert.equal(await stockOf(medId), 8);

  /* Cannot skip a stage. */
  const skip = await staff.patch(`/api/orders/${orderId}/status`, { action: 'dispatch' });
  assert.equal(skip.status, 409);

  assert.equal((await staff.patch(`/api/orders/${orderId}/status`, { action: 'prepare' })).body.data.status, 'preparing');
  assert.equal((await staff.patch(`/api/orders/${orderId}/status`, { action: 'ready' })).body.data.status, 'ready');
  assert.equal((await staff.patch(`/api/orders/${orderId}/status`, { action: 'dispatch' })).body.data.status, 'out_for_delivery');

  const delivered = await staff.patch(`/api/orders/${orderId}/status`, { action: 'deliver' });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.body.data.status, 'delivered');
  assert.ok(delivered.body.data.delivered_at);
  assert.equal(await stockOf(medId), 8);

  const history = await db.query('SELECT status FROM order_status_history WHERE order_id = ? ORDER BY id ASC', [orderId]);
  const stages = history.map((h) => h.status);
  for (const stage of ['approved', 'preparing', 'ready', 'out_for_delivery', 'delivered']) {
    assert.ok(stages.includes(stage), stage);
  }
});

test('cancelling a preparing order returns the stock', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const created = await client.post('/api/customer/orders', orderBody(medId, 4, 'bank-ref-0007'));
  const orderId = created.body.data.id;

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  await staff.patch(`/api/orders/${orderId}/status`, { action: 'approve' });
  await staff.patch(`/api/orders/${orderId}/status`, { action: 'prepare' });
  assert.equal(await stockOf(medId), 6);

  const cancelled = await staff.patch(`/api/orders/${orderId}/status`, { action: 'cancel' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.status, 'cancelled');
  assert.equal(await stockOf(medId), 10);
});

test('staff save delivery courier details and only for a relevant order state', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const created = await client.post('/api/customer/orders', orderBody(medId, 1, 'bank-ref-0008'));
  const orderId = created.body.data.id;

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);

  /* Pending order cannot take courier details yet. */
  const tooEarly = await staff.patch(`/api/orders/${orderId}/delivery`, {
    courier_name: 'Courier One',
    courier_phone: '+251922222222',
  });
  assert.equal(tooEarly.status, 409);

  await staff.patch(`/api/orders/${orderId}/status`, { action: 'approve' });
  await staff.patch(`/api/orders/${orderId}/status`, { action: 'prepare' });
  await staff.patch(`/api/orders/${orderId}/status`, { action: 'ready' });

  const saved = await staff.patch(`/api/orders/${orderId}/delivery`, {
    courier_name: 'Courier One',
    courier_phone: '+251922222222',
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.delivery_courier_name, 'Courier One');
  assert.equal(saved.body.data.delivery_courier_phone, '+251922222222');

  /* The customer sees the courier on their order list. */
  const list = await client.get('/api/customer/orders');
  assert.equal(list.status, 200);
  assert.equal(list.body.data[0].delivery_courier_name, 'Courier One');
});

test('customer and staff permissions are enforced on proof and delivery endpoints', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const customerClient = ctx.client();
  await loginCustomer(customerClient, customer);
  const created = await customerClient.post('/api/customer/orders', orderBody(medId, 1, 'bank-ref-0009'));
  const orderId = created.body.data.id;
  await uploadProof(customerClient, orderId, 'BANK-TXN-006', 10);

  /* A customer session cannot use staff order routes. */
  assert.equal((await customerClient.get(`/api/orders/${orderId}/payment-proofs`)).status, 401);

  /* Anonymous cannot use staff or customer routes. */
  assert.equal((await ctx.client().get(`/api/orders/${orderId}/payment-proofs`)).status, 401);
  assert.equal(
    (await ctx.client().patch(`/api/orders/${orderId}/delivery`, { courier_name: 'X' })).status,
    401
  );

  /* Cashier has orders.review: can list proofs, view and approve the payment. */
  const cashier = await db.createStaff({ username: 'cashier1', password: 'Secret#1234', role: 'cashier' });
  const cashierClient = ctx.client();
  await loginStaff(cashierClient, cashier);
  const cashierProofs = await cashierClient.get(`/api/orders/${orderId}/payment-proofs`);
  assert.equal(cashierProofs.status, 200);
  assert.equal(cashierProofs.body.data.length, 1);
  /* Delivery details need a started order; a pending order is refused. */
  assert.equal(
    (await cashierClient.patch(`/api/orders/${orderId}/delivery`, { courier_name: 'X' })).status,
    409
  );
  const cashierProofId = cashierProofs.body.data[0].id;
  const approved = await cashierClient.post(`/api/orders/${orderId}/payment-proofs/${cashierProofId}/verify`, {});
  assert.equal(approved.status, 200);
  const again = await cashierClient.post(`/api/orders/${orderId}/payment-proofs/${cashierProofId}/verify`, {});
  assert.equal(again.status, 409);
});
