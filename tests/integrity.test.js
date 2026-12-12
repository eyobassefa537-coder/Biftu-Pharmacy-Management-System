/*
 * Data integrity and search safety.
 * Each test uses the real server, the real test database and the real routes.
 */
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

const futureDate = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

async function signedIn(role = 'owner', username = `user${role}`) {
  await db.createStaff({ username, password: PASSWORD, role });
  const client = ctx.client();
  const login = await client.post('/api/auth/login', { username, password: PASSWORD });
  assert.equal(login.status, 200, 'sign in must work');
  return client;
}

async function addMedicine(client, overrides = {}) {
  const res = await client.post('/api/medicines', {
    name: 'Paracetamol 500mg',
    unit: 'Tablet',
    selling_price: 10,
    purchase_cost: 6,
    min_stock_level: 5,
    ...overrides,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

async function stockIn(client, medicineId, quantity, extra = {}) {
  const res = await client.post('/api/inventory/stock-in', {
    medicine_id: medicineId,
    quantity,
    expiry_date: futureDate(365),
    batch_number: `B-${Math.random().toString(36).slice(2, 8)}`,
    purchase_price: 6,
    selling_price: 10,
    ...extra,
  });
  return res;
}

async function sell(client, medicineId, quantity, extra = {}) {
  return client.post('/api/sales', {
    client_reference: `ref-${Math.random().toString(36).slice(2, 12)}`,
    items: [{ medicine_id: medicineId, quantity }],
    payment_method: 'cash',
    ...extra,
  });
}

async function supplier(client, name = 'Jimma Pharma Supply') {
  const res = await client.post('/api/suppliers', { name });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

async function purchase(client, supplierId, items, extra = {}) {
  return client.post('/api/purchases', {
    client_reference: `po-${Math.random().toString(36).slice(2, 12)}`,
    supplier_id: supplierId,
    items,
    ...extra,
  });
}

test('1. two medicines without a code both keep a unique code', async () => {
  const client = await signedIn();
  const first = await addMedicine(client, { name: 'No Code One' });
  const second = await addMedicine(client, { name: 'No Code Two' });

  assert.match(first.code, /^MED-\d{5}$/);
  assert.match(second.code, /^MED-\d{5}$/);
  assert.notEqual(first.code, second.code);

  const list = await client.get('/api/medicines?limit=100');
  const codes = list.body.data.map((m) => m.code);
  assert.equal(new Set(codes).size, codes.length);
});

test('2. a duplicate medicine code is refused', async () => {
  const client = await signedIn();
  await addMedicine(client, { name: 'First', code: 'PCM-001' });

  const res = await client.post('/api/medicines', { name: 'Second', code: 'PCM-001', selling_price: 5 });
  assert.equal(res.status, 409);

  const list = await client.get('/api/medicines');
  assert.equal(list.body.total, 1);
});

test('3. the same purchase form sent twice adds stock once', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  const shop = await supplier(client);
  const reference = 'purchase-twice-1';

  const body = {
    client_reference: reference,
    supplier_id: shop.id,
    items: [
      {
        medicine_id: med.id,
        batch_number: 'LOT-TWICE',
        quantity: 10,
        expiry_date: futureDate(400),
        purchase_price: 6,
        selling_price: 10,
      },
    ],
  };

  const first = await client.post('/api/purchases', body);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.duplicate, false);

  const second = await client.post('/api/purchases', body);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.data.id, first.body.data.id);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 10);

  const rows = await db.query('SELECT COUNT(*) AS c FROM purchases');
  assert.equal(rows[0].c, 1);
  const batches = await db.query('SELECT SUM(quantity_available) AS q FROM medicine_batches');
  assert.equal(Number(batches[0].q), 10);
});

