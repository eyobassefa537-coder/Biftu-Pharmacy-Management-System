/*
 * Complete pharmacy settings and permission ID capacity.
 *
 * Covers the TiDB-safe permission key width, future permission insertion,
 * full settings save/load, logo storage, customer payment configuration and
 * access control.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');

const PASSWORD = 'Secret#1234';
const PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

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
});

async function ownerClient() {
  const owner = await db.createStaff({ username: 'settings-owner', password: PASSWORD, role: 'owner' });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username: owner.username, password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return client;
}

test('permission IDs use wide TiDB-safe columns and keep all existing relationships', async () => {
  const columns = await db.query(
    `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND ((TABLE_NAME = 'permissions' AND COLUMN_NAME = 'id')
          OR (TABLE_NAME = 'role_permissions' AND COLUMN_NAME = 'permission_id'))`
  );
  const byName = Object.fromEntries(columns.map((c) => [`${c.TABLE_NAME}.${c.COLUMN_NAME}`, c.COLUMN_TYPE]));
  assert.equal(byName['permissions.id'], 'int unsigned');
  assert.equal(byName['role_permissions.permission_id'], 'int unsigned');

  const permissions = await db.query('SELECT id, code FROM permissions ORDER BY id');
  assert.equal(permissions.length, 23);
  assert.equal(Number(permissions[0].id), 1);
  assert.equal(Number(permissions[permissions.length - 1].id), 23);
  assert.ok(permissions.some((p) => p.code === 'returns.view' && Number(p.id) === 23));

  const assignments = await db.query(
    `SELECT COUNT(*) AS total
       FROM role_permissions rp
       JOIN roles r ON r.id = rp.role_id
       JOIN permissions p ON p.id = rp.permission_id`
  );
  assert.equal(Number(assignments[0].total), 59);

  const fk = await db.query(
    `SELECT CONSTRAINT_NAME
       FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'role_permissions'
        AND CONSTRAINT_NAME = 'fk_role_permissions_permission'
        AND CONSTRAINT_TYPE = 'FOREIGN KEY'`
  );
  assert.equal(fk.length, 1);
});

test('a future permission can be inserted with an automatic id and linked to a role', async () => {
  const code = 'test.future.permission';
  try {
    const [result] = await db.pool.query(
      'INSERT INTO permissions (code, label) VALUES (?, ?)',
      [code, 'Future permission test']
    );
    assert.ok(Number(result.insertId) > 23);

    const [roles] = await db.pool.query("SELECT id FROM roles WHERE name = 'owner'");
    await db.pool.query(
      'INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
      [roles[0].id, result.insertId]
    );
    const rows = await db.query(
      `SELECT p.code, rp.permission_id
         FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = ? AND p.id = ?`,
      [roles[0].id, result.insertId]
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].code, code);
  } finally {
    await db.pool.query(
      `DELETE rp FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
        WHERE p.code = ?`,
      [code]
    );
    await db.pool.query('DELETE FROM permissions WHERE code = ?', [code]);
  }
});

test('all settings save, load, appear in receipts and reach the customer dashboard config', async () => {
  const owner = await ownerClient();
  const payload = {
    name: 'Test Pharmacy',
    address: 'Kebele 01, Jimma, Oromia, Ethiopia',
    phone: '+251911000000',
    email: 'settings@example.com',
    tin: '1234567890',
    vat_number: 'VAT-0099',
    vat_registered: true,
    vat_rate: 15,
    expiry_alert_days: 60,
    logo_path: PNG_1X1,
    receipt_header: 'Keep this receipt',
    receipt_footer: 'Thank you for your visit',
    bank_name: 'Test Bank',
    bank_account_name: 'Test Pharmacy PLC',
    bank_account_number: '1002003004005',
    bank_branch: 'Jimma Branch',
    bank_transfer_instructions: 'Use the order number as reference.',
    delivery_enabled: true,
    delivery_fee: 25,
    free_delivery_threshold: 300,
    min_order_amount: 20,
  };

  const saved = await owner.put('/api/settings', payload);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.name, payload.name);
  assert.equal(saved.body.data.vat_number, payload.vat_number);
  assert.equal(saved.body.data.logo_path, PNG_1X1);
  assert.equal(saved.body.data.bank_account_name, payload.bank_account_name);

  const loaded = await owner.get('/api/settings');
  assert.equal(loaded.status, 200);
  for (const key of Object.keys(payload)) {
    assert.deepEqual(loaded.body.data[key], payload[key], key);
  }

  const receipt = await owner.get('/api/settings/receipt');
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.data.name, payload.name);
  assert.equal(receipt.body.data.address, payload.address);
  assert.equal(receipt.body.data.phone, payload.phone);
  assert.equal(receipt.body.data.email, payload.email);
  assert.equal(receipt.body.data.tin, payload.tin);
  assert.equal(receipt.body.data.vat_number, payload.vat_number);
  assert.equal(receipt.body.data.logo_path, PNG_1X1);
  assert.equal(receipt.body.data.receipt_header, payload.receipt_header);
  assert.equal(receipt.body.data.receipt_footer, payload.receipt_footer);

  /* A partial save must not wipe earlier settings. */
  const partial = await owner.put('/api/settings', { name: payload.name, delivery_fee: 30 });
  assert.equal(partial.status, 200, JSON.stringify(partial.body));
  assert.equal(Number(partial.body.data.delivery_fee), 30);
  assert.equal(partial.body.data.vat_registered, true);
  assert.equal(partial.body.data.vat_number, payload.vat_number);
  assert.equal(partial.body.data.logo_path, PNG_1X1);
  assert.equal(partial.body.data.phone, payload.phone);
  assert.equal(partial.body.data.bank_account_number, payload.bank_account_number);

  const customer = await db.createCustomer({ phone: '+251970000099' });
  const cust = ctx.client();
  const login = await cust.post('/api/customer/auth/login', { phone: customer.phone, password: customer.password });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const config = await cust.get('/api/customer/orders/payment-config');
  assert.equal(config.status, 200, JSON.stringify(config.body));
  const data = config.body.data;
  assert.equal(data.pharmacy.name, payload.name);
  assert.equal(data.pharmacy.address, payload.address);
  assert.equal(data.pharmacy.phone, payload.phone);
  assert.equal(data.pharmacy.email, payload.email);
  assert.equal(data.pharmacy.logo_path, PNG_1X1);
  assert.equal(data.pharmacy.vat_number, payload.vat_number);
  assert.equal(data.bank.bank_name, payload.bank_name);
  assert.equal(data.bank.bank_account_name, payload.bank_account_name);
  assert.equal(data.bank.bank_account_number, payload.bank_account_number);
  assert.equal(data.bank.bank_branch, payload.bank_branch);
  assert.equal(data.bank.configured, true);
  assert.equal(Number(data.delivery.fee), 30);
  assert.equal(Number(data.delivery.free_above), 300);
  assert.equal(Number(data.delivery.min_order_amount), 20);
});

test('invalid logo is refused, clearing works, and non-owners cannot save settings', async () => {
  const owner = await ownerClient();
  const bad = await owner.put('/api/settings', { name: 'Test Pharmacy', logo_path: 'https://example.com/logo.png' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'invalid_logo');

  const withLogo = await owner.put('/api/settings', { name: 'Test Pharmacy', logo_path: PNG_1X1 });
  assert.equal(withLogo.status, 200);
  const cleared = await owner.put('/api/settings', { name: 'Test Pharmacy', logo_path: '' });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.data.logo_path, null);

  const cashier = await db.createStaff({ username: 'settings-cashier', password: PASSWORD, role: 'cashier' });
  const cashierClient = ctx.client();
  const login = await cashierClient.post('/api/auth/login', { username: cashier.username, password: PASSWORD });
  assert.equal(login.status, 200);
  const refused = await cashierClient.put('/api/settings', { name: 'Hacked', delivery_fee: 1 });
  assert.equal(refused.status, 403);
  assert.equal((await ctx.client().get('/api/settings')).status, 401);
});
