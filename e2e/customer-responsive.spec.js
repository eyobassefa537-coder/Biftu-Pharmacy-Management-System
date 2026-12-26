const { test, expect } = require('@playwright/test');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

const CUSTOMER = { phone: '+251911223355', password: 'Customer#1234', name: 'Redesign Customer' };

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 },
  { name: 'small-phone', width: 360, height: 640 },
];

async function staffLogin(page) {
  await page.goto('/index.html');
  await page.fill('#username', 'admin');
  await page.fill('#password', 'Admin#123456');
  await page.click('#login-btn');
  await page.waitForURL('**/dashboard.html');
}

async function signInCustomer(context) {
  const page = await context.newPage();
  await page.goto('/customer-signin.html');
  await page.fill('#phone', CUSTOMER.phone);
  await page.fill('#password', CUSTOMER.password);
  await page.click('#login-btn');
  await page.waitForURL('**/customer-dashboard.html');
  return page;
}

async function addMedicine(staffPage, origin, data) {
  const res = await staffPage.request.post('/api/medicines', {
    headers: { origin },
    data: {
      generic_name: 'Generic Medicine',
      opening_quantity: 10,
      expiry_date: '2030-01-01',
      ...data,
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).data.id;
}

async function noPageOverflow(page) {
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      viewport: window.innerWidth,
      doc: doc.scrollWidth,
      body: body.scrollWidth,
    };
  });
  expect(result.doc, 'page scrollWidth must fit the viewport').toBeLessThanOrEqual(result.viewport + 1);
  expect(result.body, 'body scrollWidth must fit the viewport').toBeLessThanOrEqual(result.viewport + 1);
}

async function insideViewport(page, locator, label) {
  const box = await locator.boundingBox();
  expect(box, label + ' must be on screen').toBeTruthy();
  const width = page.viewportSize().width;
  expect(box.x, label + ' left edge').toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, label + ' right edge').toBeLessThanOrEqual(width + 1);
}

async function fillsParent(locator, label) {
  const sizes = await locator.evaluate((el) => {
    const parent = el.closest('.cust-sheet') || el.parentElement;
    return {
      child: el.scrollWidth,
      parent: parent ? parent.clientWidth : window.innerWidth,
      childBox: el.getBoundingClientRect().width,
      parentBox: parent ? parent.getBoundingClientRect().width : window.innerWidth,
    };
  });
  expect(sizes.childBox, label + ' width').toBeLessThanOrEqual(sizes.parentBox + 1);
  expect(sizes.child, label + ' scrollWidth').toBeLessThanOrEqual(sizes.parent + 2);
}