test('4. a batch with another expiry date is refused, not merged', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  const shop = await supplier(client);

  const first = await purchase(client, shop.id, [
    {
      medicine_id: med.id,
      batch_number: 'LOT-SAME',
      quantity: 5,
      expiry_date: futureDate(400),
      purchase_price: 6,
      selling_price: 10,
    },
  ]);
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const clash = await purchase(client, shop.id, [
    {
      medicine_id: med.id,
      batch_number: 'LOT-SAME',
      quantity: 5,
      expiry_date: futureDate(200),
      purchase_price: 6,
      selling_price: 10,
    },
  ]);
  assert.equal(clash.status, 409);
  assert.equal(clash.body.code, 'batch_expiry_conflict');

  const batches = await db.query('SELECT expiry_date, quantity_available FROM medicine_batches');
  assert.equal(batches.length, 1);
  assert.equal(Number(batches[0].quantity_available), 5);
  assert.equal(new Date(batches[0].expiry_date).toISOString().slice(0, 10), futureDate(400));

  const purchases = await db.query('SELECT COUNT(*) AS c FROM purchases');
  assert.equal(purchases[0].c, 1);
});

test('5. a purchase does not change the medicine catalog prices', async () => {
  const client = await signedIn();
  const med = await addMedicine(client, { selling_price: 10, purchase_cost: 6 });
  const shop = await supplier(client);

  const res = await purchase(client, shop.id, [
    {
      medicine_id: med.id,
      batch_number: 'LOT-PRICE',
      quantity: 4,
      expiry_date: futureDate(300),
      purchase_price: 8,
      selling_price: 15,
    },
  ]);
  assert.equal(res.status, 201, JSON.stringify(res.body));

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(Number(detail.body.data.selling_price), 10);
  assert.equal(Number(detail.body.data.purchase_cost), 6);
  assert.equal(Number(detail.body.data.batches[0].selling_price), 15);
});

test('6. stock-in with the same batch and another expiry is refused', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);

  const first = await stockIn(client, med.id, 5, { batch_number: 'B-SAME', expiry_date: futureDate(400) });
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const clash = await stockIn(client, med.id, 5, { batch_number: 'B-SAME', expiry_date: futureDate(100) });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.code, 'batch_expiry_conflict');

  const same = await stockIn(client, med.id, 5, { batch_number: 'B-SAME', expiry_date: futureDate(400) });
  assert.equal(same.status, 201);

  const batches = await db.query('SELECT COUNT(*) AS c, SUM(quantity_available) AS q FROM medicine_batches');
  assert.equal(batches[0].c, 1);
  assert.equal(Number(batches[0].q), 10);
});

test('7. two sales at the same moment never sell more than the stock', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 5);

  const [a, b] = await Promise.all([
    sell(client, med.id, 4, { client_reference: 'race-sale-aaa' }),
    sell(client, med.id, 4, { client_reference: 'race-sale-bbb' }),
  ]);

  const codes = [a.status, b.status].sort();
  assert.deepEqual(codes, [201, 409]);
  const refused = a.status === 409 ? a : b;
  assert.equal(refused.body.code, 'insufficient_stock');

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 1);

  const batches = await db.query('SELECT quantity_available FROM medicine_batches');
  assert.equal(Number(batches[0].quantity_available), 1);

  const movements = await db.query("SELECT COUNT(*) AS c FROM stock_movements WHERE type = 'sale'");
  assert.equal(movements[0].c, 1);
});

test('8. the database refuses a negative batch quantity', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 3);

  const [batch] = await db.query('SELECT id FROM medicine_batches WHERE medicine_id = ?', [med.id]);

  /* The column is UNSIGNED and a CHECK constraint backs it up. */
  await assert.rejects(
    () => db.query('UPDATE medicine_batches SET quantity_available = -1 WHERE id = ?', [batch.id]),
    (err) => /out of range|check|constraint/i.test(err.message)
  );

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 3);
});

