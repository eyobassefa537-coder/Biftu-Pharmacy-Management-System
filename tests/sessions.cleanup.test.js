const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');
const { clean } = require('../backend/database/clean-sessions');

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

function future() {
  return Math.floor(Date.now() / 1000) + 3600;
}

test('cleanup removes expired and orphaned staff sessions and keeps the live one', async () => {
  const staff = await db.createStaff({ username: 'amina' });
  const client = ctx.client();
  await client.post('/api/auth/login', { username: 'amina', password: 'Secret#1234' });

  const live = await db.query('SELECT session_id FROM sessions');
  assert.equal(live.length, 1);

  await db.query('INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)', [
    'expired-one',
    1,
    JSON.stringify({ cookie: {}, staff: { id: staff.id } }),
  ]);
  await db.query('INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)', [
    'orphan-one',
    future(),
    JSON.stringify({ cookie: {}, staff: { id: 999999 } }),
  ]);
  await db.query('INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)', [
    'broken-one',
    future(),
    'not json',
  ]);

  const result = await clean(db.pool);

  assert.equal(result.sessions.total, 4);
  assert.equal(result.sessions.removedExpired, 1);
  assert.equal(result.sessions.removedOrphaned, 2);
  assert.equal(result.sessions.kept, 1);

  const left = await db.query('SELECT session_id FROM sessions');
  assert.equal(left.length, 1);
  assert.equal(left[0].session_id, live[0].session_id);

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200, 'the live session must still work');
});

test('cleanup keeps a live customer session and removes an orphaned one', async () => {
  await db.createCustomer({ phone: '+251940000001' });
  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: '+251940000001',
    password: 'Customer#1234',
  });

  await db.query('INSERT INTO customer_sessions (session_id, expires, data) VALUES (?, ?, ?)', [
    'customer-orphan',
    future(),
    JSON.stringify({ cookie: {}, customer: { id: 999999 } }),
  ]);

  const result = await clean(db.pool);

  assert.equal(result.customer_sessions.total, 2);
  assert.equal(result.customer_sessions.removedExpired, 0);
  assert.equal(result.customer_sessions.removedOrphaned, 1);
  assert.equal(result.customer_sessions.kept, 1);

  const me = await client.get('/api/customer/auth/me');
  assert.equal(me.status, 200, 'the live customer session must still work');
});

test('cleanup removes a session of a deactivated staff member', async () => {
  const staff = await db.createStaff({ username: 'closed' });
  await db.query('INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)', [
    'closed-session',
    future(),
    JSON.stringify({ cookie: {}, staff: { id: staff.id } }),
  ]);
  await db.query('UPDATE users SET is_active = 0 WHERE id = ?', [staff.id]);

  const result = await clean(db.pool);

  assert.equal(result.sessions.removedOrphaned, 1);
  assert.equal(result.sessions.kept, 0);
});
