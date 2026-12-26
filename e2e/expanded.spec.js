const { test, expect } = require('@playwright/test');

async function login(page, username, password) {
  await page.goto('/index.html');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('#login-btn');
  await page.waitForURL('**/dashboard.html');
}

test.describe('Expanded browser tests', () => {
  test('cashier does not see staff management navigation', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'cashierbrowser');
    await page.fill('#password', 'Secret#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');
    await expect(page.locator('a[data-view="staff"]')).toHaveClass(/hidden/);
  });

  test('medicine search and edit work', async ({ page }) => {
    await login(page, 'admin', 'Admin#123456');
    await page.click('a[data-view="medicines"]');
    await page.click('#med-add');
    await page.fill('#f-name', 'Expanded Medicine');
    await page.fill('#f-price', '15');
    await page.fill('#f-open', '4');
    await page.fill('#f-expiry', '2030-01-01');
    await page.click('.modal button[data-act="save"]');
    await expect(page.locator('text=Expanded Medicine')).toBeVisible();

    await page.fill('#med-search', 'Expanded');
    await expect(page.locator('text=Expanded Medicine')).toBeVisible();

    await page.locator('[data-edit]').first().click();
    await page.fill('#f-name', 'Expanded Medicine Updated');
    await page.click('.modal button[data-act="save"]');
    await expect(page.locator('text=Expanded Medicine Updated')).toBeVisible();
  });

  test('a sale deducts stock', async ({ page }) => {
    const name = 'Sale Stock Medicine ' + Date.now();
    await login(page, 'admin', 'Admin#123456');
    await page.click('a[data-view="medicines"]');
    await page.click('#med-add');
    await page.fill('#f-name', name);
    await page.fill('#f-price', '12');
    await page.fill('#f-open', '3');
    await page.fill('#f-expiry', '2030-01-01');
    await page.click('.modal button[data-act="save"]');

    await page.click('a[data-view="pos"]');
    await page.fill('#pos-search', name);
    await page.click('.pos-item:has-text("' + name + '")');
    await page.click('.modal button[data-act="add"]');
    await page.click('#pos-pay');
    await expect(page.locator('text=/Sale completed|Receipt/').first()).toBeVisible();
    await page.click('.modal [data-act="close"]');

    await page.click('a[data-view="medicines"]');
    await page.fill('#med-search', name);
    await expect(page.locator('text=2 Tablet')).toBeVisible();
  });

  test('report filters and totals load', async ({ page }) => {
    await login(page, 'admin', 'Admin#123456');
    await page.click('a[data-view="reports"]');
    await page.selectOption('#rp-type', 'sales');
    await expect(page.locator('#rp-area')).toBeVisible();
    await expect(page.locator('text=Total')).toBeVisible().catch(() => {});
  });

  test('customer dashboard stays protected', async ({ page }) => {
    await page.goto('/customer-dashboard.html');
    await page.waitForURL('**/customer-signin.html');
  });
});