test('9. a failed purchase writes nothing at all', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  const shop = await supplier(client);

  /* First batch exists with another expiry, so the second line fails. */
  await stockIn(client, med.id, 3, { batch_number: 'B-OLDER', expiry_date: futureDate(100) });

  const res = await purchase(client, shop.id, [
    {
      medicine_id: med.id,
      batch_number: 'B-NEW',
      quantity: 2,
      expiry_date: futureDate(300),
      purchase_price: 6,
      selling_price: 10,
    },
    {
      medicine_id: med.id,
      batch_number: 'B-OLDER',
      quantity: 2,
      expiry_date: futureDate(300),
      purchase_price: 6,
      selling_price: 10,
    },
  ]);
  assert.equal(res.status, 409);

  const purchases = await db.query('SELECT COUNT(*) AS c FROM purchases');
  assert.equal(purchases[0].c, 0);
  const items = await db.query('SELECT COUNT(*) AS c FROM purchase_items');
  assert.equal(items[0].c, 0);
  const batches = await db.query('SELECT COUNT(*) AS c, SUM(quantity_available) AS q FROM medicine_batches');
  assert.equal(batches[0].c, 1);
  assert.equal(Number(batches[0].q), 3);
});

test('10. a sale that cannot be paid leaves no trace and frees its reference', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 2);
  const reference = 'refused-sale-0001';

  const refused = await sell(client, med.id, 5, { client_reference: reference });
  assert.equal(refused.status, 409);

  const sales = await db.query('SELECT COUNT(*) AS c FROM sales');
  assert.equal(sales[0].c, 0);
  const payments = await db.query('SELECT COUNT(*) AS c FROM payments');
  assert.equal(payments[0].c, 0);

  await stockIn(client, med.id, 5);
  const ok = await sell(client, med.id, 5, { client_reference: reference });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.duplicate, false);

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, 2);
});

test('11. payment and refund figures stay exact', async () => {
  const client = await signedIn();
  const med = await addMedicine(client, { selling_price: 12.5 });
  await stockIn(client, med.id, 10);

  const sale = await sell(client, med.id, 3, { discount: 2.5 });
  assert.equal(sale.status, 201);
  assert.equal(Number(sale.body.data.subtotal), 37.5);
  assert.equal(Number(sale.body.data.discount), 2.5);
  assert.equal(Number(sale.body.data.total), 35);
  assert.equal(Number(sale.body.data.payments[0].amount), 35);

  const back = await client.post('/api/returns', {
    sale_id: sale.body.data.id,
    client_reference: 'integrity-return-1',
    reason: 'One unit came back',
    refund_method: 'cash',
    items: [{ sale_item_id: sale.body.data.items[0].id, quantity: 1, condition: 'sellable' }],
  });
  assert.equal(back.status, 201);
  assert.equal(Number(back.body.data.refund_amount), 11.67);

  const report = await client.get('/api/reports/sales');
  assert.equal(report.body.totals.gross_total, 35);
  assert.equal(report.body.totals.refund_total, 11.67);
  assert.equal(report.body.totals.net_total, 23.33);
});

test('12. the stock movement history follows the stock', async () => {
  const client = await signedIn();
  const med = await addMedicine(client);
  await stockIn(client, med.id, 10);
  const sale = await sell(client, med.id, 4);
  await client.post(`/api/sales/${sale.body.data.id}/cancel`, { reason: 'Wrong medicine' });

  const movements = await client.get(`/api/inventory/movements?medicine_id=${med.id}`);
  const rows = movements.body.data.slice().reverse();

  let running = 0;
  for (const row of rows) {
    assert.equal(row.quantity_before, running);
    running += row.quantity_change;
    assert.equal(row.quantity_after, running);
  }

  const detail = await client.get(`/api/medicines/${med.id}`);
  assert.equal(detail.body.data.stock_quantity, running);
  assert.equal(running, 10);
});

