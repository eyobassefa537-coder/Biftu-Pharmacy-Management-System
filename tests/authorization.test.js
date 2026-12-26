const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');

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
});

async function signedIn(role, extra = {}) {
  const staff = await db.createStaff({ role, ...extra });
  const client = ctx.client();
  const res = await client.post('/api/auth/login', {
    username: staff.username,
    password: staff.password,
  });
  assert.equal(res.status, 200);
  return client;
}

test('a request without a session gets 401', async () => {
  const res = await ctx.client().get('/api/auth/activity');
  assert.equal(res.status, 401);
});

test('a role without audit.view gets 403', async () => {
  for (const role of ['cashier', 'pharmacist', 'inventory_manager']) {
    const client = await signedIn(role);
    const res = await client.get('/api/auth/activity');
    assert.equal(res.status, 403, `${role} must not read the audit list`);
  }
});

test('the owner can read the audit list', async () => {
  const client = await signedIn('owner');
  const res = await client.get('/api/auth/activity');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.data));
});

test('the permission matrix matches the seed', async () => {
  const rows = await db.query(
    `SELECT r.name AS role, COUNT(*) AS total
     FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
     GROUP BY r.name`
  );
  const counts = Object.fromEntries(rows.map((row) => [row.role, Number(row.total)]));

  assert.equal(counts.owner, 23);
  assert.equal(counts.pharmacist, 18);
  assert.equal(counts.cashier, 6);
  assert.equal(counts.inventory_manager, 12);
});

test('the role is read from the database, not from the session', async () => {
  const client = await signedIn('owner');
  assert.equal((await client.get('/api/auth/activity')).status, 200);

  const [user] = await db.query('SELECT id FROM users ORDER BY id DESC LIMIT 1');
  const cashierRole = await db.roleId('cashier');
  await db.query('UPDATE users SET role_id = ? WHERE id = ?', [cashierRole, user.id]);

  assert.equal((await client.get('/api/auth/activity')).status, 403);
});

test('a deactivated account is refused on its next request', async () => {
  const client = await signedIn('owner');
  assert.equal((await client.get('/api/auth/me')).status, 200);

  await db.query('UPDATE users SET is_active = 0');
  const res = await client.get('/api/auth/me');
  assert.equal(res.status, 401);
});

test('the me route returns the permission codes of the role', async () => {
  const client = await signedIn('cashier');
  const res = await client.get('/api/auth/me');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.permissions.sort(), [
    'medicines.view',
    'notifications.view',
    'orders.review',
    'returns.view',
    'sales.create',
    'sales.view',
  ]);
});
