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

/* Real minimal files made for the test only. They live in the temp folder. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const TINY_JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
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
    [`PF-${medSeq}`, name, name, price]
  );
  await db.pool.query(
    `INSERT INTO medicine_batches
      (medicine_id, batch_number, expiry_date, quantity_received, quantity_available, status)
     VALUES (?, 'B1', '2030-12-31', ?, ?, 'active')`,
    [med.insertId, qty, qty]
  );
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

async function createOrder(client, medId, reference) {
  const res = await client.post('/api/customer/orders', {
    items: [{ medicine_id: medId, quantity: 1 }],
    payment_method: 'bank_transfer',
    client_reference: reference,
    delivery_name: 'Proof Customer',
    delivery_phone: '+251911111111',
    delivery_city: 'Jimma',
    delivery_area: 'Hermata',
    delivery_address: 'Kebele 04, near the bus station, blue gate',
  });
  assert.equal(res.status, 201);
  return res.body.data.id;
}

function upload(client, orderId, buffer, options = {}) {
  const params = new URLSearchParams({
    bank_reference: options.reference || 'BANK-PROOF-001',
    filename: options.filename || 'receipt.png',
  });
  if (options.amount !== undefined) params.set('amount', String(options.amount));
  return client.request(`/api/customer/orders/${orderId}/payment-proof?${params.toString()}`, {
    method: 'POST',
    rawBody: buffer,
    headers: { 'content-type': options.contentType || 'application/octet-stream' },
  });
}

function proofFiles() {
  try {
    return fs.readdirSync(proofFileService.PROOF_DIR);
  } catch {
    return [];
  }
}

test('customer uploads a real PNG proof, it is stored privately and linked to the order', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const orderId = await createOrder(client, medId, 'proof-ref-0001');

  const res = await upload(client, orderId, TINY_PNG, {
    reference: 'BANK-PNG-001',
    filename: 'bank-receipt.png',
    amount: 10,
    contentType: 'application/octet-stream' /* the server must not trust this header */,
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.status, 'submitted');
  assert.equal(res.body.data.mime_type, 'image/png');
  assert.equal(res.body.data.file_size, TINY_PNG.length);
  assert.equal(res.body.data.original_name, 'bank-receipt.png');

  const rows = await db.query(
    'SELECT order_id, customer_id, file_path, mime_type, file_size, original_name FROM order_payment_proofs WHERE id = ?',
    [res.body.data.id]
  );
  assert.equal(rows[0].order_id, orderId);
  assert.equal(rows[0].customer_id, customer.id);
  assert.equal(rows[0].mime_type, 'image/png');
  assert.equal(rows[0].original_name, 'bank-receipt.png');

  /* Stored under a random name inside the private proof folder. */
  assert.match(rows[0].file_path, /^proofs\/[a-f0-9]{32}\.png$/);
  const stored = path.join(proofFileService.PROOF_DIR, path.basename(rows[0].file_path));
  assert.ok(stored.startsWith(proofFileService.PROOF_DIR + path.sep));
  assert.deepEqual(fs.readFileSync(stored), TINY_PNG);
  assert.equal(proofFiles().length, 1);

  /* The customer sees the upload status and file link on their order list. */
  const list = await client.get('/api/customer/orders');
  const order = list.body.data.find((row) => row.id === orderId);
  assert.equal(order.payment_status, 'pending_verification');
  assert.equal(order.proof_status, 'submitted');
  assert.equal(order.proof_reference, 'BANK-PNG-001');
  assert.equal(order.proof_original_name, 'bank-receipt.png');
  assert.equal(Number(order.proof_has_file), 1);
  assert.equal(Number(order.proof_id), res.body.data.id);
});

