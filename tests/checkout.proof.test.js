/*
 * Bank transfer checkout with the payment proof sent together with the order.
 * The proof fields are optional for the older My Orders upload flow, but when
 * they are sent the order and the proof are saved in one transaction.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');
const proofFileService = require('../backend/services/proofFileService');

let ctx;

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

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
    [`CP-${medSeq}`, name, name, price]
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

function proofOrderBody(medId, reference, proof = {}, overrides = {}) {
  return {
    items: [{ medicine_id: medId, quantity: 2 }],
    payment_method: 'bank_transfer',
    client_reference: reference,
    delivery_name: 'Proof Checkout Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
    ...proof,
    ...overrides,
  };
}

function proofFiles() {
  try {
    return fs.readdirSync(proofFileService.PROOF_DIR);
  } catch {
    return [];
  }
}

async function orderCount() {
  const rows = await db.query('SELECT COUNT(*) AS total FROM orders');
  return Number(rows[0].total);
}

test('checkout saves a real PNG proof with the order, links it and sets pending verification', async () => {
  const medId = await addMedicine('Paracetamol', 12.5, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0001', {
      bank_reference: 'CHECKOUT-BANK-001',
      proof_amount: 25,
      proof_filename: 'receipt.png',
      proof_file: TINY_PNG.toString('base64'),
    })
  );
  assert.equal(res.status, 201);
  const order = res.body.data;
  assert.equal(order.payment_method, 'bank_transfer');
  assert.equal(order.payment_status, 'pending_verification');
  assert.equal(order.status, 'pending');
  assert.equal(Number(order.total), 25);
  assert.ok(order.order_no.startsWith('OD'));

  /* The proof row belongs to this order and this customer. */
  const proofs = await db.query(
    'SELECT order_id, customer_id, bank_reference, amount, file_path, original_name, mime_type, file_size, status FROM order_payment_proofs WHERE order_id = ?',
    [order.id]
  );
  assert.equal(proofs.length, 1);
  assert.equal(proofs[0].order_id, order.id);
  assert.equal(proofs[0].customer_id, customer.id);
  assert.equal(proofs[0].bank_reference, 'CHECKOUT-BANK-001');
  assert.equal(Number(proofs[0].amount), 25);
  assert.equal(proofs[0].original_name, 'receipt.png');
  assert.equal(proofs[0].mime_type, 'image/png');
  assert.equal(Number(proofs[0].file_size), TINY_PNG.length);
  assert.equal(proofs[0].status, 'submitted');
  assert.match(proofs[0].file_path, /^proofs\/[a-f0-9]{32}\.png$/);
  const stored = path.join(proofFileService.PROOF_DIR, path.basename(proofs[0].file_path));
  assert.deepEqual(fs.readFileSync(stored), TINY_PNG);
  assert.equal(proofFiles().length, 1);

  /* The customer order list shows the proof status and the file link. */
  const list = await client.get('/api/customer/orders');
  const mine = list.body.data.find((row) => row.id === order.id);
  assert.equal(mine.payment_status, 'pending_verification');
  assert.equal(mine.proof_status, 'submitted');
  assert.equal(mine.proof_reference, 'CHECKOUT-BANK-001');
  assert.equal(Number(mine.proof_has_file), 1);

  /* Staff with orders.review see the proof and can verify it. */
  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  const staffList = await staff.get(`/api/orders/${order.id}/payment-proofs`);
  assert.equal(staffList.status, 200);
  assert.equal(staffList.body.data.length, 1);
  const proofId = staffList.body.data[0].id;
  const verified = await staff.post(`/api/orders/${order.id}/payment-proofs/${proofId}/verify`, {});
  assert.equal(verified.status, 200);
  const paid = await client.get(`/api/customer/orders/${order.id}`);
  assert.equal(paid.body.data.payment_status, 'paid');
});

test('a PDF proof at checkout is accepted and keeps the right file type', async () => {
  const medId = await addMedicine('Ibuprofen', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  const res = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0002', {
      bank_reference: 'CHECKOUT-PDF-001',
      proof_amount: 20,
      proof_filename: 'statement.pdf',
      proof_file: TINY_PDF.toString('base64'),
    })
  );
  assert.equal(res.status, 201);
  const proofs = await db.query('SELECT mime_type, file_path FROM order_payment_proofs WHERE order_id = ?', [
    res.body.data.id,
  ]);
  assert.equal(proofs[0].mime_type, 'application/pdf');
  assert.match(proofs[0].file_path, /\.pdf$/);
});

