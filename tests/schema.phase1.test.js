const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');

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
});

let customerSeq = 0;

async function createOrder(overrides = {}) {
  customerSeq += 1;
  const customer = await db.createCustomer({ phone: `+2519700${String(10000 + customerSeq)}` });
  const values = {
    order_no: 'OD-TEST-0001',
    status: 'pending',
    payment_method: 'online',
    payment_status: 'unpaid',
    ...overrides,
  };
  const [result] = await db.pool.query(
    `INSERT INTO orders
      (order_no, customer_id, client_reference, status, payment_method, payment_status,
       subtotal, total, delivery_name, delivery_phone, delivery_city, delivery_area, delivery_address)
     VALUES (?, ?, ?, ?, ?, ?, 10, 10, 'Test Customer', '+251911111111', 'Jimma', 'Hermata', 'Kebele 04')`,
    [
      values.order_no,
      customer.id,
      'ref-' + values.order_no,
      values.status,
      values.payment_method,
      values.payment_status,
    ]
  );
  return { orderId: result.insertId, customer };
}

test('migration 011 is recorded as applied', async () => {
  const rows = await db.query("SELECT filename FROM schema_migrations WHERE filename = '011_bank_transfer_and_order_workflow.sql'");
  assert.equal(rows.length, 1);
});

test('pharmacy settings has the bank account fields and keeps the existing row', async () => {
  const columns = await db.query(
    `SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pharmacy_settings'
       AND COLUMN_NAME IN ('bank_name', 'bank_account_name', 'bank_account_number', 'bank_branch', 'bank_transfer_instructions')`
  );
  assert.equal(columns.length, 5);
  for (const column of columns) assert.equal(column.IS_NULLABLE, 'YES');

  const rows = await db.query('SELECT id, name, bank_name, bank_account_number FROM pharmacy_settings WHERE id = 1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Biftu Pharmacy');
  assert.equal(rows[0].bank_name, null);
  assert.equal(rows[0].bank_account_number, null);
});

test('orders accepts bank transfer, pending verification and the new stages', async () => {
  const bank = await createOrder({
    order_no: 'OD-TEST-0002',
    payment_method: 'bank_transfer',
    payment_status: 'pending_verification',
    status: 'preparing',
  });
  const rows = await db.query('SELECT payment_method, payment_status, status FROM orders WHERE id = ?', [bank.orderId]);
  assert.equal(rows[0].payment_method, 'bank_transfer');
  assert.equal(rows[0].payment_status, 'pending_verification');
  assert.equal(rows[0].status, 'preparing');

  for (const status of ['ready', 'out_for_delivery', 'delivered']) {
    await db.query('UPDATE orders SET status = ? WHERE id = ?', [status, bank.orderId]);
    const check = await db.query('SELECT status FROM orders WHERE id = ?', [bank.orderId]);
    assert.equal(check[0].status, status);
  }

  /* Old values still work. */
  const old = await createOrder({ order_no: 'OD-TEST-0003', payment_method: 'pickup', payment_status: 'unpaid' });
  const oldRows = await db.query('SELECT payment_method, payment_status FROM orders WHERE id = ?', [old.orderId]);
  assert.equal(oldRows[0].payment_method, 'pickup');
  assert.equal(oldRows[0].payment_status, 'unpaid');
});

test('orders stores the delivery record and payment verifier fields', async () => {
  const { orderId } = await createOrder({ order_no: 'OD-TEST-0004' });
  const staff = await db.createStaff({ username: 'verifier1', password: 'Secret#1234', role: 'owner' });
  await db.query(
    `UPDATE orders
     SET delivery_courier_name = ?, delivery_courier_phone = ?, delivered_at = NOW(),
         delivery_updated_by = ?, payment_verified_by = ?, payment_verified_at = NOW()
     WHERE id = ?`,
    ['Courier One', '+251922222222', staff.id, staff.id, orderId]
  );
  const rows = await db.query(
    `SELECT delivery_courier_name, delivery_courier_phone, delivered_at, delivery_updated_by,
            payment_verified_by, payment_verified_at
     FROM orders WHERE id = ?`,
    [orderId]
  );
  assert.equal(rows[0].delivery_courier_name, 'Courier One');
  assert.equal(rows[0].delivery_courier_phone, '+251922222222');
  assert.ok(rows[0].delivered_at);
  assert.equal(rows[0].delivery_updated_by, staff.id);
  assert.equal(rows[0].payment_verified_by, staff.id);
  assert.ok(rows[0].payment_verified_at);
});

test('payment proof rows are stored, unique per order and reference, and need a real order', async () => {
  const { orderId, customer } = await createOrder({ order_no: 'OD-TEST-0005', payment_method: 'bank_transfer' });
  const [result] = await db.pool.query(
    `INSERT INTO order_payment_proofs
      (order_id, customer_id, bank_reference, amount, file_path, original_name, mime_type, file_size)
     VALUES (?, ?, 'BANK-REF-001', 10, '/uploads/proofs/test.jpg', 'receipt.jpg', 'image/jpeg', 12345)`,
    [orderId, customer.id]
  );
  assert.ok(result.insertId > 0);

  const rows = await db.query('SELECT status, bank_reference, amount FROM order_payment_proofs WHERE id = ?', [result.insertId]);
  assert.equal(rows[0].status, 'submitted');
  assert.equal(rows[0].bank_reference, 'BANK-REF-001');
  assert.equal(Number(rows[0].amount), 10);

  /* The same reference on the same order is refused. */
  await assert.rejects(
    db.pool.query(
      `INSERT INTO order_payment_proofs (order_id, customer_id, bank_reference, amount)
       VALUES (?, ?, 'BANK-REF-001', 10)`,
      [orderId, customer.id]
    ),
    (err) => err.code === 'ER_DUP_ENTRY'
  );

  /* A proof for an order that does not exist is refused. */
  await assert.rejects(
    db.pool.query(
      `INSERT INTO order_payment_proofs (order_id, customer_id, bank_reference, amount)
       VALUES (999999, ?, 'BANK-REF-002', 10)`,
      [customer.id]
    ),
    (err) => /foreign key constraint fails/i.test(err.message)
  );
});

test('order history accepts the new stage names', async () => {
  const { orderId } = await createOrder({ order_no: 'OD-TEST-0006' });
  await db.query(
    "INSERT INTO order_status_history (order_id, status, note) VALUES (?, 'out_for_delivery', 'With courier')",
    [orderId]
  );
  const rows = await db.query('SELECT status, note FROM order_status_history WHERE order_id = ?', [orderId]);
  assert.equal(rows[0].status, 'out_for_delivery');
  assert.equal(rows[0].note, 'With courier');
});
