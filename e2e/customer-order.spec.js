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

async function registerCustomer(context, phone, fullName = 'Order Flow Customer') {
  const page = await context.newPage();
  await page.goto('/customer-signup.html');
  await page.fill('#full_name', fullName);
  await page.fill('#phone', phone);
  await page.fill('#password', 'Biftu#Pass2026');
  await page.fill('#confirm_password', 'Biftu#Pass2026');
  await page.click('button[type="submit"]');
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
  await page.fill('#co-name', 'Order Flow Customer');
  await page.fill('#co-phone', phone);
  await page.fill('#co-city', 'Jimma');
  await page.fill('#co-area', 'Hermata');
  await page.fill('#co-address', 'Kebele 04, near the bus station, blue gate');
  await page.fill('#co-note', 'Call when you arrive');
}

test('medicine gallery -> Change Order -> cart -> Submit Order -> checkout -> My Orders', async ({ browser }) => {
  const stamp = Date.now();
  const phone = '09' + String(stamp).slice(-8);
  const medA = 'Order Flow A ' + stamp;
  const medB = 'Order Flow B ' + stamp;

  /* Staff add two real medicines for this test. */
  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;
  await addMedicine(staffPage, origin, medA, 15, 10);
  await addMedicine(staffPage, origin, medB, 8, 10);

  const customerContext = await browser.newContext();
  const page = await registerCustomer(customerContext, phone);

  /* The gallery shows the medicines and the two buttons come after all cards. */
  await expect(page.locator('#med-gallery')).toContainText(medA);
  await expect(page.locator('#med-gallery')).toContainText(medB);
  await expect(page.locator('#change-order-btn')).toBeVisible();
  await expect(page.locator('#submit-order-btn')).toBeVisible();
  const galleryBox = await page.locator('#med-gallery').boundingBox();
  const actionsBox = await page.locator('#gallery-actions').boundingBox();
  expect(actionsBox.y).toBeGreaterThan(galleryBox.y);
  /* The buttons are not inside any single medicine card. */
  expect(await page.locator('.med-card #change-order-btn, .med-card #submit-order-btn').count()).toBe(0);

  /* Add medicine A twice, then use the bottom Change Order button. */
  const cardA = page.locator('.med-card', { hasText: medA });
  await cardA.locator('[data-add]').click();
  await cardA.locator('[data-plus]').click();
  await expect(page.locator('#cart-count')).toHaveText('2');
  await expect(page.locator('#gallery-cart-summary')).toContainText('2 item(s)');
  await expect(page.locator('#gallery-cart-summary')).toContainText('30.00 ETB');
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();

  /* Cart: increase, decrease and automatic total update. */
  const rowA = page.locator('#cart-box tr', { hasText: medA });
  await expect(rowA).toContainText('2');
  await expect(page.locator('#totals')).toContainText('30.00 ETB');
  await rowA.locator('[data-plus]').click();
  await expect(rowA).toContainText('3');
  await expect(page.locator('#totals')).toContainText('45.00 ETB');
  await rowA.locator('[data-minus]').click();
  await expect(rowA).toContainText('2');
  await expect(page.locator('#totals')).toContainText('30.00 ETB');

  /* Add medicine B, then use the bottom Submit Order button to go to checkout. */
  await page.goto('/customer-dashboard.html');
  await page.locator('.med-card', { hasText: medB }).locator('[data-add]').click();
  await page.click('#submit-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();
  await expect(page.locator('#checkout')).toBeVisible();

  /* Remove medicine B and check the total drops back to medicine A only. */
  const rowB = page.locator('#cart-box tr', { hasText: medB });
  await rowB.locator('[data-remove]').click();
  await expect(page.locator('#cart-box tr', { hasText: medB })).toHaveCount(0);
  await expect(page.locator('#totals')).toContainText('Subtotal');
  await expect(page.locator('#totals')).toContainText('Delivery fee');
  await expect(page.locator('#totals')).toContainText('Grand total');
  await expect(page.locator('#totals')).toContainText('30.00 ETB');

  /* Checkout: delivery information and cash (pay at pickup). */
  await fillDelivery(page, phone);
  await page.check('#pay-pickup');
  await expect(page.locator('#place-btn')).toHaveText('Submit Order');

  /* Capture the submit body so the duplicate test can replay it. */
  let submittedBody = null;
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/customer/orders')) {
      submittedBody = req.postDataJSON();
    }
  });

  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();

  /* Order confirmation shows the order number. */
  await expect(page.locator('#notice')).toContainText('Order submitted successfully');
  await expect(page.locator('#notice')).toContainText('Order number: OD');

  const orderCard = page.locator('.order-card').first();
  await expect(orderCard).toContainText('OD');
  await expect(orderCard).toContainText(medA);
  await expect(orderCard).not.toContainText(medB);
  await expect(orderCard).toContainText('Pay at pickup');
  await expect(orderCard).toContainText('Unpaid');
  await expect(orderCard).toContainText('Order status: Pending payment');
  await expect(orderCard).toContainText('Order Flow Customer');
  await expect(orderCard).toContainText(phone);
  await expect(orderCard).toContainText('Jimma, Hermata');
  await expect(orderCard).toContainText('Kebele 04, near the bus station, blue gate');
  await expect(orderCard).toContainText('Call when you arrive');
  await expect(orderCard).toContainText('Grand total');
  await expect(orderCard).toContainText('30.00 ETB');

  const orderNo = (await orderCard.locator('strong').first().innerText()).trim();
  expect(orderNo.startsWith('OD')).toBe(true);

  /* My Orders: order number, date, medicine names and quantities, payment and status. */
  await page.reload();
  await page.click('#all-orders-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  await expect(page.locator('.order-card').first()).toContainText(orderNo);
  await expect(page.locator('.order-card').first()).toContainText('30.00 ETB');

  /* Duplicate submission: replaying the same body returns the first order. */
  expect(submittedBody).toBeTruthy();
  const replay = await page.evaluate(async (body) => {
    const res = await fetch('/api/customer/orders', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  }, submittedBody);
  expect(replay.status).toBe(200);
  expect(replay.json.duplicate).toBe(true);
  expect(replay.json.data.order_no).toBe(orderNo);

  const mine = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(mine.data.filter((o) => o.order_no === orderNo).length).toBe(1);
  expect(mine.data.length).toBe(1);

  await customerContext.close();
  await staffContext.close();
});

