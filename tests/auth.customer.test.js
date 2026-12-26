const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');
const customerController = require('../backend/controllers/customerAuthController');
const { normalizePhone } = require('../backend/services/customerAuthService');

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

test('registration creates a customer and no staff account', async () => {
  const client = ctx.client();
  const res = await client.post('/api/customer/auth/register', {
    full_name: 'Hanna Tesfaye',
    phone: '0912345678',
    password: 'Customer#1234',
    role: 'owner',
  });

  assert.equal(res.status, 201);
  assert.equal(res.body.customer.phone, '+251912345678');
  assert.equal(res.body.customer.role, undefined);

  assert.equal((await db.query('SELECT COUNT(*) AS c FROM customers'))[0].c, 1);
  assert.equal((await db.query('SELECT COUNT(*) AS c FROM users'))[0].c, 0);
});

test('the same phone cannot register twice', async () => {
  const client = ctx.client();
  const first = await client.post('/api/customer/auth/register', {
    full_name: 'Hanna Tesfaye',
    phone: '0912345678',
    password: 'Customer#1234',
  });
  assert.equal(first.status, 201);

  const second = await client.post('/api/customer/auth/register', {
    full_name: 'Other Name',
    phone: '+251912345678',
    password: 'Customer#1234',
  });
  assert.equal(second.status, 409);
});

test('a short password is refused', async () => {
  const res = await ctx.client().post('/api/customer/auth/register', {
    full_name: 'Hanna Tesfaye',
    phone: '0912345678',
    password: '1234567',
  });
  assert.equal(res.status, 422);
});

test('an invalid phone number is refused', async () => {
  const res = await ctx.client().post('/api/customer/auth/register', {
    full_name: 'Hanna Tesfaye',
    phone: '12345',
    password: 'Customer#1234',
  });
  assert.equal(res.status, 422);
});

test('phone numbers are stored in one format', () => {
  assert.equal(normalizePhone('0912345678'), '+251912345678');
  assert.equal(normalizePhone('0712345678'), '+251712345678');
  assert.equal(normalizePhone('251912345678'), '+251912345678');
  assert.equal(normalizePhone('+251 912 345 678'), '+251912345678');
  assert.equal(normalizePhone('12345'), null);
});

test('a customer can sign in and read only their own profile', async () => {
  const customer = await db.createCustomer({ phone: '+251960000001' });
  const client = ctx.client();

  const login = await client.post('/api/customer/auth/login', {
    phone: '+251960000001',
    password: 'Customer#1234',
  });
  assert.equal(login.status, 200);
  assert.ok(client.cookies.get('biftu.cust.sid'));

  const me = await client.get('/api/customer/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.customer.id, customer.id);
  assert.equal(me.body.customer.password_hash, undefined);
});

test('a wrong password gives one message', async () => {
  await db.createCustomer({ phone: '+251960000001' });
  const client = ctx.client();

  const wrong = await client.post('/api/customer/auth/login', {
    phone: '+251960000001',
    password: 'Nope#12345',
  });
  const unknown = await client.post('/api/customer/auth/login', {
    phone: '+251922222222',
    password: 'Nope#12345',
  });

  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.message, unknown.body.message);
});

test('staff and customer logins are separate', async () => {
  await db.createStaff({ username: 'amina', password: 'Secret#1234' });
  await db.createCustomer({ phone: '+251960000001' });

  const onCustomer = await ctx.client().post('/api/customer/auth/login', {
    phone: 'amina',
    password: 'Secret#1234',
  });
  // "amina" is not a valid phone number, so the customer route refuses it.
  assert.equal(onCustomer.status, 422);

  const onStaff = await ctx.client().post('/api/auth/login', {
    username: '+251960000001',
    password: 'Customer#1234',
  });
  assert.equal(onStaff.status, 422);

  const customerNumber = await ctx.client().post('/api/auth/login', {
    username: 'customer',
    password: 'Customer#1234',
  });
  assert.equal(customerNumber.status, 401);
});

test('a customer cookie cannot open a staff route', async () => {
  await db.createCustomer({ phone: '+251960000001' });
  const client = ctx.client();
  await client.post('/api/customer/auth/login', {
    phone: '+251960000001',
    password: 'Customer#1234',
  });

  const staffMe = await client.get('/api/auth/me');
  assert.equal(staffMe.status, 401);

  const customerMe = await client.get('/api/customer/auth/me');
  assert.equal(customerMe.status, 200);
});
