const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');

const PASSWORD = 'Secret#12345';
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

async function ownerClient() {
  await db.createStaff({ username: 'owner1', password: PASSWORD, role: 'owner' });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username: 'owner1', password: PASSWORD });
  assert.equal(login.status, 200);
  return client;
}

test('owner can create, view, edit and disable staff accounts', async () => {
  const client = await ownerClient();

  const created = await client.post('/api/users', {
    full_name: 'Test Cashier',
    username: 'cashier1',
    password: 'PharmaSecret#1234',
    role: 'cashier',
  });
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  assert.equal(created.body.data.role, 'cashier');
  assert.equal(created.body.data.must_change_password, true);

  const list = await client.get('/api/users');
  assert.equal(list.status, 200);
  assert.ok(list.body.data.some((user) => user.id === id));

  const got = await client.get('/api/users/' + id);
  assert.equal(got.status, 200);
  assert.equal(got.body.data.username, 'cashier1');

  const updated = await client.put('/api/users/' + id, {
    full_name: 'Cashier One',
    username: 'cashier1',
    role: 'cashier',
    is_active: true,
    confirmPassword: PASSWORD,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.full_name, 'Cashier One');

  const disabled = await client.patch('/api/users/' + id + '/status', { is_active: false });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.body.data.is_active, false);

  const reset = await client.post('/api/users/' + id + '/reset-password', { newPassword: 'NewSecret#1234', confirmPassword: PASSWORD });
  assert.equal(reset.status, 200);
});

test('a cashier cannot manage staff accounts', async () => {
  await db.createStaff({ username: 'cashier2', password: PASSWORD, role: 'cashier' });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username: 'cashier2', password: PASSWORD });
  assert.equal(login.status, 200);

  const res = await client.get('/api/users');
  assert.equal(res.status, 403);
});

test('an owner cannot disable their own account', async () => {
  const client = await ownerClient();
  const me = await client.get('/api/auth/me');
  const id = me.body.user.id;

  const res = await client.patch('/api/users/' + id + '/status', { is_active: false });
  assert.equal(res.status, 400);
});

test('roles endpoint returns the four roles', async () => {
  const client = await ownerClient();
  const res = await client.get('/api/users/roles');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 4);
});
test('an owner cannot change their own role', async () => {
  const client = await ownerClient();
  const me = await client.get('/api/auth/me');
  const id = me.body.user.id;

  const res = await client.put('/api/users/' + id, {
    full_name: 'Owner One',
    username: 'owner1',
    role: 'cashier',
    is_active: true,
    confirmPassword: PASSWORD,
  });
  assert.equal(res.status, 400);
});

test('the last active owner cannot be demoted', async () => {
  const client = await ownerClient();
  const list = await client.get('/api/users');
  const owner = list.body.data.find((user) => user.username === 'owner1');

  const res = await client.put('/api/users/' + owner.id, {
    full_name: owner.full_name,
    username: owner.username,
    role: 'cashier',
    is_active: true,
    confirmPassword: PASSWORD,
  });
  assert.equal(res.status, 400);
});

test('an owner can change another staff member role', async () => {
  const client = await ownerClient();
  const created = await client.post('/api/users', {
    full_name: 'Staff Two',
    username: 'stafftwo',
    password: 'PharmaSecret#1234',
    role: 'cashier',
  });
  assert.equal(created.status, 201);

  const updated = await client.put('/api/users/' + created.body.data.id, {
    full_name: 'Staff Two',
    username: 'stafftwo',
    role: 'pharmacist',
    is_active: true,
    confirmPassword: PASSWORD,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.role, 'pharmacist');
});

test('a cashier cannot change a role', async () => {
  await db.createStaff({ username: 'cashier3', password: PASSWORD, role: 'cashier' });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username: 'cashier3', password: PASSWORD });
  assert.equal(login.status, 200);

  const res = await client.put('/api/users/1', {
    full_name: 'Anyone',
    username: 'anyone',
    role: 'owner',
    is_active: true,
    confirmPassword: PASSWORD,
  });
  assert.equal(res.status, 403);
});
