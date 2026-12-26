const { test, expect } = require('@playwright/test');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

const CUSTOMER = { phone: '+251911223355', password: 'Customer#1234', name: 'Redesign Customer' };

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

async function staffAction(staffPage, act) {
  await staffPage.locator(`.modal [data-act="${act}"]`).first().click();
  await staffPage.locator('.modal [data-act="yes"]').click();
  await expect(staffPage.locator('.modal')).toBeVisible();
}

test('redesigned dashboard: gallery, cart popup, bank receipt preview, cashier verification, tracking and All Orders', async ({
  browser,
}) => {
  const stamp = Date.now();
  const medAName = 'Redesign Amoxicillin ' + stamp;
  const medBName = 'Redesign Paracetamol ' + stamp;
  const categoryName = 'Redesign Category ' + stamp;

  /* 1. Staff prepare the shop: category, medicines with real photos, bank account and delivery fee. */
  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const origin = new URL(staffPage.url()).origin;

  const catRes = await staffPage.request.post('/api/medicines/meta/categories', {
    headers: { origin },
    data: { name: categoryName },
  });
  expect(catRes.status()).toBe(201);
  const categoryId = (await catRes.json()).data.id;

  await addMedicine(staffPage, origin, {
    name: medAName,
    generic_name: 'Amoxicillin',
    strength: '500 mg',
    dosage_form: 'Capsule',
    category_id: categoryId,
    image_url: '/images/medicines/amoxicillin-500-mg-capsule.jpg',
    selling_price: 20,
  });
  await addMedicine(staffPage, origin, {
    name: medBName,
    generic_name: 'Paracetamol',
    strength: '500 mg',
    dosage_form: 'Tablet',
    image_url: '/images/medicines/amlodipine-5-mg-tablet.jpg',
    selling_price: 10,
    opening_quantity: 5,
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

  /* 2. Customer signs in and sees the gallery-first dashboard. */
  const customerContext = await browser.newContext();
  const page = await signInCustomer(customerContext);

  await expect(page.locator('#chip-name')).toHaveText(CUSTOMER.name);
  /* The profile card is not on the main dashboard; it lives in its own popup. */
  await expect(page.locator('#profile-popup')).toBeHidden();
  await page.click('#profile-btn');
  await expect(page.locator('#profile-popup')).toBeVisible();
  await expect(page.locator('#profile')).toContainText(CUSTOMER.name);
  await expect(page.locator('#profile')).toContainText(CUSTOMER.phone);
  await page.locator('#profile-popup [data-close-popup]').last().click();
  await expect(page.locator('#profile-popup')).toBeHidden();

  /* Product cards show the real photo, name, generic name, strength, form, price and stock. */
  await expect(page.locator('#med-gallery')).toContainText(medAName);
  await expect(page.locator('#med-gallery')).toContainText(medBName);
  const cardA = page.locator('.med-card', { hasText: medAName });
  await expect(cardA.locator('img')).toBeVisible();
  await expect(cardA.locator('img')).toHaveAttribute('src', /\/images\/medicines\/amoxicillin-500-mg-capsule\.jpg/);
  await expect(cardA).toContainText('Generic: Amoxicillin');
  await expect(cardA).toContainText('500 mg');
  await expect(cardA).toContainText('Capsule');
  await expect(cardA).toContainText('20.00 ETB');
  await expect(cardA).toContainText('In stock: 10');
  await expect(cardA.locator('[data-add]')).toBeVisible();

  /* Category filter shows only the matching medicine. */
  await expect(page.locator('#category-filter .cat-chip.active')).toHaveText('All');
  await page.locator('#category-filter [data-cat]', { hasText: categoryName }).click();
  await expect(page.locator('#med-gallery')).toContainText(medAName);
  await expect(page.locator('#med-gallery')).not.toContainText(medBName);
  await page.locator('#category-filter [data-cat=""]').click();
  await expect(page.locator('#med-gallery')).toContainText(medBName);

  /* Search narrows the gallery. */
  await page.fill('#med-search', medBName);
  await expect(page.locator('#med-gallery')).toContainText(medBName);
  await expect(page.locator('#med-gallery')).not.toContainText(medAName);
  await page.fill('#med-search', '');
  await expect(page.locator('#med-gallery')).toContainText(medAName);

  /* 3. Add medicines, open the cart popup, update quantity and check totals. */
  await cardA.locator('[data-add]').click();
  await page.locator('.med-card', { hasText: medBName }).locator('[data-add]').click();
  await expect(page.locator('#cart-count')).toHaveText('2');

  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();
  await expect(page.locator('#cart-box .cart-thumb img').first()).toBeVisible();
  const rowA = page.locator('#cart-box tr', { hasText: medAName });
  await expect(rowA).toContainText('20.00 ETB');
  await expect(page.locator('#totals')).toContainText('30.00 ETB');
  await expect(page.locator('#totals')).toContainText('10.00 ETB');
  await expect(page.locator('#totals')).toContainText('40.00 ETB');

  /* Continue Shopping closes the popup and keeps the cart. */
  await page.locator('#cart-step button', { hasText: 'Continue Shopping' }).click();
  await expect(page.locator('#cart-popup')).toBeHidden();
  await expect(page.locator('#cart-count')).toHaveText('2');

  /* Reopen and change quantity: 2 x 20 + 1 x 10 = 50, delivery 10, total 60. */
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();
  await expect(rowA.locator('.qty-value')).toHaveText('1');
  await rowA.locator('[data-plus]').click();
  await expect(rowA.locator('.qty-value')).toHaveText('2');
  await expect(page.locator('#totals')).toContainText('50.00 ETB');
  await expect(page.locator('#totals')).toContainText('60.00 ETB');

  /* Proceed to Checkout shows the checkout step. */
  await page.click('#proceed-checkout-btn');
  await expect(page.locator('#checkout')).toBeVisible();

  /* Pickup pays no delivery fee; switching back to delivery adds the saved fee. */
  await page.check('#fulfill-pickup');
  await expect(page.locator('#pickup-info')).toContainText('Pickup at Biftu Pharmacy');
  await expect(page.locator('#totals .stat-line', { hasText: 'Delivery fee' })).toContainText('Free');
  await expect(page.locator('#totals')).toContainText('50.00 ETB');
  await page.check('#fulfill-delivery');
  await expect(page.locator('#totals')).toContainText('60.00 ETB');

  /* 4. Checkout form is prefilled from the customer profile. */
  await expect(page.locator('#co-name')).toHaveValue(CUSTOMER.name);
  await expect(page.locator('#co-phone')).toHaveValue(CUSTOMER.phone);
  await page.fill('#co-city', 'Jimma');
  await page.fill('#co-area', 'Hermata');
  await page.fill('#co-address', 'Kebele 01, near the main market');
  await page.fill('#co-note', 'Call on arrival');

  /* 5. Bank transfer shows the configured bank details and exact amount. */
  await page.check('#pay-bank');
  await expect(page.locator('#bank-details')).toContainText('Test Bank');
  await expect(page.locator('#bank-details')).toContainText('Biftu Pharmacy');
  await expect(page.locator('#bank-details')).toContainText('1000000001');
  await expect(page.locator('#bank-details')).toContainText('Jimma');
  await expect(page.locator('#bank-details')).toContainText('Use your order number as the reference.');
  await expect(page.locator('#bank-details')).toContainText('Exact amount to transfer: 60.00 ETB');
  await expect(page.locator('#bank-proof-fields')).toBeVisible();
  await expect(page.locator('#bp-amount')).toHaveValue('60.00');

  /* The order summary is shown before submission. */
  await expect(page.locator('#checkout-summary')).toContainText('Order summary');
  await expect(page.locator('#checkout-summary')).toContainText('Delivery');
  await expect(page.locator('#checkout-summary')).toContainText('60.00 ETB');

  /* 6. Receipt upload: preview, then replace it before submission. */
  await page.fill('#bp-reference', 'REDESIGN-REF-' + stamp);
  await page.setInputFiles('#bp-file', {
    name: 'receipt-first.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await expect(page.locator('#bp-preview')).toBeVisible();
  await expect(page.locator('#bp-preview img')).toBeVisible();
  await expect(page.locator('#bp-preview img')).toHaveAttribute('src', /^data:image\/png/);
  await expect(page.locator('#bp-file-name')).toContainText('receipt-first.png');
  await expect(page.locator('#bp-replace-btn')).toBeVisible();

  await page.click('#bp-replace-btn');
  await expect(page.locator('#bp-preview')).toBeHidden();
  await expect(page.locator('#bp-replace-btn')).toBeHidden();

  await page.setInputFiles('#bp-file', {
    name: 'receipt-final.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await expect(page.locator('#bp-preview img')).toBeVisible();
  await expect(page.locator('#bp-file-name')).toContainText('receipt-final.png');

  /* 7. Submit the order with the receipt. */
  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  await expect(page.locator('#notice')).toContainText('Order submitted successfully');
  await expect(page.locator('#notice')).toContainText('Order number: OD');
  await expect(page.locator('#notice')).toContainText('payment proof was received');

  const orderCard = page.locator('.order-card').first();
  await expect(orderCard).toContainText('Bank transfer');
  await expect(orderCard).toContainText('Payment verification');
  await expect(orderCard).toContainText('Proof to verify');
  await expect(orderCard).toContainText('Waiting for staff verification');
  await expect(orderCard).toContainText('receipt-final.png');
  await expect(orderCard.locator('.tracker')).toBeVisible();
  const orderNo = (await orderCard.locator('strong').first().innerText()).trim();
  const orderId = await orderCard.getAttribute('data-order');

  /* 8. Staff receive the notification and verify the receipt. */
  await staffPage.click('a[data-view="notifications"]');
  await expect(staffPage.locator('#no-tabs')).toContainText('Orders');
  await expect(staffPage.locator('#no-list')).toContainText('Verify bank transfer');
  await expect(staffPage.locator('#no-list')).toContainText(orderNo);
  await staffPage.click('#no-tabs [data-group="orders"]');
  await expect(staffPage.locator('#no-list')).toContainText(orderNo);

  await staffPage.click('a[data-view="orders"]');
  await expect(staffPage.locator('#ord-body')).toContainText(orderNo);
  await expect(staffPage.locator('#ord-summary')).toContainText('proof to verify');
  const staffRow = staffPage.locator('#ord-body tr', { hasText: orderNo });
  await expect(staffRow).toContainText('Proof to verify');

  await staffRow.locator('[data-open]').click();
  await expect(staffPage.locator('.modal')).toContainText(orderNo);
  await expect(staffPage.locator('.modal')).toContainText(CUSTOMER.name);
  await expect(staffPage.locator('.modal')).toContainText(CUSTOMER.phone);
  await expect(staffPage.locator('.modal')).toContainText(medAName);
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('REDESIGN-REF-' + stamp);
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('receipt-final.png');
  await expect(staffPage.locator('.modal #ord-proofs img')).toBeVisible();

  /* Staff reject the payment with a reason. */
  staffPage.once('dialog', (dialog) => dialog.accept('Receipt is not clear'));
  await staffPage.locator('.modal [data-reject-proof]').first().click();
  await expect(staffPage.locator('#toasts')).toContainText('Payment proof rejected');
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('Rejected');
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('Receipt is not clear');
  await staffPage.locator('.modal [data-act="close"]').click();

  /* 9. Customer sees the rejection reason and submits a corrected proof. */
  await page.click('#orders-refresh');
  const rejectedCard = page.locator('.order-card[data-order="' + orderId + '"]');
  await expect(rejectedCard).toContainText('Payment rejected');
  await expect(rejectedCard).toContainText('Receipt is not clear');
  await page.fill('#proof-ref-' + orderId, 'REDESIGN-REF2-' + stamp);
  await page.setInputFiles('#proof-file-' + orderId, {
    name: 'receipt-corrected.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await page.click('[data-proof="' + orderId + '"]');
  await expect(page.locator('#notice')).toContainText('Payment proof submitted');
  await expect(rejectedCard).toContainText('Payment verification');
  await expect(rejectedCard).toContainText('Waiting for staff verification');

  /* 10. Staff open the order again, approve the payment, then move the order to delivered. */
  await staffPage.locator('#ord-body tr', { hasText: orderNo }).locator('[data-open]').click();
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('REDESIGN-REF2-' + stamp);
  await staffPage.locator('.modal [data-verify]').first().click();
  await staffPage.locator('.modal [data-act="yes"]').click();
  await expect(staffPage.locator('.modal')).toContainText('Paid');
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('Verified');

  const statusValue = staffPage.locator('.modal .mini-stat').first();
  await staffAction(staffPage, 'approve');
  await expect(statusValue).toContainText('Approved');
  await staffAction(staffPage, 'prepare');
  await expect(statusValue).toContainText('Preparing');
  await staffAction(staffPage, 'ready');
  await expect(statusValue).toContainText('Ready');
  await staffAction(staffPage, 'dispatch');
  await expect(statusValue).toContainText('Out for delivery');

  /* Courier details are saved on the order. */
  await staffPage.fill('#ord-courier', 'Abebe Courier');
  await staffPage.fill('#ord-courier-phone', '0911999888');
  await staffPage.click('#ord-save-delivery');
  await expect(staffPage.locator('#toasts')).toContainText('Delivery details saved.');

  await staffAction(staffPage, 'deliver');
  await expect(statusValue).toContainText('Delivered');
  await staffPage.locator('.modal [data-act="close"]').click();

  /* 11. Customer sees the updated status, courier and the tracking view in All Orders. */
  await page.click('#orders-refresh');
  const doneCard = page.locator('.order-card[data-order="' + orderId + '"]');
  await expect(doneCard).toContainText('Delivered');
  await expect(doneCard).toContainText('Paid');
  await expect(doneCard).toContainText('Abebe Courier');
  await expect(doneCard).toContainText('0911999888');

  await doneCard.locator('[data-track="' + orderId + '"]').click();
  const trackModal = page.locator('#modal-root .modal');
  await expect(trackModal).toBeVisible();
  await expect(trackModal).toContainText(orderNo);
  await expect(trackModal).toContainText('Payment information');
  await expect(trackModal).toContainText('Delivery information');
  await expect(trackModal).toContainText('Abebe Courier');
  await expect(trackModal).toContainText('0911999888');
  await expect(trackModal).toContainText('Status history');
  await expect(trackModal.locator('.tracker li.current')).toContainText('Delivered');
  await trackModal.locator('[data-act="close"]').click();

  /* All Orders sits at the bottom of the gallery and opens the order history. */
  const galleryBox = await page.locator('#med-gallery').boundingBox();
  const actionsBox = await page.locator('#gallery-actions').boundingBox();
  expect(actionsBox.y).toBeGreaterThan(galleryBox.y);
  await page.locator('#orders-popup [data-close-popup]').first().click();
  await expect(page.locator('#orders-popup')).toBeHidden();
  await page.click('#all-orders-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  await expect(page.locator('.order-card').first()).toContainText(orderNo);

  await customerContext.close();
  await staffContext.close();
});
