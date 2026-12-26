/*
 * Local owner recovery: username and password reset from the terminal.
 * The tests use the real test database and the real sign-in routes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const ownerRecovery = require('../backend/services/ownerRecoveryService');

const PASSWORD = 'OldSecret#1234';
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

async function owner(username = 'oldadmin') {
  return db.createStaff({ username, password: PASSWORD, role: 'owner', fullName: 'Biftu Owner' });
}

test('the owner list shows no password or secret', async () => {
  await owner();
  const owners = await ownerRecovery.listOwners();
  assert.equal(owners.length, 1);
  assert.equal(owners[0].username, 'oldadmin');
  assert.equal(owners[0].password_hash, undefined);
  assert.equal(owners[0].totp_secret, undefined);
  assert.equal(owners[0].is_active, true);
});

test('recovery changes the username and password, and the new login works', async () => {
  const old = await owner();

  const result = await ownerRecovery.recover({
    username: 'oldadmin',
    newUsername: 'newowner',
    newPassword: 'NewSecret#5678',
  });
  assert.equal(result.username, 'newowner');
  assert.equal(result.username_changed, true);

  /* The password column holds a bcrypt hash, never the password. */
  const [row] = await db.query('SELECT username, password_hash, must_change_password FROM users WHERE id = ?', [old.id]);
  assert.equal(row.username, 'newowner');
  assert.match(row.password_hash, /^\$2[aby]\$12\$/);
  assert.notEqual(row.password_hash, 'NewSecret#5678');
  assert.equal(row.must_change_password, 0);

  const client = ctx.client();
  const wrongOld = await client.post('/api/auth/login', { username: 'oldadmin', password: PASSWORD });
  assert.equal(wrongOld.status, 401);

  const login = await client.post('/api/auth/login', {
    username: 'newowner',
    password: 'NewSecret#5678',
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(login.body.user.username, 'newowner');
  assert.equal(login.body.user.role, 'owner');

  /* Owner permissions still work. */
  const settings = await client.get('/api/settings');
  assert.equal(settings.status, 200);

  /* Logout ends the session, and the protected page API refuses it. */
  const closed = await client.post('/api/auth/logout');
  assert.equal(closed.status, 204);
  assert.equal((await client.get('/api/auth/me')).status, 401);
  assert.equal((await client.get('/api/settings')).status, 401);
});

test('recovery keeps every business record', async () => {
  const staff = await owner('shopowner');
  assert.ok(staff);

  const signed = ctx.client();
  const login = await signed.post('/api/auth/login', { username: 'shopowner', password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.body));

  const med = await signed.post('/api/medicines', {
    name: 'Recovery Test Medicine',
    unit: 'Tablet',
    selling_price: 10,
    purchase_cost: 5,
  });
  assert.equal(med.status, 201, JSON.stringify(med.body));

  const before = await db.query('SELECT COUNT(*) AS total FROM medicines');
  await ownerRecovery.recover({
    username: 'shopowner',
    newUsername: 'shopowner2',
    newPassword: 'AnotherGood#99',
  });
  const after = await db.query('SELECT COUNT(*) AS total FROM medicines');
  assert.equal(Number(after[0].total), Number(before[0].total));
  assert.equal(Number(after[0].total), 1);
});

test('recovery refuses a weak password, a taken username and a non-owner', async () => {
  await owner();
  await db.createStaff({ username: 'kebede', role: 'cashier' });

  await assert.rejects(
    () =>
      ownerRecovery.recover({
        username: 'oldadmin',
        newPassword: 'password1234',
      }),
    (err) => err.status === 400 && err.code === 'weak_password'
  );

  await assert.rejects(
    () =>
      ownerRecovery.recover({
        username: 'oldadmin',
        newUsername: 'kebede',
        newPassword: 'AnotherGood#99',
      }),
    (err) => err.status === 409 && err.code === 'username_taken'
  );

  await assert.rejects(
    () =>
      ownerRecovery.recover({
        username: 'kebede',
        newPassword: 'AnotherGood#99',
      }),
    (err) => err.status === 400 && err.code === 'not_owner'
  );

  await assert.rejects(
    () =>
      ownerRecovery.recover({
        username: 'ghost',
        newPassword: 'AnotherGood#99',
      }),
    (err) => err.status === 404
  );

  await assert.rejects(
    () =>
      ownerRecovery.recover({
        username: 'oldadmin',
        newUsername: 'a b',
        newPassword: 'AnotherGood#99',
      }),
    (err) => err.status === 400 && err.code === 'invalid_username'
  );
});

test('recovery unlocks the account, can turn 2FA off and closes old sessions', async () => {
  const staff = await owner('lockedowner');
  const staffClient = ctx.client();
  await staffClient.post('/api/auth/login', { username: 'lockedowner', password: PASSWORD });
  assert.equal((await staffClient.get('/api/auth/me')).status, 200);

  await db.query(
    `UPDATE users
        SET failed_login_count = 9, lock_level = 1, locked_until = DATE_ADD(NOW(), INTERVAL 60 MINUTE),
            totp_enabled = 1, totp_secret = 'JBSWY3DPEHPK3PXP'
      WHERE id = ?`,
    [staff.id]
  );
  await db.query(
    `INSERT INTO user_recovery_codes (user_id, code_lookup, code_hash) VALUES (?, 'lookup1', 'hash1')`,
    [staff.id]
  );

  const result = await ownerRecovery.recover({
    username: 'lockedowner',
    newPassword: 'UnlockedNow#77',
    disableTwoFactor: true,
  });
  assert.equal(result.two_factor_disabled, true);

  const [row] = await db.query(
    'SELECT failed_login_count, locked_until, lock_level, totp_enabled, totp_secret FROM users WHERE id = ?',
    [staff.id]
  );
  assert.equal(Number(row.failed_login_count), 0);
  assert.equal(row.locked_until, null);
  assert.equal(Number(row.lock_level), 0);
  assert.equal(Boolean(row.totp_enabled), false);
  assert.equal(row.totp_secret, null);

  const codes = await db.query('SELECT COUNT(*) AS total FROM user_recovery_codes WHERE user_id = ?', [staff.id]);
  assert.equal(Number(codes[0].total), 0);

  /* The session that was open before the recovery is gone. */
  assert.equal((await staffClient.get('/api/auth/me')).status, 401);

  const fresh = ctx.client();
  const login = await fresh.post('/api/auth/login', { username: 'lockedowner', password: 'UnlockedNow#77' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(login.body.twoFactorRequired, undefined);
});
