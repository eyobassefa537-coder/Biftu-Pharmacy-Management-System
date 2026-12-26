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

async function failLogin(client, username) {
  return client.post('/api/auth/login', { username, password: 'Wrong#9999' });
}

test('five failures lock the account, even with the right password', async () => {
  await db.createStaff({ username: 'amina', password: 'Secret#1234' });
  const client = ctx.client();

  for (let i = 0; i < 5; i += 1) {
    const res = await failLogin(client, 'amina');
    assert.equal(res.status, 401);
  }

  const blocked = await client.post('/api/auth/login', {
    username: 'amina',
    password: 'Secret#1234',
  });

  assert.equal(blocked.status, 429);
  assert.match(blocked.body.message, /15 minutes/);
});

test('a good sign-in clears the counter', async () => {
  await db.createStaff({ username: 'amina', password: 'Secret#1234' });
  const client = ctx.client();

  for (let i = 0; i < 4; i += 1) await failLogin(client, 'amina');

  const ok = await client.post('/api/auth/login', {
    username: 'amina',
    password: 'Secret#1234',
  });
  assert.equal(ok.status, 200);

  const after = await failLogin(ctx.client(), 'amina');
  assert.equal(after.status, 401);
});

test('one username does not block another from the same IP', async () => {
  await db.createStaff({ username: 'amina', password: 'Secret#1234' });
  await db.createStaff({ username: 'kebede', password: 'Secret#1234' });
  const client = ctx.client();

  for (let i = 0; i < 8; i += 1) await failLogin(client, 'amina');
  assert.equal((await failLogin(client, 'amina')).status, 429);

  const other = await client.post('/api/auth/login', {
    username: 'kebede',
    password: 'Secret#1234',
  });
  assert.equal(other.status, 200);
});

test('wrong 2FA codes are limited per IP', async () => {
  const client = ctx.client();

  for (let i = 0; i < 10; i += 1) {
    const res = await client.post('/api/auth/2fa/verify', { code: '123456' });
    assert.equal(res.status, 401);
  }

  const blocked = await client.post('/api/auth/2fa/verify', { code: '123456' });
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.message, /Too many wrong codes/);

  const recover = await client.post('/api/auth/2fa/recover', { recovery_code: 'abcdef1234' });
  assert.equal(recover.status, 429);
});

test('a failed login on an unknown name is counted too', async () => {
  const client = ctx.client();

  for (let i = 0; i < 8; i += 1) await failLogin(client, 'ghost');

  const res = await failLogin(client, 'ghost');
  assert.equal(res.status, 429);
});
