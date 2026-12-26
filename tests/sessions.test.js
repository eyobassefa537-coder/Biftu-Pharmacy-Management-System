const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');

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

test('staff and customer sessions go to different tables', async () => {
  await db.createStaff({ username: 'amina' });
  await db.createCustomer({ phone: '+251930000001' });
  const client = ctx.client();

  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });
  await client.post('/api/customer/auth/login', {
    phone: '+251930000001',
    password: 'Customer#1234',
  });

  const staffRows = await db.query('SELECT COUNT(*) AS c FROM sessions');
  const customerRows = await db.query('SELECT COUNT(*) AS c FROM customer_sessions');

  assert.equal(Number(staffRows[0].c), 1);
  assert.equal(Number(customerRows[0].c), 1);
});

test('both logins can be active in one browser', async () => {
  await db.createStaff({ username: 'amina' });
  await db.createCustomer({ phone: '+251930000001' });
  const client = ctx.client();

  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });
  await client.post('/api/customer/auth/login', {
    phone: '+251930000001',
    password: 'Customer#1234',
  });

  assert.equal((await client.get('/api/auth/me')).status, 200);
  assert.equal((await client.get('/api/customer/auth/me')).status, 200);
});

test('an expired session is refused', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  await db.query('UPDATE sessions SET expires = 1');

  const res = await client.get('/api/auth/me');
  assert.equal(res.status, 401);
});

test('protected pages redirect to sign in without a session', async () => {
  const client = ctx.client();

  for (const path of ['/dashboard.html', '/password.html', '/dashboard', '/password']) {
    const res = await client.get(path);
    assert.equal(res.status, 302, `${path} must redirect`);
    assert.equal(res.headers.get('location'), '/');
  }
});

test('signed-in staff can open the protected pages', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  for (const path of ['/dashboard.html', '/password.html']) {
    const res = await client.get(path);
    assert.equal(res.status, 200, `${path} must open`);
  }
});

test('the cookies are HttpOnly and SameSite=Lax', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();

  const res = await client.post('/api/auth/login', {
    username: 'amina',
    password: 'Secret#1234',
  });

  const cookie = res.headers.getSetCookie().join(';');
  assert.match(cookie, /biftu\.sid=/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
});

test('a state change from another origin is blocked', async () => {
  const res = await ctx
    .client()
    .post('/api/auth/login', { username: 'amina', password: 'Secret#1234' }, { origin: 'https://evil.test' });

  assert.equal(res.status, 403);
});

test('a state change without an origin header is blocked', async () => {
  const client = ctx.client();
  const res = await client.request('/api/auth/login', {
    method: 'POST',
    body: { username: 'amina', password: 'Secret#1234' },
    origin: '',
    headers: { 'sec-fetch-site': 'cross-site' },
  });

  assert.equal(res.status, 403);
});

test('a same-origin state change is allowed', async () => {
  await db.createStaff({ username: 'amina' });
  const client = ctx.client();

  const res = await client.post('/api/auth/login', {
    username: 'amina',
    password: 'Secret#1234',
  });

  assert.equal(res.status, 200);
});

test('logout clears the customer cookie too', async () => {
  await db.createCustomer({ phone: '+251930000001' });
  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: '+251930000001',
    password: 'Customer#1234',
  });

  const out = await client.post('/api/customer/auth/logout');
  assert.equal(out.status, 204);
  assert.equal(client.cookies.get('biftu.cust.sid'), undefined);
  assert.equal((await client.get('/api/customer/auth/me')).status, 401);
});
