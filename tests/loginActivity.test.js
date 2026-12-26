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

test('a good staff sign-in writes one success row', async () => {
  const staff = await db.createStaff({ username: 'amina' });
  await ctx.client().post('/api/auth/login', {
    username: 'amina',
    password: 'Secret#1234',
  });

  const rows = await db.query('SELECT * FROM login_activity ORDER BY id');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_type, 'user');
  assert.equal(rows[0].actor_id, staff.id);
  assert.equal(rows[0].success, 1);
  assert.equal(rows[0].username_tried, 'amina');
  assert.ok(rows[0].ip);
});

test('a failed sign-in keeps the name tried and no user id', async () => {
  await db.createStaff({ username: 'amina' });
  await ctx.client().post('/api/auth/login', {
    username: 'amina',
    password: 'Wrong#9999',
  });

  const rows = await db.query('SELECT * FROM login_activity');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].success, 0);
  assert.equal(rows[0].actor_id, null);
  assert.equal(rows[0].username_tried, 'amina');
});

test('a customer sign-in records the customer actor type', async () => {
  const customer = await db.createCustomer({ phone: '+251950000001' });
  await ctx.client().post('/api/customer/auth/login', {
    phone: '+251950000001',
    password: 'Customer#1234',
  });

  const rows = await db.query('SELECT * FROM login_activity');
  assert.equal(rows[0].actor_type, 'customer');
  assert.equal(rows[0].actor_id, customer.id);
  assert.equal(rows[0].success, 1);
});

test('a long user agent is cut to 255 characters', async () => {
  await db.createStaff({ username: 'amina' });
  const longAgent = 'Browser/' + 'x'.repeat(500);

  await ctx.client().post(
    '/api/auth/login',
    { username: 'amina', password: 'Secret#1234' },
    { headers: { 'user-agent': longAgent } }
  );

  const rows = await db.query('SELECT user_agent FROM login_activity');
  assert.equal(rows[0].user_agent.length, 255);
});

test('the audit list returns the newest rows first', async () => {
  await db.createStaff({ username: 'amina' });
  await ctx.client().post('/api/auth/login', {
    username: 'amina',
    password: 'Wrong#9999',
  });

  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  const res = await client.get('/api/auth/activity');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 2);
  assert.equal(res.body.data[0].success, 1);
  assert.equal(res.body.data[1].success, 0);
});
