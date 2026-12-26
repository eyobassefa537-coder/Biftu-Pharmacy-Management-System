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

/* One customer is registered for this file. Each test signs in again, so the
   browser tests do not use up the registration rate limit of the shared test
   server for the other specs. */
const customer = { phone: '09' + String(Date.now()).slice(-8), password: 'Biftu#Pass2026' };

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/customer-signup.html');
  await page.fill('#full_name', 'Delivery Flow Customer');
  await page.fill('#phone', customer.phone);
  await page.fill('#password', customer.password);
  await page.fill('#confirm_password', customer.password);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/customer-dashboard.html');
  await context.close();
});

async function signInCustomer(context) {
  const page = await context.newPage();
  await page.goto('/customer-signin.html');
  await page.fill('#phone', customer.phone);
  await page.fill('#password', customer.password);
  await page.click('#login-btn');
  await page.waitForURL('**/customer-dashboard.html');
  return page;
}

async function addMedicine(staffPage, origin, name, price, qty) {
  const res = await staffPage.request.post('/api/medicines', {
    headers: { origin },
    data: {
      name,
      generic_name: 'Paracetamol',
      selling_price: price,
      opening_quantity: qty,
      expiry_date: '2030-01-01',
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).data.id;
}

async function fillDelivery(page, phone) {
  await page.fill('#co-name', 'Delivery Flow Customer');
  await page.fill('#co-phone', phone);
  await page.fill('#co-city', 'Jimma');
  await page.fill('#co-area', 'Hermata');
  await page.fill('#co-address', 'Kebele 04, near the bus station, blue gate');
}

async function saveDeliverySettings(staffPage, origin, data) {
  const res = await staffPage.request.put('/api/settings', {
    headers: { origin },
    data: { name: 'Biftu Pharmacy', ...data },
  });
  expect(res.status()).toBe(200);
}

test('owner saves delivery settings in Settings and checkout shows fee, free delivery and grand total', async ({
  browser,
}) => {
  const stamp = Date.now();
  const phone = customer.phone;
  const medName = 'Delivery Fee Medicine ' + stamp;

  /* 1. The owner sets delivery options on the Settings page. */
  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;
  await staffPage.click('a[data-view="settings"]');
  await expect(staffPage.locator('#st-delivery-on')).toBeVisible();
  await staffPage.check('#st-delivery-on');
  await staffPage.fill('#st-delivery-fee', '20');
  await staffPage.fill('#st-delivery-free', '100');
  await staffPage.fill('#st-delivery-min', '5');
  await staffPage.click('#st-form button[type="submit"]');
  await expect(staffPage.locator('#toasts')).toContainText('Settings saved');

  /* Reload the page and check the saved values come back from the database. */
  await staffPage.reload();
  await staffPage.click('a[data-view="settings"]');
  await expect(staffPage.locator('#st-delivery-on')).toBeChecked();
  await expect(staffPage.locator('#st-delivery-fee')).toHaveValue('20');
  await expect(staffPage.locator('#st-delivery-free')).toHaveValue('100');
  await expect(staffPage.locator('#st-delivery-min')).toHaveValue('5');

  await addMedicine(staffPage, origin, medName, 30, 20);

  /* 2. Customer below the free delivery amount: subtotal 30, fee 20, total 50. */
  const customerContext = await browser.newContext();
  const page = await signInCustomer(customerContext);
  const card = page.locator('.med-card', { hasText: medName });
  await card.locator('[data-add]').click();
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();

  await expect(page.locator('#totals')).toContainText('Subtotal');
  await expect(page.locator('#totals')).toContainText('30.00 ETB');
  await expect(page.locator('#totals')).toContainText('Delivery fee');
  await expect(page.locator('#totals')).toContainText('20.00 ETB');
  await expect(page.locator('#totals')).toContainText('Grand total');
  await expect(page.locator('#totals')).toContainText('50.00 ETB');
  /* Cash payment does not show the bank proof fields. */
  await expect(page.locator('#bank-proof-fields')).toBeHidden();

  /* 3. Quantity changes update the fee automatically: 4 x 30 = 120, free delivery. */
  const row = page.locator('#cart-box tr', { hasText: medName });
  await row.locator('[data-plus]').click();
  await row.locator('[data-plus]').click();
  await row.locator('[data-plus]').click();
  await expect(row).toContainText('4');
  await expect(page.locator('#totals')).toContainText('120.00 ETB');
  await expect(page.locator('#totals')).toContainText('Free');
  await expect(page.locator('#totals .stat-line', { hasText: 'Delivery fee' })).toContainText('Free');

  await fillDelivery(page, phone);
  await page.check('#pay-pickup');
  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();

  await expect(page.locator('#notice')).toContainText('Order submitted successfully');
  const orderCard = page.locator('.order-card').first();
  await expect(orderCard).toContainText('Grand total');
  await expect(orderCard).toContainText('120.00 ETB');
  await expect(orderCard).toContainText('Free');

  const list = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const mine = list.data[0];
  expect(Number(mine.subtotal)).toBe(120);
  expect(Number(mine.delivery_fee)).toBe(0);
  expect(Number(mine.total)).toBe(120);

  /* 4. Another small order below the threshold pays the delivery fee. */
  await page.goto('/customer-dashboard.html');
  await page.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();
  await fillDelivery(page, phone);
  await page.check('#pay-pickup');
  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  const list2 = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const feeOrder = list2.data.find((o) => o.id !== mine.id);
  expect(Number(feeOrder.subtotal)).toBe(30);
  expect(Number(feeOrder.delivery_fee)).toBe(20);
  expect(Number(feeOrder.total)).toBe(50);

  await customerContext.close();
  await staffContext.close();
});

test('delivery disabled shows a pickup-only checkout and charges no fee', async ({ browser }) => {
  const stamp = Date.now();
  const phone = customer.phone;
  const medName = 'Delivery Off Medicine ' + stamp;

  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;
  await saveDeliverySettings(staffPage, origin, {
    delivery_enabled: false,
    delivery_fee: 30,
    free_delivery_threshold: '',
    min_order_amount: 0,
  });
  await addMedicine(staffPage, origin, medName, 25, 10);

  const customerContext = await browser.newContext();
  const page = await signInCustomer(customerContext);
  const beforeList = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const beforeCount = beforeList.data.length;
  await page.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();

  await expect(page.locator('#pay-info')).toContainText('Delivery is disabled');
  await expect(page.locator('#pay-online')).toBeDisabled();
  await expect(page.locator('#pay-bank')).toBeDisabled();
  await expect(page.locator('#pay-pickup')).toBeChecked();
  await expect(page.locator('#totals')).toContainText('Grand total');
  await expect(page.locator('#totals')).toContainText('25.00 ETB');
  await expect(page.locator('#bank-proof-fields')).toBeHidden();

  await fillDelivery(page, phone);
  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  await expect(page.locator('#notice')).toContainText('Order submitted successfully');
  const list = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(list.data.length).toBe(beforeCount + 1);
  expect(Number(list.data[0].delivery_fee)).toBe(0);
  expect(Number(list.data[0].total)).toBe(25);

  await customerContext.close();
  await staffContext.close();
});

test('bank transfer checkout shows bank details, rejects a fake proof, then saves a real proof with the order', async ({
  browser,
}) => {
  const stamp = Date.now();
  const phone = customer.phone;
  const medName = 'Bank Checkout Medicine ' + stamp;

  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;
  await saveDeliverySettings(staffPage, origin, {
    delivery_enabled: true,
    delivery_fee: 15,
    free_delivery_threshold: '',
    min_order_amount: 0,
  });
  const saved = await staffPage.request.put('/api/settings', {
    headers: { origin },
    data: {
      name: 'Biftu Pharmacy',
      bank_name: 'Test Bank',
      bank_account_name: 'Biftu Pharmacy',
      bank_account_number: '1000000001',
      bank_branch: 'Jimma',
      bank_transfer_instructions: 'Use your order number as the reference.',
    },
  });
  expect(saved.status()).toBe(200);
  await addMedicine(staffPage, origin, medName, 25, 10);

  const customerContext = await browser.newContext();
  const page = await signInCustomer(customerContext);
  await page.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();

  /* Totals: subtotal 25, delivery 15, grand total 40. */
  await expect(page.locator('#totals')).toContainText('Grand total');
  await expect(page.locator('#totals')).toContainText('40.00 ETB');

  await fillDelivery(page, phone);
  await page.check('#pay-bank');
  await expect(page.locator('#bank-details')).toContainText('Test Bank');
  await expect(page.locator('#bank-details')).toContainText('Biftu Pharmacy');
  await expect(page.locator('#bank-details')).toContainText('1000000001');
  await expect(page.locator('#bank-details')).toContainText('Jimma');
  await expect(page.locator('#bank-details')).toContainText('Use your order number as the reference.');
  await expect(page.locator('#bank-proof-fields')).toBeVisible();

  /* A fake PNG (HTML bytes) is refused by the server; no order is made. */
  const beforeList = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const beforeCount = beforeList.data.length;
  await page.fill('#bp-reference', 'E2E-FAKE-' + stamp);
  await page.fill('#bp-amount', '40');
  await page.setInputFiles('#bp-file', {
    name: 'fake.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<html>not an image</html>'),
  });
  await page.click('#place-btn');
  await expect(page.locator('#checkout-error')).toBeVisible();
  await expect(page.locator('#checkout-error')).toContainText('not a valid JPG, PNG or PDF');
  const before = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(before.data.length).toBe(beforeCount);
  await expect(page.locator('#place-btn')).toHaveText('Submit Order');

  /* A real PNG proof with the bank reference is saved with the order. */
  const ref = 'E2E-BANK-' + stamp;
  await page.fill('#bp-reference', ref);
  await page.fill('#bp-amount', '40');
  await page.setInputFiles('#bp-file', {
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();

  await expect(page.locator('#notice')).toContainText('Order submitted successfully');
  await expect(page.locator('#notice')).toContainText('payment proof was received');
  const orderCard = page.locator('.order-card').first();
  await expect(orderCard).toContainText('Bank transfer');
  await expect(orderCard).toContainText('Proof to verify');
  await expect(orderCard).toContainText('Payment proof received');
  await expect(orderCard).toContainText('Waiting for staff verification');
  await expect(orderCard).toContainText('receipt.png');
  await expect(orderCard).toContainText(ref);
  await expect(orderCard).toContainText('40.00 ETB');

  const orderId = await orderCard.getAttribute('data-order');
  const after = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const mine = after.data.find((o) => String(o.id) === String(orderId));
  expect(mine.payment_status).toBe('pending_verification');
  expect(mine.proof_status).toBe('submitted');
  expect(mine.proof_reference).toBe(ref);
  expect(Number(mine.proof_has_file)).toBe(1);
  expect(Number(mine.delivery_fee)).toBe(15);
  expect(Number(mine.total)).toBe(40);

  /* Staff with orders.review see the proof linked to this order. */
  const proofs = await staffPage.request.get(`/api/orders/${orderId}/payment-proofs`);
  expect(proofs.status()).toBe(200);
  const proofList = (await proofs.json()).data;
  expect(proofList.length).toBe(1);
  expect(Number(proofList[0].amount)).toBe(40);
  expect(proofList[0].bank_reference).toBe(ref);

  await customerContext.close();
  await staffContext.close();
});
