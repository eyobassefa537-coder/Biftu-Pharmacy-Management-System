/*
 * Test database helper.
 * Connects to a separate database (default: biftu_pharmacy_test), applies
 * the migrations once, and empties the mutable tables between tests.
 */
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const BACKEND_ROOT = path.join(__dirname, '..', '..', 'backend');

process.env.NODE_ENV = 'test';
require(require.resolve('dotenv', { paths: [BACKEND_ROOT] })).config({
  path: path.join(BACKEND_ROOT, '.env'),
});

process.env.DB_NAME = process.env.TEST_DB_NAME || 'biftu_pharmacy_test';
process.env.PROOF_UPLOAD_DIR =
  process.env.PROOF_UPLOAD_DIR || path.join(os.tmpdir(), 'biftu-pharmacy-proof-tests');
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  process.env.SESSION_SECRET = 'biftu-test-session-secret-0123456789abcdef';
}
if (!process.env.CUSTOMER_SESSION_SECRET || process.env.CUSTOMER_SESSION_SECRET.length < 32) {
  process.env.CUSTOMER_SESSION_SECRET = 'biftu-test-customer-secret-0123456789abcdef';
}

let migrated = false;

function ensureSchema() {
  if (migrated) return;
  execFileSync(process.execPath, [path.join(BACKEND_ROOT, 'database', 'migrate.js')], {
    cwd: BACKEND_ROOT,
    env: process.env,
    stdio: 'pipe',
  });
  migrated = true;
}

const { pool } = require('../../backend/config/db');
const { hashPassword } = require('../../backend/utils/passwords');

const MUTABLE_TABLES = [
  'order_payment_proofs',
  'online_payments',
  'order_status_history',
  'order_items',
  'orders',
  'user_recovery_codes',
  'login_activity',
  'audit_logs',
  'notifications',
  'sessions',
  'customer_sessions',
  'payments',
  'refunds',
  'return_items',
  'returns',
  'sale_items',
  'sales',
  'stock_movements',
  'medicine_batches',
  'purchase_items',
  'purchases',
  'suppliers',
  'medicines',
  'manufacturers',
  'categories',
  'users',
  'customers',
];

async function reset() {
  /* Remove proof files written by an earlier test. */
  try {
    require('fs').rmSync(process.env.PROOF_UPLOAD_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of MUTABLE_TABLES) {
      await conn.query(`TRUNCATE TABLE \`${table}\``);
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    /* The settings row is never truncated: the app needs it. Put it back to
       the values of a fresh install, so a VAT test cannot change another test. */
    await conn.query(
      `INSERT IGNORE INTO pharmacy_settings (id, name, address, currency, expiry_alert_days, receipt_footer)
       VALUES (1, 'Biftu Pharmacy', 'Jimma, Ethiopia', 'ETB', 90, 'Thank you. Keep medicines out of reach of children.')`
    );
    await conn.query(
      `UPDATE pharmacy_settings
       SET name = 'Biftu Pharmacy', address = 'Jimma, Ethiopia', phone = NULL, email = NULL,
           tin = NULL, vat_number = NULL, vat_registered = 0, vat_rate = 0,
           logo_path = NULL, receipt_header = NULL,
           receipt_footer = 'Thank you. Keep medicines out of reach of children.',
           expiry_alert_days = 90, updated_by = NULL,
           bank_name = NULL, bank_account_name = NULL, bank_account_number = NULL,
           bank_branch = NULL, bank_transfer_instructions = NULL,
           delivery_enabled = 1, delivery_fee = 0, free_delivery_threshold = NULL, min_order_amount = 0
       WHERE id = 1`
    );
  } finally {
    conn.release();
  }
}

async function roleId(name) {
  const [rows] = await pool.query('SELECT id FROM roles WHERE name = ?', [name]);
  if (rows.length === 0) throw new Error(`Role "${name}" is missing. Run the migrations.`);
  return rows[0].id;
}

let counter = 0;

async function createStaff(options = {}) {
  counter += 1;
  const {
    username = `staff${counter}`,
    password = 'Secret#1234',
    role = 'owner',
    active = 1,
    mustChange = 0,
    fullName = 'Test Staff',
  } = options;

  const hash = await hashPassword(password);
  const [result] = await pool.query(
    `INSERT INTO users (full_name, username, password_hash, role_id, is_active, must_change_password)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [fullName, username, hash, await roleId(role), active, mustChange]
  );
  return { id: result.insertId, username, password, role };
}

async function createCustomer(options = {}) {
  counter += 1;
  const {
    phone = `+2519${String(10000000 + counter)}`,
    password = 'Customer#1234',
    fullName = 'Test Customer',
    active = 1,
  } = options;

  const hash = await hashPassword(password);
  const [result] = await pool.query(
    'INSERT INTO customers (full_name, phone, password_hash, is_active) VALUES (?, ?, ?, ?)',
    [fullName, phone, hash, active]
  );
  return { id: result.insertId, phone, password };
}

async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function close() {
  await pool.end();
}

module.exports = {
  ensureSchema,
  reset,
  createStaff,
  createCustomer,
  roleId,
  query,
  close,
  pool,
};