test('JPEG and PDF proofs are accepted and get the correct stored type', async () => {
  const medId = await addMedicine('Ibuprofen', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const orderId = await createOrder(client, medId, 'proof-ref-0002');

  const jpg = await upload(client, orderId, TINY_JPG, {
    reference: 'BANK-JPG-001',
    filename: 'receipt.JPEG',
    contentType: 'image/jpeg',
  });
  assert.equal(jpg.status, 201);
  assert.equal(jpg.body.data.mime_type, 'image/jpeg');

  const pdf = await upload(client, orderId, TINY_PDF, {
    reference: 'BANK-PDF-001',
    filename: 'statement.pdf',
    contentType: 'application/pdf',
  });
  assert.equal(pdf.status, 201);
  assert.equal(pdf.body.data.mime_type, 'application/pdf');
  const names = proofFiles().sort();
  assert.equal(names.length, 2);
  assert.ok(names.some((name) => name.endsWith('.jpg')));
  assert.ok(names.some((name) => name.endsWith('.pdf')));
});

test('invalid files, empty files and oversized files are refused without saving', async () => {
  const medId = await addMedicine('Amoxicillin', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const orderId = await createOrder(client, medId, 'proof-ref-0003');

  /* A text file renamed as a PNG fails the byte check. */
  const fake = await upload(client, orderId, Buffer.from('<html>not an image</html>'), {
    reference: 'BAD-1',
    filename: 'receipt.png',
    contentType: 'image/png',
  });
  assert.equal(fake.status, 400);
  assert.equal(fake.body.code, 'invalid_file_type');

  /* An executable is refused. */
  const exe = await upload(client, orderId, Buffer.from('MZ\x90\x00fake'), {
    reference: 'BAD-2',
    filename: 'virus.exe',
  });
  assert.equal(exe.status, 400);

  /* A valid PDF with a wrong extension is refused. */
  const wrongExt = await upload(client, orderId, TINY_PDF, { reference: 'BAD-3', filename: 'receipt.png' });
  assert.equal(wrongExt.status, 400);

  /* No file body. */
  const empty = await upload(client, orderId, Buffer.alloc(0), { reference: 'BAD-4' });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.code, 'missing_file');

  /* A JSON body instead of a file. */
  const json = await client.post('/api/customer/orders/' + orderId + '/payment-proof?bank_reference=BAD-5', {
    bank_reference: 'BAD-5',
  });
  assert.equal(json.status, 400);

  /* A file above 5 MB is refused. */
  const big = Buffer.alloc(proofFileService.MAX_BYTES + 1, 0x20);
  const tooBig = await upload(client, orderId, big, { reference: 'BAD-6', filename: 'big.pdf' });
  assert.equal(tooBig.status, 413);

  /* A too long bank reference is refused. */
  const longRef = await upload(client, orderId, TINY_PNG, {
    reference: 'R'.repeat(101),
    filename: 'receipt.png',
  });
  assert.equal(longRef.status, 422);

  const rows = await db.query('SELECT COUNT(*) AS n FROM order_payment_proofs WHERE order_id = ?', [orderId]);
  assert.equal(Number(rows[0].n), 0);
  assert.equal(proofFiles().length, 0);
});

test('a duplicate reference keeps the first proof and removes the extra uploaded file', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const orderId = await createOrder(client, medId, 'proof-ref-0004');

  assert.equal((await upload(client, orderId, TINY_PNG, { reference: 'DUP-REF-1' })).status, 201);
  const dup = await upload(client, orderId, TINY_PNG, { reference: 'DUP-REF-1' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'duplicate_reference');

  const rows = await db.query('SELECT COUNT(*) AS n FROM order_payment_proofs WHERE order_id = ?', [orderId]);
  assert.equal(Number(rows[0].n), 1);
  assert.equal(proofFiles().length, 1);
});

test('staff and the owning customer can view the proof file, and other people cannot', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const owner = await db.createCustomer({ phone: '+251970000001' });
  const other = await db.createCustomer({ phone: '+251922222222' });
  const client = ctx.client();
  await loginCustomer(client, owner);
  const orderId = await createOrder(client, medId, 'proof-ref-0005');

  const submitted = await upload(client, orderId, TINY_PNG, { reference: 'VIEW-REF-1', filename: 'mine.png' });
  const proofId = submitted.body.data.id;
  const filePath = `/api/customer/orders/${orderId}/payment-proofs/${proofId}/file`;

  /* The owning customer gets the exact file. */
  const own = await client.request(filePath);
  assert.equal(own.status, 200);
  assert.match(own.headers.get('content-type'), /^image\/png/);
  assert.equal(own.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(own.buffer, TINY_PNG);

  /* Another customer cannot see the proof record or the file. */
  const otherClient = ctx.client();
  await loginCustomer(otherClient, other);
  assert.equal((await otherClient.request(filePath)).status, 404);
  const wrongOrder = `/api/customer/orders/${orderId}/payment-proofs/${proofId + 999}/file`;
  assert.equal((await client.request(wrongOrder)).status, 404);

  /* Anonymous cannot view the file. */
  assert.equal((await ctx.client().request(filePath)).status, 401);

  /* Staff need orders.review. A cashier can review receipts, an owner can too. */
  const cashier = await db.createStaff({ username: 'cashier1', password: 'Secret#1234', role: 'cashier' });
  const cashierClient = ctx.client();
  await loginStaff(cashierClient, cashier);
  const staffPath = `/api/orders/${orderId}/payment-proofs/${proofId}/file`;
  const cashierFile = await cashierClient.request(staffPath);
  assert.equal(cashierFile.status, 200);
  assert.match(cashierFile.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(cashierFile.buffer, TINY_PNG);

  const staffOwner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staffClient = ctx.client();
  await loginStaff(staffClient, staffOwner);
  const staffFile = await staffClient.request(staffPath);
  assert.equal(staffFile.status, 200);
  assert.match(staffFile.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(staffFile.buffer, TINY_PNG);

  /* A staff session cannot use the customer route, and a customer cannot use staff routes. */
  assert.equal((await staffClient.request(filePath)).status, 401);
  assert.equal((await client.request(staffPath)).status, 401);

  /* Proof under another order id is refused for staff too. */
  assert.equal((await staffClient.request(`/api/orders/${orderId + 999}/payment-proofs/${proofId}/file`)).status, 404);
});

test('staff reject then verify a proof, and the customer sees each status update', async () => {
  const medId = await addMedicine('Paracetamol', 10, 10);
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await loginCustomer(client, customer);
  const orderId = await createOrder(client, medId, 'proof-ref-0006');

  const first = await upload(client, orderId, TINY_PNG, { reference: 'REVIEW-1', filename: 'first.png' });
  const firstId = first.body.data.id;

  const staffOwner = await db.createStaff({ username: 'owner1', password: 'Secret#1234', role: 'owner' });
  const staff = ctx.client();
  await loginStaff(staff, staffOwner);

  const rejected = await staff.post(`/api/orders/${orderId}/payment-proofs/${firstId}/reject`, {
    note: 'The amount is not visible on the receipt.',
  });
  assert.equal(rejected.status, 200);

  let list = await client.get('/api/customer/orders');
  let order = list.body.data.find((row) => row.id === orderId);
  assert.equal(order.payment_status, 'pending');
  assert.equal(order.proof_status, 'rejected');
  assert.equal(order.proof_note, 'The amount is not visible on the receipt.');
  assert.equal(Number(order.proof_has_file), 1);

  /* The customer can submit a new proof with a new reference after a rejection. */
  const second = await upload(client, orderId, TINY_PDF, { reference: 'REVIEW-2', filename: 'second.pdf' });
  assert.equal(second.status, 201);
  list = await client.get('/api/customer/orders');
  order = list.body.data.find((row) => row.id === orderId);
  assert.equal(order.payment_status, 'pending_verification');
  assert.equal(order.proof_status, 'submitted');
  assert.equal(order.proof_reference, 'REVIEW-2');

  const verified = await staff.post(`/api/orders/${orderId}/payment-proofs/${second.body.data.id}/verify`, {});
  assert.equal(verified.status, 200);
  list = await client.get('/api/customer/orders');
  order = list.body.data.find((row) => row.id === orderId);
  assert.equal(order.payment_status, 'paid');
  assert.equal(order.proof_status, 'verified');

  /* The old proof cannot be verified later. */
  const oldAgain = await staff.post(`/api/orders/${orderId}/payment-proofs/${firstId}/verify`, {});
  assert.equal(oldAgain.status, 409);
});
