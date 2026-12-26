const { test, expect } = require('@playwright/test');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

const CUSTOMER = { phone: '+251911223355', password: 'Customer#1234', name: 'Redesign Customer' };

async function staffLogin(page, username, password) {
  await page.goto('/index.html');
  await page.fill('#username', username);
  await page.fill('#password', password);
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

test('cashier previews the receipt, rejects it with a reason, approves the corrected proof, and the customer is notified', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const stamp = Date.now();
  const medName = 'Cashier Review Medicine ' + stamp;
  const ref1 = 'CASHIER-E2E-1-' + stamp;
  const ref2 = 'CASHIER-E2E-2-' + stamp;

  /* Owner prepares the shop (the cashier cannot manage medicines or settings). */
  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  await staffLogin(ownerPage, 'admin', 'Admin#123456');
  const origin = new URL(ownerPage.url()).origin;

  const medRes = await ownerPage.request.post('/api/medicines', {
    headers: { origin },
    data: {
      name: medName,
      generic_name: 'Azithromycin',
      strength: '500 mg',
      dosage_form: 'Tablet',
      selling_price: 30,
      opening_quantity: 10,
      expiry_date: '2030-01-01',
    },
  });
  expect(medRes.status()).toBe(201);

  const saved = await ownerPage.request.put('/api/settings', {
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

  /* Customer places a bank transfer order with a receipt. */
  const customerContext = await browser.newContext();
  const page = await signInCustomer(customerContext);
  await page.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await page.click('#change-order-btn');
  await expect(page.locator('#cart-popup')).toBeVisible();
  await expect(page.locator('#co-name')).toHaveValue(CUSTOMER.name);
  await page.fill('#co-city', 'Jimma');
  await page.fill('#co-area', 'Hermata');
  await page.fill('#co-address', 'Kebele 02, near the main road');
  await page.check('#pay-bank');
  await expect(page.locator('#bank-details')).toContainText('Test Bank');
  await page.fill('#bp-reference', ref1);
  await page.setInputFiles('#bp-file', { name: 'receipt.png', mimeType: 'image/png', buffer: TINY_PNG });
  await page.click('#place-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  const orderCard = page.locator('.order-card').first();
  await expect(orderCard).toContainText('Proof to verify');
  const orderNo = (await orderCard.locator('strong').first().innerText()).trim();
  const orderId = await orderCard.getAttribute('data-order');

  /* Close All Orders; the customer has unread notifications in the top bar. */
  await page.locator('#orders-popup [data-close-popup]').first().click();
  await expect(page.locator('#orders-popup')).toBeHidden();
  await expect(page.locator('#notif-count')).toBeVisible();
  await page.click('#notif-btn');
  await expect(page.locator('#notif-popup')).toBeVisible();
  await expect(page.locator('#notif-list')).toContainText('Order received');
  await expect(page.locator('#notif-list')).toContainText('Payment receipt received');
  await page.locator('#notif-popup [data-close-popup]').last().click();
  await expect(page.locator('#notif-popup')).toBeHidden();

  /* Cashier signs in: the Customer orders menu is available. */
  const cashierContext = await browser.newContext();
  const cashierPage = await cashierContext.newPage();
  await staffLogin(cashierPage, 'cashierbrowser', 'Secret#123456');
  await expect(cashierPage.locator('a[data-view="orders"]')).toBeVisible();
  await expect(cashierPage.locator('a[data-view="orders"]')).not.toHaveClass(/hidden/);

  /* Cashier sees the verification notification. */
  await cashierPage.click('a[data-view="notifications"]');
  await expect(cashierPage.locator('#no-tabs')).toContainText('Orders');
  await cashierPage.click('#no-tabs [data-group="orders"]');
  await expect(cashierPage.locator('#no-list')).toContainText('Verify bank transfer');
  await expect(cashierPage.locator('#no-list')).toContainText(orderNo);

  /* Cashier opens the order and previews the uploaded receipt. */
  await cashierPage.click('a[data-view="orders"]');
  await expect(cashierPage.locator('#ord-body')).toContainText(orderNo);
  await expect(cashierPage.locator('#ord-summary')).toContainText('proof to verify');
  await cashierPage.locator('#ord-body tr', { hasText: orderNo }).locator('[data-open]').click();
  const modal = cashierPage.locator('.modal');
  await expect(modal).toContainText(orderNo);
  await expect(modal).toContainText(CUSTOMER.name);
  await expect(modal).toContainText(CUSTOMER.phone);
  await expect(modal).toContainText(medName);
  await expect(modal).toContainText('30.00 ETB');
  await expect(modal).toContainText('Bank transfer');
  await expect(modal.locator('#ord-proofs')).toContainText(ref1);
  await expect(modal.locator('#ord-proofs')).toContainText('30.00 ETB');
  await expect(modal.locator('#ord-proofs img')).toBeVisible();
  await expect(modal.locator('#ord-proofs')).toContainText('Approve payment');
  await expect(modal.locator('#ord-proofs')).toContainText('Reject payment');

  /* The cashier can open the receipt file through the authorised route. */
  const proofList = await cashierPage.request.get(`/api/orders/${orderId}/payment-proofs`);
  expect(proofList.status()).toBe(200);
  const proofId = (await proofList.json()).data[0].id;
  const fileRes = await cashierPage.request.get(`/api/orders/${orderId}/payment-proofs/${proofId}/file`);
  expect(fileRes.status()).toBe(200);
  expect(fileRes.headers()['content-type']).toContain('image/png');

  /* Cashier rejects the receipt with a reason. */
  cashierPage.once('dialog', (dialog) => dialog.accept('Receipt amount is not visible'));
  await modal.locator('[data-reject-proof]').first().click();
  await expect(cashierPage.locator('#toasts')).toContainText('Payment proof rejected');
  await expect(cashierPage.locator('.modal #ord-proofs')).toContainText('Rejected');
  await expect(cashierPage.locator('.modal #ord-proofs')).toContainText('Receipt amount is not visible');
  await cashierPage.locator('.modal [data-act="close"]').click();

  /* Customer opens All Orders and sees the rejected status and the reason. */
  await page.click('#all-orders-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  await page.click('#orders-refresh');
  const rejectedCard = page.locator('.order-card[data-order="' + orderId + '"]');
  await expect(rejectedCard).toContainText('Payment rejected');
  await expect(rejectedCard).toContainText('Receipt amount is not visible');
  await page.locator('#orders-popup [data-close-popup]').first().click();
  await expect(page.locator('#orders-popup')).toBeHidden();

  /* The rejection notification carries the reason. */
  await page.click('#notif-btn');
  await expect(page.locator('#notif-list')).toContainText('Payment rejected');
  await expect(page.locator('#notif-list')).toContainText('Receipt amount is not visible');
  await page.locator('#notif-popup [data-close-popup]').last().click();

  /* Customer opens All Orders again and uploads a corrected receipt. */
  await page.click('#all-orders-btn');
  await expect(page.locator('#orders-popup')).toBeVisible();
  /* Wait for the fresh order list to render before typing in the proof form. */
  await expect(rejectedCard).toBeVisible();
  await expect(rejectedCard).toContainText('Payment rejected');
  await page.fill('#proof-ref-' + orderId, ref2);
  await page.setInputFiles('#proof-file-' + orderId, {
    name: 'receipt-corrected.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await expect(page.locator('#proof-ref-' + orderId)).toHaveValue(ref2);
  await page.click('[data-proof="' + orderId + '"]');
  await expect(page.locator('#notice')).toContainText('Payment proof submitted');
  await expect(rejectedCard).toContainText('Payment verification');

  /* Cashier opens the order again and approves the corrected payment. */
  await cashierPage.locator('#ord-body tr', { hasText: orderNo }).locator('[data-open]').click();
  await expect(cashierPage.locator('.modal #ord-proofs')).toContainText(ref2);
  await expect(cashierPage.locator('.modal #ord-proofs')).toContainText('receipt-corrected.png');
  await cashierPage.locator('.modal [data-verify]').first().click();
  await cashierPage.locator('.modal [data-act="yes"]').click();
  await expect(cashierPage.locator('.modal')).toContainText('Paid');
  await expect(cashierPage.locator('.modal #ord-proofs')).toContainText('Verified');
  /* No second approval button is shown after the payment is approved. */
  await expect(cashierPage.locator('.modal [data-verify]')).toHaveCount(0);
  await cashierPage.locator('.modal [data-act="close"]').click();

  /* The server refuses a duplicate verification of the approved proof. */
  const latestProofs = await cashierPage.request.get(`/api/orders/${orderId}/payment-proofs`);
  const latestProof = (await latestProofs.json()).data[0];
  const cashierOrigin = new URL(cashierPage.url()).origin;
  const duplicate = await cashierPage.request.post(
    `/api/orders/${orderId}/payment-proofs/${latestProof.id}/verify`,
    { headers: { origin: cashierOrigin }, data: {} }
  );
  expect(duplicate.status()).toBe(409);
  const staleProof = await cashierPage.request.post(
    `/api/orders/${orderId}/payment-proofs/${proofId}/verify`,
    { headers: { origin: cashierOrigin }, data: {} }
  );
  expect(staleProof.status()).toBe(409);

  /* Customer sees the approved payment and the notification. */
  await page.click('#orders-refresh');
  const paidCard = page.locator('.order-card[data-order="' + orderId + '"]');
  await expect(paidCard).toContainText('Paid');
  await expect(paidCard).toContainText('Payment approved');
  await page.locator('#orders-popup [data-close-popup]').first().click();
  await expect(page.locator('#orders-popup')).toBeHidden();
  await expect(page.locator('#notif-count')).toBeVisible();
  await page.click('#notif-btn');
  await expect(page.locator('#notif-list')).toContainText('Payment approved');
  /* Opening the popup marks the notifications as read and clears the badge. */
  await expect(page.locator('#notif-count')).toBeHidden();

  /* Anonymous visitors cannot read the receipt file. */
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  const anonFile = await anonPage.request.get(`/api/orders/${orderId}/payment-proofs/${proofId}/file`);
  expect(anonFile.status()).toBe(401);
  await anon.close();

  await cashierContext.close();
  await customerContext.close();
  await ownerContext.close();
});
