const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./helpers/db');
const { start } = require('./helpers/app');
const authController = require('../backend/controllers/authController');

const PASSWORD = 'Secret#1234';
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

async function signedIn() {
  await db.createStaff({ username: 'owner1', password: PASSWORD, role: 'owner' });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username: 'owner1', password: PASSWORD });
  assert.equal(login.status, 200);
  return client;
}

test('valid category and manufacturer ids are accepted', async () => {
  const client = await signedIn();
  const category = await client.post('/api/medicines/meta/categories', { name: 'Antibiotic' });
  const manufacturer = await client.post('/api/medicines/meta/manufacturers', { name: 'Acme Pharma' });
  assert.equal(category.status, 201);
  assert.equal(manufacturer.status, 201);

  const res = await client.post('/api/medicines', {
    name: 'Amoxicillin',
    selling_price: 10,
    category_id: category.body.data.id,
    manufacturer_id: manufacturer.body.data.id,
  });
  assert.equal(res.status, 201);
});

test('unknown category id returns 400', async () => {
  const client = await signedIn();
  const res = await client.post('/api/medicines', {
    name: 'Amoxicillin',
    selling_price: 10,
    category_id: 999999,
  });
  assert.equal(res.status, 400);
});

test('unknown manufacturer id returns 400', async () => {
  const client = await signedIn();
  const res = await client.post('/api/medicines', {
    name: 'Amoxicillin',
    selling_price: 10,
    manufacturer_id: 999999,
  });
  assert.equal(res.status, 400);
});

test('medicine update with unknown ids returns 400', async () => {
  const client = await signedIn();
  const created = await client.post('/api/medicines', { name: 'Paracetamol', selling_price: 10 });
  assert.equal(created.status, 201);

  const res = await client.put('/api/medicines/' + created.body.data.id, {
    name: 'Paracetamol',
    selling_price: 10,
    category_id: 999999,
  });
  assert.equal(res.status, 400);
});