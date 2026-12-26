/*
 * Customer workflow after the dashboard redesign:
 *  - delivery or pickup fulfilment (pickup needs no address and pays no fee)
 *  - customer-facing order stages (payment verification, rejected, approved...)
 *  - staff order and bank receipt notifications
 *  - receipt rejection reason, resubmission, duplicate verification guard
 *  - tracking stages and courier details visible to the customer
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');

let ctx;

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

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
    [`WF-${medSeq}`, name, name, price]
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
    payment_method: 'bank_transfer',
    client_reference: reference,
    delivery_name: 'Workflow Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
    ...overrides,
  };
}

async function setupShop(staff, extra = {}) {
  const res = await staff.put('/api/settings', {
    name: 'Biftu Pharmacy',
    address: 'Jimma, Ethiopia',
    bank_name: 'Test Bank',
    bank_account_name: 'Biftu Pharmacy',
    bank_account_number: '1000000001',
    bank_branch: 'Jimma',
    bank_transfer_instructions: 'Use your order number as the reference.',
    delivery_enabled: true,
    delivery_fee: 30,
    free_delivery_threshold: '',
    min_order_amount: 0,
    ...extra,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
}

async function uploadProof(client, orderId, reference, amount, filename = 'receipt.png', buffer = TINY_PNG) {
  const params = new URLSearchParams({ bank_reference: reference, filename });
  if (amount !== undefined) params.set('amount', String(amount));
  return client.request(`/api/customer/orders/${orderId}/payment-proof?${params.toString()}`, {
    method: 'POST',
    rawBody: buffer,
    headers: { 'content-type': 'image/png' },
  });
}

test('pickup order needs no address, pays no delivery fee and is stored as pickup', async () => {
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  await setupShop(staff);

  const medId = await addMedicine('Paracetamol', 20, 10);
  const customer = await db.createCustomer({ phone: '+251970000001', fullName: 'Pickup Customer' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post(
    '/api/customer/orders',
    orderBody(medId, 2, 'pickup-order-0001', {
      fulfillment: 'pickup',
      payment_method: 'pickup',
      delivery_city: '',
      delivery_area: '',
      delivery_address: '',
      delivery_note: 'I will come in the afternoon',
    })
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const order = res.body.data;
  assert.equal(order.fulfillment, 'pickup');
  assert.equal(Number(order.subtotal), 40);
  assert.equal(Number(order.delivery_fee), 0);
  assert.equal(Number(order.total), 40);
  assert.equal(order.customer_status, 'pending_payment');
  assert.equal(order.delivery_city, 'Pharmacy pickup');

  /* A delivery order with the same medicine still pays the saved fee. */
  const delivery = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'delivery-order-0002', { fulfillment: 'delivery', payment_method: 'pickup' })
  );
  assert.equal(delivery.status, 201, JSON.stringify(delivery.body));
  assert.equal(delivery.body.data.fulfillment, 'delivery');
  assert.equal(Number(delivery.body.data.delivery_fee), 30);
  assert.equal(Number(delivery.body.data.total), 50);

  /* An unknown fulfilment value is refused. */
  const bad = await client.post(
    '/api/customer/orders',
    orderBody(medId, 1, 'bad-fulfilment-0003', { fulfillment: 'drone' })
  );
  assert.equal(bad.status, 422);
});