test('a fake or oversized proof is refused at checkout and no order or file is saved', async () => {
  const medId = await addMedicine('Amoxicillin', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  /* HTML bytes renamed as PNG. */
  const fake = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0003', {
      bank_reference: 'BAD-FILE-001',
      proof_amount: 20,
      proof_filename: 'receipt.png',
      proof_file: Buffer.from('<html>not an image</html>').toString('base64'),
    })
  );
  assert.equal(fake.status, 400);
  assert.equal(fake.body.code, 'invalid_file_type');
  assert.equal(await orderCount(), 0);

  /* A valid PDF with a PNG name is refused. */
  const wrongName = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0004', {
      bank_reference: 'BAD-FILE-002',
      proof_filename: 'receipt.png',
      proof_file: TINY_PDF.toString('base64'),
    })
  );
  assert.equal(wrongName.status, 400);
  assert.equal(await orderCount(), 0);

  /* File without a bank reference. */
  const noRef = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0005', {
      proof_filename: 'receipt.png',
      proof_file: TINY_PNG.toString('base64'),
    })
  );
  assert.equal(noRef.status, 400);
  assert.equal(await orderCount(), 0);

  /* Reference without the file. */
  const noFile = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0006', { bank_reference: 'ONLY-REF-001', proof_amount: 20 })
  );
  assert.equal(noFile.status, 400);
  assert.equal(noFile.body.code, 'missing_file');
  assert.equal(await orderCount(), 0);

  /* A file above 5 MB is refused. */
  const big = Buffer.alloc(proofFileService.MAX_BYTES + 1, 0x20);
  const tooBig = await client.post(
    '/api/customer/orders',
    proofOrderBody(medId, 'checkout-proof-0007', {
      bank_reference: 'BIG-FILE-001',
      proof_filename: 'big.pdf',
      proof_file: big.toString('base64'),
    })
  );
  assert.equal(tooBig.status, 413);
  assert.equal(await orderCount(), 0);
  assert.equal(proofFiles().length, 0);
});

test('proof fields are refused for cash payment and a repeated submit keeps one order and one proof', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);

  /* Cash (pay at pickup) must not send proof fields. */
  const cash = await client.post(
    '/api/customer/orders',
    proofOrderBody(
      medId,
      'checkout-proof-0008',
      { bank_reference: 'CASH-REF-001', proof_filename: 'receipt.png', proof_file: TINY_PNG.toString('base64') },
      { payment_method: 'pickup' }
    )
  );
  assert.equal(cash.status, 400);
  assert.equal(await orderCount(), 0);
  assert.equal(proofFiles().length, 0);

  /* The same checkout submitted twice creates one order and one proof file. */
  const body = proofOrderBody(medId, 'checkout-proof-0009', {
    bank_reference: 'CHECKOUT-DUP-001',
    proof_amount: 20,
    proof_filename: 'receipt.png',
    proof_file: TINY_PNG.toString('base64'),
  });
  const first = await client.post('/api/customer/orders', body);
  assert.equal(first.status, 201);
  const second = await client.post('/api/customer/orders', body);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);
  assert.equal(await orderCount(), 1);
  const proofs = await db.query('SELECT COUNT(*) AS n FROM order_payment_proofs WHERE order_id = ?', [
    first.body.data.id,
  ]);
  assert.equal(Number(proofs[0].n), 1);
  assert.equal(proofFiles().length, 1);
});

test('a customer must be signed in to submit a proof order and staff customers stay separate', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const body = proofOrderBody(medId, 'checkout-proof-0010', {
    bank_reference: 'ANON-REF-001',
    proof_filename: 'receipt.png',
    proof_file: TINY_PNG.toString('base64'),
  });

  const anon = await ctx.client().post('/api/customer/orders', body);
  assert.equal(anon.status, 401);
  assert.equal(proofFiles().length, 0);

  const owner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, owner);
  const staffPost = await staff.post('/api/customer/orders', body);
  assert.equal(staffPost.status, 401);
  assert.equal(await orderCount(), 0);
  assert.equal(proofFiles().length, 0);
});