test('customer dashboard fits desktop, tablet and mobile screens and every popup stays usable', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const stamp = Date.now();
  const medA = 'Amoxicillin 500 mg Capsules for Adults ' + stamp;
  const medB = 'Paracetamol Extra Strength 500 mg Tablets ' + stamp;
  const medC = 'Cetirizine 10 mg Allergy Relief Tablets ' + stamp;

  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;

  await addMedicine(staffPage, origin, {
    name: medA,
    generic_name: 'Amoxicillin',
    strength: '500 mg',
    dosage_form: 'Capsule',
    image_url: '/images/medicines/amoxicillin-500-mg-capsule.jpg',
    selling_price: 20,
  });
  await addMedicine(staffPage, origin, {
    name: medB,
    generic_name: 'Paracetamol',
    strength: '500 mg',
    dosage_form: 'Tablet',
    image_url: '/images/medicines/amlodipine-5-mg-tablet.jpg',
    selling_price: 15,
  });
  await addMedicine(staffPage, origin, {
    name: medC,
    generic_name: 'Cetirizine',
    strength: '10 mg',
    dosage_form: 'Tablet',
    image_url: '/images/medicines/cetirizine-10-mg-tablet.jpg',
    selling_price: 12.5,
  });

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
      delivery_enabled: true,
      delivery_fee: 10,
      free_delivery_threshold: '',
      min_order_amount: 0,
    },
  });
  expect(saved.status()).toBe(200);

  let placedOrder = false;

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.width <= 480,
      hasTouch: vp.width <= 900,
    });
    const page = await signInCustomer(context);

    /* 1. Main dashboard loads without horizontal overflow. */
    await expect(page.locator('#med-gallery')).toContainText(medA);
    await noPageOverflow(page);
    await expect(page.locator('#cart-fab')).toBeVisible();
    await insideViewport(page, page.locator('#profile-btn'), 'profile button');
    await insideViewport(page, page.locator('#logout-btn'), 'sign out button');
    await insideViewport(page, page.locator('#notif-btn'), 'notifications button');
    await insideViewport(page, page.locator('#cart-fab'), 'cart button');

    /* Medicine cards fit and show their photo and button. */
    const cards = page.locator('.med-card');
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(cardCount, 3); i += 1) {
      const card = cards.nth(i);
      await expect(card.locator('img')).toBeVisible();
      await insideViewport(page, card, 'medicine card ' + i);
      const button = card.locator('[data-add]');
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box.height, 'add to cart button height on ' + vp.name).toBeGreaterThanOrEqual(36);
    }

    /* Bottom actions fit. */
    await insideViewport(page, page.locator('#gallery-actions'), 'gallery actions');
    await insideViewport(page, page.locator('#all-orders-btn'), 'all orders button');
    await page.evaluate(() => window.scrollTo(0, 0));

    /* 2. Notifications popup. */
    await page.click('#notif-btn');
    await expect(page.locator('#notif-popup')).toBeVisible();
    await insideViewport(page, page.locator('#notif-popup .cust-sheet'), 'notifications sheet');
    await noPageOverflow(page);
    await page.locator('#notif-popup [data-close-popup]').last().click();
    await expect(page.locator('#notif-popup')).toBeHidden();

    /* 3. Profile popup. */
    await page.click('#profile-btn');
    await expect(page.locator('#profile-popup')).toBeVisible();
    await insideViewport(page, page.locator('#profile-popup .cust-sheet'), 'profile sheet');
    await expect(page.locator('#profile')).toContainText(CUSTOMER.name);
    await page.locator('#profile-popup [data-close-popup]').last().click();
    await expect(page.locator('#profile-popup')).toBeHidden();

    /* 4. Add medicines and open the cart popup. */
    await page.locator('.med-card', { hasText: medA }).locator('[data-add]').click();
    await page.locator('.med-card', { hasText: medB }).locator('[data-add]').click();
    await expect(page.locator('#cart-count')).toHaveText('2');
    await page.click('#change-order-btn');
    await expect(page.locator('#cart-popup')).toBeVisible();
    await insideViewport(page, page.locator('#cart-popup .cust-sheet'), 'cart sheet');
    await noPageOverflow(page);

    const rowA = page.locator('#cart-box tr', { hasText: medA });
    await expect(rowA).toBeVisible();
    await expect(rowA.locator('.qty-value')).toHaveText('1');
    const plusBox = await rowA.locator('[data-plus]').boundingBox();
    expect(plusBox.height, 'plus button height on ' + vp.name).toBeGreaterThanOrEqual(28);
    await rowA.locator('[data-plus]').click();
    await expect(rowA.locator('.qty-value')).toHaveText('2');
    await expect(page.locator('#totals')).toContainText('55.00 ETB');
    await expect(page.locator('#totals')).toContainText('65.00 ETB');
    await fillsParent(page.locator('#cart-box'), 'cart box');
    await fillsParent(page.locator('#totals'), 'totals');
    await insideViewport(page, page.locator('#proceed-checkout-btn'), 'proceed to checkout button');
    const proceedBox = await page.locator('#proceed-checkout-btn').boundingBox();
    expect(proceedBox.height, 'proceed button height on ' + vp.name).toBeGreaterThanOrEqual(36);

    /* 5. Checkout, fulfillment, bank details and receipt preview. */
    await page.click('#proceed-checkout-btn');
    await expect(page.locator('#checkout')).toBeVisible();
    await expect(page.locator('#co-name')).toHaveValue(CUSTOMER.name);
    await page.check('#fulfill-pickup');
    await expect(page.locator('#pickup-info')).toBeVisible();
    await expect(page.locator('#totals .stat-line', { hasText: 'Delivery fee' })).toContainText('Free');
    await page.check('#fulfill-delivery');
    await expect(page.locator('#totals')).toContainText('65.00 ETB');

    await expect(page.locator('#co-phone')).toHaveValue(CUSTOMER.phone);
    await page.fill('#co-city', 'Jimma');
    await page.fill('#co-area', 'Hermata');
    await page.fill('#co-address', 'Kebele 02, near the main road');
    await page.check('#pay-bank');
    await expect(page.locator('#bank-details')).toContainText('Test Bank');
    await expect(page.locator('#bank-details')).toContainText('Exact amount to transfer: 65.00 ETB');

    await page.fill('#bp-reference', 'RESP-' + vp.name.toUpperCase() + '-' + stamp);
    await page.setInputFiles('#bp-file', {
      name: 'receipt.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await expect(page.locator('#bp-preview img')).toBeVisible();
    const previewBox = await page.locator('#bp-preview img').boundingBox();
    expect(previewBox.width, 'receipt preview width on ' + vp.name).toBeLessThanOrEqual(vp.width - 40);
    await fillsParent(page.locator('#checkout'), 'checkout section');
    await fillsParent(page.locator('#checkout-summary'), 'order summary');
    await insideViewport(page, page.locator('#place-btn'), 'submit order button');
    const placeBox = await page.locator('#place-btn').boundingBox();
    expect(placeBox.height, 'submit button height on ' + vp.name).toBeGreaterThanOrEqual(40);
    await page.locator('#place-btn').scrollIntoViewIfNeeded();

    if (vp.width <= 390 || !placedOrder) {
      /* Place a real order on mobile to check the orders popup and tracking. */
      await page.click('#place-btn');
      await expect(page.locator('#orders-popup')).toBeVisible();
      await expect(page.locator('#notice')).toContainText('Order submitted successfully');
      placedOrder = true;
      await insideViewport(page, page.locator('#orders-popup .cust-sheet'), 'orders sheet');
      await noPageOverflow(page);

      const orderCard = page.locator('.order-card').first();
      await expect(orderCard).toBeVisible();
      await fillsParent(orderCard, 'order card');
      await fillsParent(orderCard.locator('.tracker'), 'order tracker');
      await insideViewport(page, orderCard.locator('[data-track]').first(), 'track order button');
      /* The order item rows are stacked, not clipped. */
      const tableSizes = await orderCard.locator('.table-wrap').first().evaluate((el) => ({
        scroll: el.scrollWidth,
        client: el.clientWidth,
        table: el.querySelector('table').getBoundingClientRect().width,
      }));
      expect(tableSizes.table, 'order items table width').toBeLessThanOrEqual(tableSizes.client + 1);
      expect(tableSizes.scroll, 'order items widget scrollWidth').toBeLessThanOrEqual(tableSizes.client + 2);

      await orderCard.locator('[data-track]').first().click();
      const modal = page.locator('#modal-root .modal');
      await expect(modal).toBeVisible();
      await expect(modal.locator('.tracker')).toBeVisible();
      await noPageOverflow(page);
      await outsideNoOverflow(modal);
      await fillsParent(modal.locator('#ord-proofs, .proof-item').first(), 'receipt row in tracking modal');
      await modal.locator('[data-act="close"]').click();
      await expect(modal).toHaveCount(0);
    } else {
      await page.locator('#cart-popup [data-close-popup]').first().click();
      await expect(page.locator('#cart-popup')).toBeHidden();
    }

    await context.close();
  }

  await staffContext.close();
});

async function outsideNoOverflow(container) {
  const result = await container.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewport: window.innerWidth,
      modal: el.querySelector('.modal') ? el.querySelector('.modal').scrollWidth : el.scrollWidth,
      modalClient: el.querySelector('.modal') ? el.querySelector('.modal').clientWidth : el.clientWidth,
    };
  });
  expect(result.left, 'modal left edge').toBeGreaterThanOrEqual(-2);
  expect(result.right, 'modal right edge').toBeLessThanOrEqual(result.viewport + 2);
  expect(result.modal, 'modal scrollWidth').toBeLessThanOrEqual(result.modalClient + 2);
}
