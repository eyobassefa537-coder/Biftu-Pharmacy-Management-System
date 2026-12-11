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

test('a first login redirects the staff member to the password page', async () => {
  await db.createStaff({ username: 'fresh', password: 'Secret#1234', mustChange: 1 });
  const client = ctx.client();

  const login = await client.post('/api/auth/login', {
    username: 'fresh',
    password: 'Secret#1234',
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.must_change_password, true);
  assert.equal(login.body.dashboard, '/dashboard.html');

  const dashboard = await client.get('/dashboard.html');
  assert.equal(dashboard.status, 302);
  assert.equal(dashboard.headers.get('location'), '/password.html');

  const passwordPage = await client.get('/password.html');
  assert.equal(passwordPage.status, 200);

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.must_change_password, true);

  const blocked = await client.get('/api/auth/activity');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'password_change_required');
});

test('the password change opens the dashboard and returns a role home', async () => {
  await db.createStaff({ username: 'fresh', password: 'Secret#1234', mustChange: 1, role: 'pharmacist' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'fresh', password: 'Secret#1234' });

  const changed = await client.put('/api/auth/password', {
    currentPassword: 'Secret#1234',
    newPassword: 'BrandNew#1234',
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.user.must_change_password, false);
  assert.equal(changed.body.dashboard, '/dashboard.html');

  const dashboard = await client.get('/dashboard.html');
  assert.equal(dashboard.status, 200);

  const me = await client.get('/api/auth/me');
  assert.equal(me.body.user.must_change_password, false);
});

test('a later login goes straight to the dashboard', async () => {
  await db.createStaff({ username: 'fresh', password: 'Secret#1234', mustChange: 1 });
  const first = ctx.client();
  await first.post('/api/auth/login', { username: 'fresh', password: 'Secret#1234' });
  await first.put('/api/auth/password', {
    currentPassword: 'Secret#1234',
    newPassword: 'BrandNew#1234',
  });
  await first.post('/api/auth/logout');

  const again = ctx.client();
  const login = await again.post('/api/auth/login', {
    username: 'fresh',
    password: 'BrandNew#1234',
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.must_change_password, false);

  const dashboard = await again.get('/dashboard.html');
  assert.equal(dashboard.status, 200);
  assert.equal(again.cookies.get('biftu.sid') !== undefined, true);
});

test('a staff member without the first-login flag opens the dashboard at once', async () => {
  await db.createStaff({ username: 'ready', password: 'Secret#1234' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'ready', password: 'Secret#1234' });

  const dashboard = await client.get('/dashboard.html');
  assert.equal(dashboard.status, 200);
});

test('the page guard reads the first-login flag from the database, not the session', async () => {
  const staff = await db.createStaff({ username: 'later', password: 'Secret#1234' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'later', password: 'Secret#1234' });

  assert.equal((await client.get('/dashboard.html')).status, 200);

  /* The session is not touched. Only the database row changes. */
  await db.query('UPDATE users SET must_change_password = 1 WHERE id = ?', [staff.id]);

  const blocked = await client.get('/dashboard.html');
  assert.equal(blocked.status, 302);
  assert.equal(blocked.headers.get('location'), '/password.html');

  await db.query('UPDATE users SET must_change_password = 0 WHERE id = ?', [staff.id]);
  assert.equal((await client.get('/dashboard.html')).status, 200);
});

test('the session stores no first-login flag', async () => {
  await db.createStaff({ username: 'quiet', password: 'Secret#1234', mustChange: 1 });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'quiet', password: 'Secret#1234' });

  const rows = await db.query('SELECT data FROM sessions');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.includes('must_change_password'), false);
});

test('a closed account cannot open a protected page', async () => {
  const staff = await db.createStaff({ username: 'closed', password: 'Secret#1234' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'closed', password: 'Secret#1234' });

  await db.query('UPDATE users SET is_active = 0 WHERE id = ?', [staff.id]);

  const page = await client.get('/dashboard.html');
  assert.equal(page.status, 302);
  assert.equal(page.headers.get('location'), '/');
});

test('an unknown role still gets a safe home path', async () => {
  const { dashboardForRole } = require('../backend/services/authService');
  assert.equal(dashboardForRole('unknown-role'), '/dashboard.html');
  assert.equal(dashboardForRole('pharmacist'), '/dashboard.html');
});
