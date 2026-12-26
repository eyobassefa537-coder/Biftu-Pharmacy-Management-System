const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const setupController = require('../backend/controllers/setupController');

const STRONG = 'OwnerPass#2026';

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
  setupController.resetLimiter();
});

test('setup is required while no owner account exists', async () => {
  const client = ctx.client();
  const res = await client.get('/api/setup/status');
  assert.equal(res.status, 200);
  assert.equal(res.body.setupRequired, true);
});

test('the home page sends the browser to the setup page while no owner exists', async () => {
  const res = await fetch(`${ctx.baseUrl}/`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/setup.html');
});

test('the first owner is created once with a hashed password', async () => {
  const client = ctx.client();

  const created = await client.post('/api/setup/owner', {
    full_name: 'Biftu Owner',
    username: 'firstowner',
    password: STRONG,
    confirm_password: STRONG,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.user.role, 'owner');
  assert.equal(created.body.user.username, 'firstowner');
  assert.equal(created.body.user.password, undefined);

  const [row] = await db.query('SELECT password_hash, is_active, must_change_password FROM users WHERE username = ?', [
    'firstowner',
  ]);
  assert.ok(row.password_hash.startsWith('$2'), 'the password must be a bcrypt hash');
  assert.notEqual(row.password_hash, STRONG);
  assert.equal(row.is_active, 1);
  assert.equal(row.must_change_password, 0);

  const status = await client.get('/api/setup/status');
  assert.equal(status.body.setupRequired, false);

  const login = await client.post('/api/auth/login', { username: 'firstowner', password: STRONG });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'owner');
});

test('setup signs the new owner in and opens the dashboard', async () => {
  const client = ctx.client();

  const created = await client.post('/api/setup/owner', {
    full_name: 'Biftu Owner',
    username: 'firstowner',
    password: STRONG,
    confirm_password: STRONG,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.dashboard, '/dashboard.html');
  assert.ok(client.cookies.has('biftu.sid'), 'the setup must start a staff session');

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, 'firstowner');
  assert.equal(me.body.user.role, 'owner');

  const dashboard = await client.get('/dashboard.html');
  assert.equal(dashboard.status, 200);

  const home = await client.get('/');
  assert.equal(home.status, 200);
  assert.ok(home.text.includes('id="login-form"'));
});

test('a second owner cannot be registered from the setup page', async () => {
  const client = ctx.client();
  const first = await client.post('/api/setup/owner', {
    full_name: 'Biftu Owner',
    username: 'firstowner',
    password: STRONG,
    confirm_password: STRONG,
  });
  assert.equal(first.status, 201);

  const second = await ctx.client().post('/api/setup/owner', {
    full_name: 'Other Owner',
    username: 'otherowner',
    password: STRONG,
    confirm_password: STRONG,
  });
  assert.equal(second.status, 409);
  assert.equal((await db.query('SELECT id FROM users')).length, 1);
});

test('a short password and a different confirmation are refused', async () => {
  const client = ctx.client();

  const short = await client.post('/api/setup/owner', {
    full_name: 'Biftu Owner',
    username: 'firstowner',
    password: 'short',
    confirm_password: 'short',
  });
  assert.equal(short.status, 422);

  const mismatch = await client.post('/api/setup/owner', {
    full_name: 'Biftu Owner',
    username: 'firstowner',
    password: STRONG,
    confirm_password: 'OtherPass#2026',
  });
  assert.equal(mismatch.status, 422);

  assert.equal((await db.query('SELECT id FROM users')).length, 0);
});

test('the setup page itself is reachable', async () => {
  const res = await fetch(`${ctx.baseUrl}/setup.html`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('id="setup-form"'));
});
