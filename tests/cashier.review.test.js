/*
 * Cashier receipt review and customer notifications.
 *
 *  - The cashier role has orders.review: it can open orders, preview receipt
 *    files, reject with a reason and approve the payment.
 *  - The payment status changes in the database and the customer receives a
 *    notification in the existing notifications table.
 *  - Duplicate verification is refused; a paid order cannot take a new proof.
 *  - Receipt files and notifications stay private to the right customer/staff.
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
    [`CR-${medSeq}`, name, name, price]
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

async function uploadProof(client, orderId, reference, amount, filename = 'receipt.png', buffer = TINY_PNG) {
  const params = new URLSearchParams({ bank_reference: reference, filename });
  if (amount !== undefined) params.set('amount', String(amount));
  return client.request(`/api/customer/orders/${orderId}/payment-proof?${params.toString()}`, {
    method: 'POST',
    rawBody: buffer,
    headers: { 'content-type': 'image/png' },
  });
}

test('cashier reviews a receipt: preview, reject with reason, customer notification, corrected proof and approval', async () => {
  /* Owner sets the bank account and adds a medicine. */
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const ownerClient = ctx.client();
  await loginStaff(ownerClient, owner);
  const settings = await ownerClient.put('/api/settings', {
    name: 'Biftu Pharmacy',
    address: 'Jimma, Ethiopia',
    bank_name: 'Test Bank',
    bank_account_name: 'Biftu Pharmacy',
    bank_account_number: '1000000001',
    bank_branch: 'Jimma',
    bank_transfer_instructions: 'Use your order number as the reference.',
  });
  assert.equal(settings.status, 200, JSON.stringify(settings.body));
  const medId = await addMedicine('Azithromycin', 30, 10);

  const customer = await db.createCustomer({ phone: '+251970000001', fullName: 'Receipt Customer' });
  const customerClient = ctx.client();
  await loginCustomer(customerClient, customer);

  const created = await customerClient.post('/api/customer/orders', {
    items: [{ medicine_id: medId, quantity: 2 }],
    payment_method: 'bank_transfer',
    client_reference: 'cashier-review-0001',
    delivery_name: 'Receipt Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
    bank_reference: 'CASHIER-REF-001',
    proof_amount: 60,
    proof_filename: 'receipt.png',
    proof_file: TINY_PNG.toString('base64'),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const orderId = created.body.data.id;
  const orderNo = created.body.data.order_no;

  /* Cashier signs in and sees the order and its receipt. */
  const cashier = await db.createStaff({ username: 'cashier1', password: 'Secret#1234', role: 'cashier' });
  const cashierClient = ctx.client();
  await loginStaff(cashierClient, cashier);

  const list = await cashierClient.get('/api/orders');
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.summary.pending_verification, 1);
  assert.equal(list.body.data[0].proof_status, 'submitted');

  const notes = await cashierClient.get('/api/notifications');
  assert.equal(notes.status, 200);
  assert.equal(notes.body.counts.pending_verification, 1);
  assert.ok(notes.body.items.some((item) => item.kind === 'payment_verification' && item.title.includes(orderNo)));

  const proofs = await cashierClient.get(`/api/orders/${orderId}/payment-proofs`);
  assert.equal(proofs.status, 200);
  assert.equal(proofs.body.data.length, 1);
  const proof = proofs.body.data[0];
  assert.equal(proof.bank_reference, 'CASHIER-REF-001');
  assert.equal(Number(proof.amount), 60);

  const file = await cashierClient.request(`/api/orders/${orderId}/payment-proofs/${proof.id}/file`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(file.buffer, TINY_PNG);

  /* Cashier rejects the payment with a reason. */
  const rejected = await cashierClient.post(`/api/orders/${orderId}/payment-proofs/${proof.id}/reject`, {
    note: 'Amount on the receipt is different',
  });
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));

  /* Payment status is updated and the customer sees the reason. */
  const afterReject = await customerClient.get(`/api/customer/orders/${orderId}`);
  assert.equal(afterReject.body.data.payment_status, 'pending');
  assert.equal(afterReject.body.data.customer_status, 'payment_rejected');
  assert.equal(afterReject.body.data.proofs[0].staff_note, 'Amount on the receipt is different');

  const rejectionNote = await customerClient.get('/api/customer/notifications');
  assert.equal(rejectionNote.status, 200);
  assert.ok(rejectionNote.body.unread >= 2);
  assert.ok(
    rejectionNote.body.data.some(
      (n) => n.title === 'Payment rejected' && n.message.includes('Amount on the receipt is different')
    )
  );

  /* A rejected proof cannot be approved later. */
  const lateVerify = await cashierClient.post(`/api/orders/${orderId}/payment-proofs/${proof.id}/verify`, {});
  assert.equal(lateVerify.status, 409);
  assert.equal(lateVerify.body.code, 'already_reviewed');

  /* The customer uploads a corrected receipt. */
  const corrected = await uploadProof(customerClient, orderId, 'CASHIER-REF-002', 60, 'receipt2.png');
  assert.equal(corrected.status, 201, JSON.stringify(corrected.body));
  const newProofId = corrected.body.data.id;
  assert.equal((await customerClient.get(`/api/customer/orders/${orderId}`)).body.data.payment_status, 'pending_verification');

  /* Cashier approves the corrected receipt. */
  const approved = await cashierClient.post(`/api/orders/${orderId}/payment-proofs/${newProofId}/verify`, {});
  assert.equal(approved.status, 200, JSON.stringify(approved.body));

  const afterApprove = await customerClient.get(`/api/customer/orders/${orderId}`);
  assert.equal(afterApprove.body.data.payment_status, 'paid');
  assert.equal(afterApprove.body.data.customer_status, 'payment_approved');
  assert.equal(afterApprove.body.data.proofs[0].status, 'verified');

  /* Duplicate verification is blocked for the same proof and for the paid order. */
  const verifyAgain = await cashierClient.post(`/api/orders/${orderId}/payment-proofs/${newProofId}/verify`, {});
  assert.equal(verifyAgain.status, 409);
  assert.equal(verifyAgain.body.code, 'already_reviewed');
  const newProofAfterPaid = await uploadProof(customerClient, orderId, 'CASHIER-REF-003', 60, 'receipt3.png');
  assert.equal(newProofAfterPaid.status, 409);
  assert.equal(newProofAfterPaid.body.code, 'already_paid');

  /* The customer notification for the approval is stored once. */
  const approvedNote = await customerClient.get('/api/customer/notifications');
  const approvals = approvedNote.body.data.filter((n) => n.title === 'Payment approved');
  assert.equal(approvals.length, 1);
  assert.ok(approvals[0].message.includes(orderNo));

  /* The cashier updates the order status; the customer is notified and sees it. */
  const preparing = await cashierClient.patch(`/api/orders/${orderId}/status`, { action: 'approve' });
  assert.equal(preparing.status, 200, JSON.stringify(preparing.body));
  const afterApproveStatus = await customerClient.get('/api/customer/notifications');
  assert.ok(afterApproveStatus.body.data.some((n) => n.title.includes(`Order ${orderNo}`) && n.message.includes('Approved')));

  const freshOrder = await customerClient.get(`/api/customer/orders/${orderId}`);
  assert.equal(freshOrder.body.data.status, 'approved');

  /* Notifications are private: another customer sees none and cannot mark them read. */
  const other = await db.createCustomer({ phone: '+251922222222' });
  const otherClient = ctx.client();
  await loginCustomer(otherClient, other);
  const otherNotes = await otherClient.get('/api/customer/notifications');
  assert.equal(otherNotes.status, 200);
  assert.equal(otherNotes.body.data.length, 0);
  assert.equal(otherNotes.body.unread, 0);
  const steal = await otherClient.post(`/api/customer/notifications/${approvals[0].id}/read`, {});
  assert.equal(steal.status, 200);
  const stillUnread = await customerClient.get('/api/customer/notifications');
  assert.ok(stillUnread.body.unread >= 1);

  /* Anonymous visitors cannot read customer notifications or receipt files. */
  assert.equal((await ctx.client().get('/api/customer/notifications')).status, 401);
  assert.equal((await otherClient.request(`/api/orders/${orderId}/payment-proofs/${newProofId}/file`)).status, 401);
  assert.equal((await otherClient.request(`/api/orders/${orderId}/payment-proofs`)).status, 401);

  /* The customer marks their notifications as read. */
  const readAll = await customerClient.post('/api/customer/notifications', {});
  assert.equal(readAll.status, 200);
  const cleared = await customerClient.get('/api/customer/notifications');
  assert.equal(cleared.body.unread, 0);
});
