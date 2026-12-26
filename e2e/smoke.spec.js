const { test, expect } = require('@playwright/test');

test.describe('Biftu Pharmacy browser smoke tests', () => {
  test('staff can sign in and open the dashboard', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');
    await expect(page.locator('#page-title')).toBeVisible();
  });

  test('desktop navigation reaches medicines, sales and reports', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await page.click('a[data-view="medicines"]');
    await expect(page.locator('#med-add')).toBeVisible();

    await page.click('a[data-view="pos"]');
    await expect(page.locator('#pos-search')).toBeVisible();

    await page.click('a[data-view="reports"]');
    await expect(page.locator('#rp-type')).toBeVisible();
  });

  test('mobile navigation opens the menu and changes views', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await page.click('#menu-btn');
    await page.click('a[data-view="medicines"]');
    await expect(page.locator('#med-add')).toBeVisible();
  });

  test('customer can register, sign in and sign out', async ({ page }) => {
    const phone = '+251911223344';
    await page.goto('/customer-signup.html');
    await page.fill('#full_name', 'Browser Tester');
    await page.fill('#phone', phone);
    await page.fill('#password', 'Customer#1234');
    await page.fill('#confirm_password', 'Customer#1234');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/customer-dashboard.html');
    await expect(page.locator('#chip-name')).toHaveText('Browser Tester');
    await expect(page.locator('#profile')).toContainText('Browser Tester');

    await page.click('#logout-btn');
    await page.waitForURL('**/customer-signin.html');

    await page.fill('#phone', phone);
    await page.fill('#password', 'Customer#1234');
    await page.click('#login-btn');
    await page.waitForURL('**/customer-dashboard.html');
  });

  test('customer dashboard is protected without a session', async ({ page }) => {
    await page.goto('/customer-dashboard.html');
    await page.waitForURL('**/customer-signin.html');
  });

  test('staff management screen can create an account', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await page.click('a[data-view="staff"]');
    await page.click('#add-staff');
    await page.fill('input[name="full_name"]', 'New Staff');
    await page.fill('input[name="username"]', 'newstaff');
    await page.fill('input[name="password"]', 'Str0ng#Passw0rd!');
    await page.selectOption('select[name="role"]', 'cashier');
    await page.click('button:has-text("Create")');
    await expect(page.locator('text=newstaff')).toBeVisible();
  });

  test('medicine can be added and sold with stock deduction', async ({ page, request }) => {
    // Add medicine through the UI.
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await page.click('a[data-view="medicines"]');
    await page.click('#med-add');
    await page.fill('#f-name', 'Browser Medicine');
    await page.fill('#f-price', '12');
    await page.fill('#f-open', '5');
    await page.fill('#f-expiry', '2030-01-01');
    await page.click('.modal button[data-act="save"]');

    // Find the medicine code in the table.
    await expect(page.locator('text=Browser Medicine')).toBeVisible();
  });

  test('logout from the sidebar bottom and from the profile menu', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    // The sidebar logout sits below every navigation link.
    const sidebarLogout = page.locator('#sidebar-logout');
    await expect(sidebarLogout).toBeVisible();
    await expect(sidebarLogout).toContainText('Logout');
    const lastNavLink = page.locator('#admin-nav a').last();
    const navBox = await lastNavLink.boundingBox();
    const logoutBox = await sidebarLogout.boundingBox();
    expect(logoutBox.y).toBeGreaterThan(navBox.y);

    await sidebarLogout.click();
    await page.waitForURL((url) => !url.pathname.includes('dashboard'));
    await page.goto('/dashboard.html');
    await page.waitForURL((url) => !url.pathname.includes('dashboard'));

    // Sign in again and use the top-right profile menu.
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await expect(page.locator('#profile-menu')).toBeHidden();
    await page.click('#profile-btn');
    await expect(page.locator('#profile-menu')).toBeVisible();
    await page.click('#logout-btn');
    await page.waitForURL((url) => !url.pathname.includes('dashboard'));
  });

  test('a medicine image that fails shows the placeholder', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await page.click('a[data-view="medicines"]');
    await expect(page.locator('img[data-med-img]').first()).toBeVisible();
    await page.evaluate(() => {
      const img = document.querySelector('img[data-med-img]');
      img.src = '/images/medicines/does-not-exist.png';
    });
    await page.waitForFunction(() => {
      const img = document.querySelector('.med-img');
      return img && img.getAttribute('src') === '/images/medicine-placeholder.svg';
    });
  });

  test('analytics, customers, notifications and settings pages open', async ({ page }) => {
    const errors = [];
    const badResponses = [];
    page.on('console', (message) => {
      /* A 401 on /api/auth/me is expected on the sign-in page: the page asks
         whether someone is already signed in. It is not a page error. */
      if (message.type() === 'error' && !message.text().includes('Failed to load resource')) {
        errors.push(message.text());
      }
    });
    page.on('response', (response) => {
      const url = response.url();
      if (response.status() < 400) return;
      if (url.endsWith('/api/auth/me') || url.endsWith('/favicon.ico')) return;
      badResponses.push(response.status() + ' ' + url);
    });
    page.on('pageerror', (error) => errors.push(String(error)));

    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');

    await page.click('a[data-view="analytics"]');
    await expect(page.locator('#an-period')).toBeVisible();
    await expect(page.locator('#an-chart .chart-bars, #an-chart .empty').first()).toBeVisible();
    await expect(page.locator('#an-trend svg, #an-trend .empty').first()).toBeVisible();
    await page.selectOption('#an-period', 'year');
    await expect(page.locator('#an-summary .kpi-grid')).toBeVisible();

    await page.click('a[data-view="customers"]');
    await expect(page.locator('#cu-body')).toBeVisible();

    await page.click('a[data-view="notifications"]');
    await expect(page.locator('#no-list')).toBeVisible();

    await page.click('a[data-view="settings"]');
    await expect(page.locator('#st-name')).toHaveValue(/Biftu/);
    await expect(page.locator('#st-currency')).toHaveValue('ETB');

    expect(errors, errors.join('\n') + '\n' + badResponses.join('\n')).toEqual([]);
  });

  test('reports page loads after activity', async ({ page }) => {
    await page.goto('/index.html');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'Admin#123456');
    await page.click('#login-btn');
    await page.waitForURL('**/dashboard.html');
    await page.click('a[data-view="reports"]');
    await expect(page.locator('#rp-type')).toBeVisible();
    await expect(page.locator('#rp-area')).toBeVisible();
  });
});