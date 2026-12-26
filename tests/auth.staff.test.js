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

test('sign in with the right password returns the user and a cookie', async () => {
  const staff = await db.createStaff({ username: 'amina', password: 'Secret#1234' });
  const client = ctx.client();

  const res = await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  assert.equal(res.status, 200);
  assert.equal(res.body.user.username, staff.username);
  assert.equal(res.body.user.role, 'owner');
  assert.equal(res.body.user.password_hash, undefined);
  assert.ok(client.cookies.get('biftu.sid'));
});

test('wrong password and unknown user give the same message and status', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();

  const wrong = await client.post('/api/auth/login', { username: 'amina', password: 'Wrong#9999' });
  const unknown = await client.post('/api/auth/login', { username: 'nobody', password: 'Wrong#9999' });

  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.message, unknown.body.message);
});

test('an inactive account cannot sign in and creates no session', async () => {
  const staff = await db.createStaff({ username: 'closed', active: 0 });
  const client = ctx.client();

  const res = await client.post('/api/auth/login', { username: 'closed', password: 'Secret#1234' });

  assert.equal(res.status, 401);
  assert.equal(client.cookies.get('biftu.sid'), undefined);
  assert.equal((await db.query('SELECT COUNT(*) AS c FROM sessions'))[0].c, 0);
  assert.equal(staff.username, 'closed');
});

test('a good sign-in sets last_login_at', async () => {
  const staff = await db.createStaff({ username: 'amina' });
  await ctx.client().post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  const rows = await db.query('SELECT last_login_at FROM users WHERE id = ?', [staff.id]);
  assert.ok(rows[0].last_login_at);
});

test('the session id changes after sign in', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();

  await client.get('/api/auth/me');
  const before = client.cookies.get('biftu.sid');

  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });
  const after = client.cookies.get('biftu.sid');

  assert.ok(after);
  assert.notEqual(before, after);
});

test('password change needs the current password and the new policy', async () => {
  await db.createStaff({ username: 'amina', password: 'Secret#12345' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#12345' });

  const wrong = await client.put('/api/auth/password', {
    currentPassword: 'Nope#0000',
    newPassword: 'NewSecret#1234',
  });
  assert.equal(wrong.status, 400);

  const short = await client.put('/api/auth/password', {
    currentPassword: 'Secret#1234',
    newPassword: 'short',
  });
  assert.equal(short.status, 422);

  const same = await client.put('/api/auth/password', {
    currentPassword: 'Secret#12345',
    newPassword: 'Secret#12345',
  });
  assert.equal(same.status, 400);

  const ok = await client.put('/api/auth/password', {
    currentPassword: 'Secret#12345',
    newPassword: 'NewSecret#1234',
  });
  assert.equal(ok.status, 200);

  const relogin = await ctx.client().post('/api/auth/login', {
    username: 'amina',
    password: 'NewSecret#1234',
  });
  assert.equal(relogin.status, 200);
});

test('must_change_password blocks other staff APIs until the password changes', async () => {
  await db.createStaff({ username: 'fresh', password: 'Secret#1234', mustChange: 1 });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'fresh', password: 'Secret#1234' });

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200);

  const blocked = await client.get('/api/auth/activity');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'password_change_required');

  const changed = await client.put('/api/auth/password', {
    currentPassword: 'Secret#1234',
    newPassword: 'BrandNew#1234',
  });
  assert.equal(changed.status, 200);

  const allowed = await client.get('/api/auth/activity');
  assert.equal(allowed.status, 200);
});

test('logout destroys the session row and clears the cookie', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  assert.equal((await db.query('SELECT COUNT(*) AS c FROM sessions'))[0].c, 1);

  const out = await client.post('/api/auth/logout');
  assert.equal(out.status, 204);
  assert.equal(client.cookies.get('biftu.sid'), undefined);

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 401);
});
