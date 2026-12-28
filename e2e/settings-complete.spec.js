const { test, expect } = require('@playwright/test');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function staffLogin(page) {
  await page.goto('/index.html');
  await page.fill('#username', 'admin');
  await page.fill('#password', 'Admin#123456');
  await page.click('#login-btn');
  await page.waitForURL('**/dashboard.html');
}

test('admin saves all pharmacy settings, and customers see the pharmacy details, bank details and receipt facts', async ({
  browser,
}) => {
  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;

  await staffPage.click('a[data-view="settings"]');
  await expect(staffPage.locator('#st-name')).toBeVisible();
  await staffPage.fill('#st-name', 'Biftu Pharmacy');
  await staffPage.fill('#st-address', 'Kebele 01, Jimma, Oromia');
  await staffPage.fill('#st-phone', '+251911000111');
  await staffPage.fill('#st-email', 'info@example.test');
  await staffPage.fill('#st-tin', '1234567890');
  await staffPage.fill('#st-vat-number', 'VAT-0099');
  await staffPage.fill('#st-vat-rate', '15');
  await staffPage.check('#st-vat-on');
  await staffPage.fill('#st-days', '60');
  await staffPage.fill('#st-header', 'Keep this receipt');
  await staffPage.fill('#st-footer', 'Thank you for your visit');
  await staffPage.fill('#st-bank-name', 'Test Bank');
  await staffPage.fill('#st-bank-acct-name', 'Biftu Pharmacy PLC');
  await staffPage.fill('#st-bank-acct-no', '1002003004005');
  await staffPage.fill('#st-bank-branch', 'Jimma Branch');
  await staffPage.fill('#st-bank-instr', 'Use your order number as reference.');
  await staffPage.fill('#st-delivery-fee', '25');
  await staffPage.fill('#st-delivery-free', '300');
  await staffPage.fill('#st-delivery-min', '20');
  await staffPage.setInputFiles('#st-logo-file', { name: 'logo.png', mimeType: 'image/png', buffer: TINY_PNG });
  await expect(staffPage.locator('#st-logo-preview img')).toBeVisible();
  await staffPage.click('#st-form button[type="submit"]');
  await expect(staffPage.locator('#toasts')).toContainText('Settings saved');

  await staffPage.reload();
  await staffPage.click('a[data-view="settings"]');
  await expect(staffPage.locator('#st-address')).toHaveValue('Kebele 01, Jimma, Oromia');
  await expect(staffPage.locator('#st-phone')).toHaveValue('+251911000111');
  await expect(staffPage.locator('#st-email')).toHaveValue('info@example.test');
  await expect(staffPage.locator('#st-tin')).toHaveValue('1234567890');
  await expect(staffPage.locator('#st-vat-number')).toHaveValue('VAT-0099');
  await expect(staffPage.locator('#st-vat-rate')).toHaveValue('15');
  await expect(staffPage.locator('#st-vat-on')).toBeChecked();
  await expect(staffPage.locator('#st-bank-name')).toHaveValue('Test Bank');
  await expect(staffPage.locator('#st-bank-acct-name')).toHaveValue('Biftu Pharmacy PLC');
  await expect(staffPage.locator('#st-bank-acct-no')).toHaveValue('1002003004005');
  await expect(staffPage.locator('#st-delivery-fee')).toHaveValue('25');
  await expect(staffPage.locator('#st-delivery-free')).toHaveValue('300');
  await expect(staffPage.locator('#st-delivery-min')).toHaveValue('20');
  await expect(staffPage.locator('#st-logo-preview img')).toBeVisible();
  const savedLogo = await staffPage.locator('#st-logo').inputValue();
  expect(savedLogo.startsWith('data:image/png;base64,')).toBe(true);

  /* Receipt HTML uses the saved pharmacy facts and logo. */
  await staffPage.click('a[data-view="pos"]');
  await expect(staffPage.locator('#pos-search')).toBeVisible();
  const receiptText = await staffPage.evaluate(() => {
    const html = window.BiftuReceipt.html({
      receipt_no: 'RX-TEST-1',
      created_at: '2026-12-28T10:00:00Z',
      staff_name: 'Test Admin',
      items: [{ medicine_name: 'Paracetamol', quantity: 1, unit_price: 10, subtotal: 10 }],
      subtotal: 10,
      discount: 0,
      total: 10,
      payments: [{ method: 'cash' }],
    });
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  });
  expect(receiptText).toContain('Biftu Pharmacy');
  expect(receiptText).toContain('Kebele 01, Jimma, Oromia');
  expect(receiptText).toContain('+251911000111');
  expect(receiptText).toContain('info@example.test');
  expect(receiptText).toContain('TIN: 1234567890');
  expect(receiptText).toContain('VAT No: VAT-0099');
  expect(receiptText).toContain('Keep this receipt');
  expect(receiptText).toContain('Thank you for your visit');

  /* Add one medicine so the customer can see bank details in checkout. */
  const med = await staffPage.request.post('/api/medicines', {
    headers: { origin },
    data: {
      name: 'Settings E2E Medicine ' + Date.now(),
      generic_name: 'Paracetamol',
      selling_price: 50,
      opening_quantity: 10,
      expiry_date: '2030-01-01',
    },
  });
  expect(med.status()).toBe(201);

  const customerContext = await browser.newContext();
  const customerPage = await customerContext.newPage();
  await customerPage.goto('/customer-signin.html');
  await customerPage.fill('#phone', '+251911223355');
  await customerPage.fill('#password', 'Customer#1234');
  await customerPage.click('#login-btn');
  await customerPage.waitForURL('**/customer-dashboard.html');
  await expect(customerPage.locator('#pharmacy-name')).toHaveText('Biftu Pharmacy');
  await expect(customerPage.locator('#pharmacy-info')).toContainText('Kebele 01, Jimma, Oromia');
  await expect(customerPage.locator('#pharmacy-info')).toContainText('Phone: +251911000111');
  await expect(customerPage.locator('#pharmacy-info')).toContainText('Email: info@example.test');
  await expect(customerPage.locator('#pharmacy-logo img')).toBeVisible();

  await customerPage.locator('#med-gallery .med-card button[data-add]').first().click();
  await customerPage.click('#change-order-btn');
  await expect(customerPage.locator('#cart-popup')).toBeVisible();
  await customerPage.check('#pay-bank');
  await expect(customerPage.locator('#bank-details')).toContainText('Test Bank');
  await expect(customerPage.locator('#bank-details')).toContainText('Biftu Pharmacy PLC');
  await expect(customerPage.locator('#bank-details')).toContainText('1002003004005');
  await expect(customerPage.locator('#bank-details')).toContainText('Jimma Branch');
  await expect(customerPage.locator('#bank-details')).toContainText('Use your order number as reference.');

  await customerContext.close();

  /* Put the shared test settings back to neutral values. */
  await staffPage.request.put('/api/settings', {
    headers: { origin },
    data: {
      name: 'Biftu Pharmacy',
      address: 'Jimma, Ethiopia',
      phone: '',
      email: '',
      tin: '',
      vat_number: '',
      vat_registered: false,
      vat_rate: 0,
      expiry_alert_days: 90,
      logo_path: '',
      receipt_header: '',
      receipt_footer: 'Thank you. Keep medicines out of reach of children.',
      bank_name: '',
      bank_account_name: '',
      bank_account_number: '',
      bank_branch: '',
      bank_transfer_instructions: '',
      delivery_enabled: true,
      delivery_fee: 0,
      free_delivery_threshold: '',
      min_order_amount: 0,
    },
  });
  await staffContext.close();
});