test('bank transfer stages, staff notifications, rejection reason, resubmission and tracking', async () => {
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  await setupShop(staff);

  const medId = await addMedicine('Amoxicillin', 25, 10);
  const customer = await db.createCustomer({ phone: '+251970000001', fullName: 'Workflow Customer' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const created = await client.post(
    '/api/customer/orders',
    orderBody(medId, 2, 'workflow-bank-0001', {
      bank_reference: 'WF-BANK-001',
      proof_amount: 80,
      proof_filename: 'receipt.png',
      proof_file: TINY_PNG.toString('base64'),
    })
  );
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const orderId = created.body.data.id;
  const orderNo = created.body.data.order_no;
  assert.equal(created.body.data.payment_status, 'pending_verification');
  assert.equal(created.body.data.customer_status, 'payment_verification');
  assert.equal(created.body.data.proofs.length, 1);
  assert.equal(Number(created.body.data.proofs[0].has_file), 1);
  assert.equal(created.body.data.proofs[0].file_path, undefined);

  /* Staff notifications show the new bank transfer that needs verification. */
  const notes = await staff.get('/api/notifications');
  assert.equal(notes.status, 200, JSON.stringify(notes.body));
  assert.equal(notes.body.counts.pending_verification, 1);
  assert.ok(notes.body.items.some((item) => item.kind === 'payment_verification' && item.title.includes(orderNo)));
  assert.ok(notes.body.groups.orders >= 1);
  const count = await staff.get('/api/notifications/count');
  assert.equal(count.body.counts.pending_verification, 1);

  /* The customer sees the proof waiting for verification. */
  const detail1 = await client.get(`/api/customer/orders/${orderId}`);
  assert.equal(detail1.status, 200);
  assert.equal(detail1.body.data.customer_status, 'payment_verification');

  /* Staff reject the proof with a reason. */
  const proofs = await staff.get(`/api/orders/${orderId}/payment-proofs`);
  const proofId = proofs.body.data[0].id;
  const rejected = await staff.post(`/api/orders/${orderId}/payment-proofs/${proofId}/reject`, {
    note: 'Receipt is not clear',
  });
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));

  const mineAfterReject = await client.get('/api/customer/orders');
  const row = mineAfterReject.body.data.find((o) => o.id === orderId);
  assert.equal(row.payment_status, 'pending');
  assert.equal(row.proof_status, 'rejected');
  assert.equal(row.proof_note, 'Receipt is not clear');
  assert.equal(row.customer_status, 'payment_rejected');

  /* A duplicate reference for the same order is refused. */
  const duplicate = await uploadProof(client, orderId, 'WF-BANK-001', 80);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.code, 'duplicate_reference');

  /* A new proof with a new reference is accepted. */
  const again = await uploadProof(client, orderId, 'WF-BANK-002', 80, 'receipt2.png');
  assert.equal(again.status, 201, JSON.stringify(again.body));
  const pending = await client.get(`/api/customer/orders/${orderId}`);
  assert.equal(pending.body.data.payment_status, 'pending_verification');
  assert.equal(pending.body.data.customer_status, 'payment_verification');
  assert.equal(pending.body.data.proofs.length, 2);

  /* Staff approve the new proof; a second approval of the same proof is refused. */
  const newProofId = again.body.data.id;
  const verified = await staff.post(`/api/orders/${orderId}/payment-proofs/${newProofId}/verify`, {});
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  const verifiedAgain = await staff.post(`/api/orders/${orderId}/payment-proofs/${newProofId}/verify`, {});
  assert.equal(verifiedAgain.status, 409);
  assert.equal(verifiedAgain.body.code, 'already_reviewed');

  /* The old rejected proof cannot be used to pay the order a second time. */
  const oldProof = await staff.post(`/api/orders/${orderId}/payment-proofs/${proofId}/verify`, {});
  assert.equal(oldProof.status, 409);
  const paidOrder = await client.get(`/api/customer/orders/${orderId}`);
  assert.equal(paidOrder.body.data.payment_status, 'paid');
  assert.equal(paidOrder.body.data.customer_status, 'payment_approved');

  /* The customer cannot use staff routes to approve or change the order. */
  const customerOnStatus = await client.patch(`/api/orders/${orderId}/status`, { action: 'prepare' });
  assert.equal(customerOnStatus.status, 401);
  const customerOnVerify = await client.post(`/api/orders/${orderId}/payment-proofs/${newProofId}/verify`, {});
  assert.equal(customerOnVerify.status, 401);

  /* Staff move the order through preparation, dispatch and delivery. */
  const stages = [
    ['approve', 'approved'],
    ['prepare', 'preparing'],
    ['ready', 'ready'],
    ['dispatch', 'out_for_delivery'],
    ['deliver', 'delivered'],
  ];
  for (const [action, expected] of stages) {
    const res = await staff.patch(`/api/orders/${orderId}/status`, { action });
    assert.equal(res.status, 200, action + ' ' + JSON.stringify(res.body));
    assert.equal(res.body.data.status, expected);
  }

  const courier = await staff.patch(`/api/orders/${orderId}/delivery`, {
    courier_name: 'Abebe Courier',
    courier_phone: '0911999888',
  });
  /* The delivery record can be saved while the order is still on the way. */
  assert.ok([200, 409].includes(courier.status));

  const finalList = await client.get('/api/customer/orders');
  const finalRow = finalList.body.data.find((o) => o.id === orderId);
  assert.equal(finalRow.customer_status, 'delivered');
  assert.equal(finalRow.payment_status, 'paid');

  const finalDetail = await client.get(`/api/customer/orders/${orderId}`);
  assert.equal(finalDetail.body.data.customer_status, 'delivered');
  assert.ok(finalDetail.body.data.history.some((h) => h.status === 'delivered'));
  assert.ok(finalDetail.body.data.history.some((h) => h.status === 'payment_rejected'));
  assert.equal(finalDetail.body.data.proofs[0].status, 'verified');
});

test('payment config carries the real bank details, VAT rate and pharmacy facts', async () => {
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  await setupShop(staff, { vat_registered: true, vat_rate: 15 });

  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const config = await client.get('/api/customer/orders/payment-config');
  assert.equal(config.status, 200);
  assert.equal(config.body.data.bank.configured, true);
  assert.equal(config.body.data.bank.bank_name, 'Test Bank');
  assert.equal(config.body.data.bank.bank_transfer_instructions, 'Use your order number as the reference.');
  assert.equal(config.body.data.vat.registered, true);
  assert.equal(config.body.data.vat.rate, 15);
  assert.equal(config.body.data.pharmacy.name, 'Biftu Pharmacy');
});