test('empty cart cannot submit an order', async ({ browser }) => {
  const stamp = Date.now();
  const context = await browser.newContext();
  const page = await registerCustomer(context, '09' + String(stamp).slice(-8));

  await expect(page.locator('#change-order-btn')).toBeVisible();
  await expect(page.locator('#submit-order-btn')).toBeVisible();
  await page.click('#submit-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();

  await expect(page.locator('#cart-box')).toContainText('Your cart is empty');
  await expect(page.locator('#place-btn')).toBeDisabled();
  const orders = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(orders.data.length).toBe(0);

  await context.close();
});

test('insufficient stock is refused at submit with a clear message', async ({ browser }) => {
  const stamp = Date.now();
  const phone = '09' + String(stamp).slice(-8);
  const medName = 'Low Stock Medicine ' + stamp;

  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;
  const medId = await addMedicine(staffPage, origin, medName, 20, 2);

  const customerContext = await browser.newContext();
  const page = await registerCustomer(customerContext, phone);
  const card = page.locator('.med-card', { hasText: medName });
  await card.locator('[data-add]').click();
  await card.locator('[data-plus]').click();
  await expect(page.locator('#cart-count')).toHaveText('2');

  /* Staff take the stock away before the customer submits. */
  const adjusted = await staffPage.request.post('/api/inventory/adjust', {
    headers: { origin },
    data: {
      medicine_id: medId,
      quantity_change: -1,
      reason: 'Browser test stock correction',
      client_reference: 'e2e-adjust-' + stamp,
    },
  });
  expect(adjusted.status()).toBe(200);

  await page.click('#submit-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();
  await fillDelivery(page, phone);
  await page.check('#pay-pickup');
  await page.click('#place-btn');

  await expect(page.locator('#checkout-error')).toBeVisible();
  await expect(page.locator('#checkout-error')).toContainText('Not enough stock');
  await expect(page.locator('#checkout-error')).toContainText('Available: 1');
  /* The button is usable again after the refusal. */
  await expect(page.locator('#place-btn')).toBeEnabled();
  await expect(page.locator('#place-btn')).toHaveText('Submit Order');

  const orders = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(orders.data.length).toBe(0);

  await customerContext.close();
  await staffContext.close();
});

test('bank transfer on the dashboard requires a receipt and sends it with the order', async ({ browser }) => {
  const stamp = Date.now();
  const phone = '09' + String(stamp).slice(-8);
  const medName = 'Bank Flow Medicine ' + stamp;

  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;
  const saved = await staffPage.request.put('/api/settings', {
    headers: { origin },
    data: {
      name: 'Biftu Pharmacy',
      address: 'Jimma, Ethiopia',
      bank_name: 'Test Bank',
      bank_account_name: 'Biftu Pharmacy',
      bank_account_number: '1000000001',
      bank_branch: 'Jimma',
      bank_transfer_instructions: 'Use your order number as the reference.',
    },
  });
  expect(saved.status()).toBe(200);
  await addMedicine(staffPage, origin, medName, 12.5, 10);

  const customerContext = await browser.newContext();
  const page = await registerCustomer(customerContext, phone);
  await page.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await page.click('#submit-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();

  await fillDelivery(page, phone);
  await page.check('#pay-bank');
  await expect(page.locator('#bank-details')).toContainText('Test Bank');

  /* Without a receipt, the dashboard does not send the order. */
  await page.click('#place-btn');
  await expect(page.locator('#checkout-error')).toContainText('Upload your bank receipt file');
  const before = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(before.data.length).toBe(0);

  /* With a real receipt, the order and proof go to the pharmacy together. */
  await page.fill('#bp-reference', 'BANK-FLOW-' + stamp);
  await page.fill('#bp-amount', '12.5');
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
  await expect(orderCard).toContainText('Waiting for staff verification');
  await expect(orderCard).toContainText('receipt.png');

  const orderId = await orderCard.getAttribute('data-order');
  const list = await page.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const mine = list.data.find((o) => String(o.id) === String(orderId));
  expect(mine.payment_status).toBe('pending_verification');
  expect(mine.proof_status).toBe('submitted');

  await customerContext.close();
  await staffContext.close();
});
