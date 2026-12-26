const { test, expect } = require('@playwright/test');

async function login(page, username = 'admin', password = 'Admin#123456') {
  await page.goto('/index.html');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('#login-btn');
  await page.waitForURL('**/dashboard.html');
}

async function addMedicine(page, name, opening, minimum) {
  await page.click('a[data-view="medicines"]');
  await page.click('#med-add');
  await page.fill('#f-name', name);
  await page.fill('#f-price', '12');
  await page.fill('#f-min', String(minimum));
  await page.fill('#f-open', String(opening));
  await page.fill('#f-expiry', '2030-01-01');
  await page.click('.modal button[data-act="save"]');
  await expect(page.locator('.modal')).toHaveCount(0);
  /* The catalog has more than one page in a full run, so search for the new row. */
  await page.fill('#med-search', name);
  await expect(page.locator('text=' + name)).toBeVisible();
}

async function sellOne(page, name) {
  await page.click('a[data-view="pos"]');
  await page.fill('#pos-search', name);
  await page.click('.pos-item:has-text("' + name + '")');
  await page.click('.modal button[data-act="add"]');
  await page.click('#pos-pay');
  await expect(page.locator('text=/Sale completed|Receipt/').first()).toBeVisible();
  await page.click('.modal [data-act="close"]');
}

async function findMedicine(page, name) {
  const res = await page.request.get('/api/medicines?limit=20&q=' + encodeURIComponent(name));
  const body = await res.json();
  return body.data.find((row) => row.name === name);
}

test.describe('Returns, refunds and stock alerts', () => {
  test('a return restocks stock and records the refund', async ({ page }) => {
    const name = 'Return Medicine ' + Date.now();
    await login(page);
    await addMedicine(page, name, 5, 2);
    await sellOne(page, name);

    const medicine = await findMedicine(page, name);
    const sales = await (await page.request.get('/api/sales?limit=1')).json();
    const sale = sales.data.find((row) => row.receipt_no) || sales.data[0];

    await page.click('a[data-view="returns"]');
    await page.fill('#rt-receipt', sale.receipt_no);
    await page.click('#rt-find');
    await expect(page.locator('#rt-reason')).toBeVisible();

    await page.locator('[data-qty]').first().fill('1');
    await page.fill('#rt-reason', 'Customer returned one unit');
    await page.click('#rt-submit');
    await expect(page.locator('text=RETURN RECEIPT')).toBeVisible();
    await page.click('.modal [data-act="close"]');

    const detail = await (await page.request.get('/api/medicines/' + medicine.id)).json();
    expect(detail.data.stock_quantity).toBe(5);

    const returns = await (await page.request.get('/api/returns?limit=1')).json();
    expect(returns.data[0].quantity).toBe(1);
    expect(Number(returns.data[0].refund_amount)).toBe(12);

    const movements = await (
      await page.request.get('/api/inventory/movements?medicine_id=' + medicine.id + '&limit=50')
    ).json();
    const restock = movements.data.find((row) => row.type === 'return');
    expect(restock).toBeTruthy();
    expect(restock.quantity_change).toBe(1);

    const saleCheck = await (
      await page.request.get('/api/sales?limit=20&q=' + encodeURIComponent(sale.receipt_no))
    ).json();
    expect(Number(saleCheck.summary.refund_total)).toBe(12);
    expect(Number(saleCheck.summary.total_sales)).toBe(0);
  });

  test('a cashier cannot process a return', async ({ page }) => {
    await login(page, 'cashierbrowser', 'Secret#123456');
    await page.click('a[data-view="returns"]');
    await expect(page.locator('#rt-new')).toHaveCount(0);

    const res = await page.request.post('/api/returns', {
      data: {
        sale_id: 1,
        client_reference: 'cashier-denied-' + Date.now(),
        items: [{ sale_item_id: 1, quantity: 1, condition: 'sellable' }],
        reason: 'Unauthorized return attempt',
        refund_method: 'cash',
      },
    });
    expect(res.status()).toBe(403);
  });

  test('low stock and out of stock alerts follow a sale', async ({ page }) => {
    const name = 'Low Stock Medicine ' + Date.now();
    await login(page);
    await addMedicine(page, name, 2, 1);
    await sellOne(page, name);

    let alerts = await (await page.request.get('/api/inventory/alerts')).json();
    const low = alerts.low_stock.find((row) => row.name === name);
    expect(low).toBeTruthy();
    expect(Number(low.quantity)).toBe(1);

    await page.click('a[data-view="inventory"]');
    await expect(page.locator('#view')).toContainText('Low stock');
    await expect(page.locator('#view')).toContainText(name);

    await sellOne(page, name);

    alerts = await (await page.request.get('/api/inventory/alerts')).json();
    const out = alerts.out_of_stock.find((row) => row.name === name);
    expect(out).toBeTruthy();
    expect(Number(out.quantity)).toBe(0);

    await page.click('a[data-view="inventory"]');
    await expect(page.locator('#view')).toContainText('Out of stock');
    await expect(page.locator('#view')).toContainText(name);
  });
});
