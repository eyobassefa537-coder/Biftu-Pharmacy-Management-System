const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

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

test('registration is rate limited after repeated attempts', async () => {
  const client = ctx.client();
  let lastStatus = 0;

  for (let i = 0; i < 11; i += 1) {
    const res = await client.post('/api/customer/auth/register', {
      full_name: 'Rate Limit Customer',
      phone: '0912345678',
      password: 'Customer#1234',
    });
    lastStatus = res.status;
    if (res.status === 429) break;
  }

  assert.equal(lastStatus, 429);
});

test('customer login is rate limited after repeated failures', async () => {
  await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  let lastStatus = 0;

  for (let i = 0; i < 9; i += 1) {
    const res = await client.post('/api/customer/auth/login', {
      phone: '+251970000001',
      password: 'Wrong#9999',
    });
    lastStatus = res.status;
    if (res.status === 429) break;
  }

  assert.equal(lastStatus, 429);
});

test('customer dashboard requires authentication', async () => {
  const client = ctx.client();
  const res = await client.get('/customer-dashboard');
  assert.equal(res.status, 302);
});

test('an inactive customer cannot open the dashboard', async () => {
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: customer.phone,
    password: customer.password,
  });

  await db.query('UPDATE customers SET is_active = 0 WHERE id = ?', [customer.id]);
  const res = await client.get('/customer-dashboard');
  assert.equal(res.status, 302);
});

test('a staff cookie cannot open customer routes', async () => {
  await db.createStaff({ username: 'staffguard', password: 'Secret#1234' });
  const client = ctx.client();
  await client.post('/api/auth/login', {
    username: 'staffguard',
    password: 'Secret#1234',
  });

  const page = await client.get('/customer-dashboard');
  const api = await client.get('/api/customer/auth/me');
  assert.equal(page.status, 302);
  assert.equal(api.status, 401);
});

test('a customer cookie cannot open staff routes', async () => {
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: customer.phone,
    password: customer.password,
  });

  const page = await client.get('/dashboard');
  const api = await client.get('/api/auth/me');
  assert.equal(page.status, 302);
  assert.equal(api.status, 401);
});

test('a logged-out customer cannot open the dashboard', async () => {
  const customer = await db.createCustomer({ phone: '+251970000001' });
  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: customer.phone,
    password: customer.password,
  });
  await client.post('/api/customer/auth/logout');

  const res = await client.get('/customer-dashboard');
  assert.equal(res.status, 302);
});

test('a customer can read only their own profile', async () => {
  const first = await db.createCustomer({ phone: '+251970000001' });
  const second = await db.createCustomer({ phone: '+251922222222' });

  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: first.phone,
    password: first.password,
  });

  const res = await client.get('/api/customer/auth/me');
  assert.equal(res.status, 200);
  assert.equal(res.body.customer.id, first.id);
  assert.notEqual(res.body.customer.id, second.id);
  assert.equal(res.body.customer.phone, first.phone);
});

test('customer passwords must have at least 10 characters', async () => {
  const short = await ctx.client().post('/api/customer/auth/register', {
    full_name: 'Short Password',
    phone: '0912345678',
    password: 'Short#123',
  });
  assert.equal(short.status, 422);

  const valid = await ctx.client().post('/api/customer/auth/register', {
    full_name: 'Valid Password',
    phone: '0912345679',
    password: 'LongEnough#1',
  });
  assert.equal(valid.status, 201);
});

test('the env example documents the customer session secret', () => {
  const file = path.join(__dirname, '..', 'backend', '.env.example');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /CUSTOMER_SESSION_SECRET=/);
});