test('13. search treats % and _ as plain characters everywhere', async () => {
  const client = await signedIn();

  await addMedicine(client, { name: 'Cleaning 100% Alcohol', selling_price: 20 });
  await addMedicine(client, { name: 'Vitamin_B Complex', selling_price: 15 });
  await addMedicine(client, { name: 'Paracetamol 500mg', selling_price: 10 });

  const percent = await client.get('/api/medicines?q=' + encodeURIComponent('100%'));
  assert.equal(percent.body.total, 1);
  assert.equal(percent.body.data[0].name, 'Cleaning 100% Alcohol');

  const onlyPercent = await client.get('/api/medicines?q=' + encodeURIComponent('%'));
  assert.equal(onlyPercent.body.total, 1);
  assert.equal(onlyPercent.body.data[0].name, 'Cleaning 100% Alcohol');

  const underscore = await client.get('/api/medicines?q=' + encodeURIComponent('_'));
  assert.equal(underscore.body.total, 1);
  assert.equal(underscore.body.data[0].name, 'Vitamin_B Complex');

  const code = await client.get('/api/medicines?code=' + encodeURIComponent('%'));
  assert.equal(code.body.total, 0);

  /* A wildcard must not act as "every record". */
  const all = await client.get('/api/medicines?q=' + encodeURIComponent('%%'));
  assert.equal(all.body.total, 0);
});

test('14. search is safe in suppliers, purchases, sales, movements and returns', async () => {
  const client = await signedIn();
  const med = await addMedicine(client, { name: 'Search 50% Med' });
  const shop = await supplier(client, 'Supplier 10% Off');
  await stockIn(client, med.id, 5, { batch_number: 'LOT_%_1' });

  const sale = await sell(client, med.id, 1);
  await client.post('/api/returns', {
    sale_id: sale.body.data.id,
    client_reference: 'search-return-0001',
    reason: 'Search test return',
    refund_method: 'cash',
    items: [{ sale_item_id: sale.body.data.items[0].id, quantity: 1, condition: 'sellable' }],
  });

  const suppliers = await client.get('/api/suppliers?q=' + encodeURIComponent('%'));
  assert.equal(suppliers.body.total, 1);

  const purchases = await client.get('/api/purchases?q=' + encodeURIComponent('%'));
  assert.equal(purchases.body.total, 0);

  const sales = await client.get('/api/sales?q=' + encodeURIComponent('%'));
  assert.equal(sales.body.total, 0);

  /* Only the medicine with a real % in its name is found, never every row. */
  const plain = await addMedicine(client, { name: 'Plain Search Med', selling_price: 5 });
  await stockIn(client, plain.id, 2);
  const movements = await client.get('/api/inventory/movements?q=' + encodeURIComponent('%'));
  assert.ok(movements.body.total >= 1);
  assert.ok(
    movements.body.data.every((row) => row.medicine_name.includes('%')),
    'only a literal % match may appear'
  );

  const movesByName = await client.get('/api/inventory/movements?q=' + encodeURIComponent('50%'));
  assert.ok(movesByName.body.total >= 1);
  assert.equal(movesByName.body.data[0].medicine_name, 'Search 50% Med');

  const returns = await client.get('/api/returns?q=' + encodeURIComponent('%'));
  assert.equal(returns.body.total, 0);

  const foundReturns = await client.get('/api/returns?q=' + encodeURIComponent(sale.body.data.receipt_no));
  assert.equal(foundReturns.body.total, 1);
});

test('15. unusual search terms do not break a list', async () => {
  const client = await signedIn();
  await addMedicine(client, { name: 'Normal Medicine' });

  const terms = ["O'Brien", 'quote"here', 'back\\slash', '100%', 'a_b', '%%%', '   ', 'ünïcode', '1=1', '; DROP TABLE medicines; --'];

  for (const term of terms) {
    const res = await client.get('/api/medicines?q=' + encodeURIComponent(term));
    assert.equal(res.status, 200, `search failed for ${term}`);
  }

  const stillThere = await client.get('/api/medicines');
  assert.equal(stillThere.body.total, 1);
});
