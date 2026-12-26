const { test, expect } = require('@playwright/test');

/* Small real files written only for this browser test. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

async function staffLogin(page, username = 'admin', password = 'Admin#123456') {
  await page.goto('/index.html');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('#login-btn');
  await page.waitForURL('**/dashboard.html');
}

async function registerCustomer(context, phone) {
  const page = await context.newPage();
  await page.goto('/customer-signup.html');
  await page.fill('#full_name', 'Bank Test Customer');
  await page.fill('#phone', phone);
  await page.fill('#password', 'Biftu#Pass2026');
  await page.fill('#confirm_password', 'Biftu#Pass2026');
  await page.click('button[type="submit"]');
  await page.waitForURL('**/customer-dashboard.html');
  return page;
}

test('customer bank transfer checkout, real proof upload, staff review and payment status updates', async ({
  browser,
  request,
}) => {
  const stamp = Date.now();
  const customerPhone = '09' + String(stamp).slice(-8);
  const otherPhone = '09' + String(stamp + 1).slice(-8);
  const medName = 'Bank Transfer Medicine ' + stamp;

  /* 1. Staff set the real bank account and add a medicine to sell. */
  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);

  const staffOrigin = new URL(staffPage.url()).origin;
  const saved = await staffPage.request.put('/api/settings', {
    headers: { origin: staffOrigin },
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

  const medRes = await staffPage.request.post('/api/medicines', {
    headers: { origin: staffOrigin },
    data: {
      name: medName,
      generic_name: 'Paracetamol',
      selling_price: 12.5,
      opening_quantity: 10,
      expiry_date: '2030-01-01',
    },
  });
  expect(medRes.status()).toBe(201);

  /* 2. Customer signs up, adds the medicine and pays by bank transfer. */
  const customerContext = await browser.newContext();
  const customerPage = await registerCustomer(customerContext, customerPhone);
  await expect(customerPage.locator('#med-gallery')).toContainText(medName);
  await customerPage.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await customerPage.goto('/cart.html');
  await customerPage.fill('#co-name', 'Bank Test Customer');
  await customerPage.fill('#co-phone', customerPhone);
  await customerPage.fill('#co-city', 'Jimma');
  await customerPage.fill('#co-area', 'Hermata');
  await customerPage.fill('#co-address', 'Kebele 04, near the bus station, blue gate');
  await customerPage.check('#pay-bank');
  await expect(customerPage.locator('#bank-details')).toContainText('Test Bank');
  await expect(customerPage.locator('#bank-details')).toContainText('1000000001');
  await customerPage.click('#place-btn');
  await customerPage.waitForURL(/\/my-orders\.html/);

  const orderCard = customerPage.locator('.order-card').first();
  await expect(orderCard).toContainText('Bank transfer');
  await expect(orderCard).toContainText('Test Bank');
  const orderId = await orderCard.getAttribute('data-order');
  const mine = await customerPage.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const myOrder = mine.data.find((o) => String(o.id) === String(orderId));
  expect(myOrder.payment_method).toBe('bank_transfer');
  expect(myOrder.payment_status).toBe('unpaid');
  const orderNo = myOrder.order_no;

  /* 3. An invalid file (HTML renamed as PNG) is refused in the browser. */
  const badRef = 'E2E-BAD-' + stamp;
  await customerPage.fill('#proof-ref-' + orderId, badRef);
  await customerPage.setInputFiles('#proof-file-' + orderId, {
    name: 'fake.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<html>not an image</html>'),
  });
  await customerPage.click('[data-proof="' + orderId + '"]');
  await expect(customerPage.locator('#notice')).toContainText('not a valid JPG, PNG or PDF');
  const rejectedList = await customerPage.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(rejectedList.data.find((o) => String(o.id) === String(orderId)).proof_id).toBeNull();

  /* 4. A real PNG proof is uploaded and linked to this order. */
  const ref1 = 'E2E-BANK-' + stamp;
  await customerPage.fill('#proof-ref-' + orderId, ref1);
  await customerPage.setInputFiles('#proof-file-' + orderId, {
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await customerPage.click('[data-proof="' + orderId + '"]');
  await expect(customerPage.locator('#notice')).toContainText('Payment proof submitted');
  const card1 = customerPage.locator('.order-card[data-order="' + orderId + '"]');
  await expect(card1).toContainText('Waiting for staff verification');
  await expect(card1).toContainText('receipt.png');
  await expect(card1).toContainText('ref ' + ref1);

  const afterProof = await customerPage.evaluate(async () => (await fetch('/api/customer/orders')).json());
  const linked = afterProof.data.find((o) => String(o.id) === String(orderId));
  expect(linked.payment_status).toBe('pending_verification');
  expect(linked.proof_reference).toBe(ref1);
  expect(linked.proof_original_name).toBe('receipt.png');
  expect(Number(linked.proof_has_file)).toBe(1);
  const proofId = linked.proof_id;
  expect(proofId).toBeGreaterThan(0);

  /* 5. Staff open the order, see the uploaded proof and reject it with a note. */
  await staffPage.click('a[data-view="orders"]');
  await expect(staffPage.locator('#ord-body')).toContainText(orderNo);
  await staffPage.locator('#ord-body tr', { hasText: orderNo }).locator('[data-open]').click();
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText(ref1);
  await expect(staffPage.locator('.modal #ord-proofs img')).toBeVisible();

  staffPage.once('dialog', (dialog) => dialog.accept('Receipt is not clear'));
  await staffPage.locator('.modal [data-reject-proof]').first().click();
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('Rejected');
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('Receipt is not clear');

  /* Customer sees the rejection reason and can submit a new proof. */
  await customerPage.reload();
  const card2 = customerPage.locator('.order-card[data-order="' + orderId + '"]');
  await expect(card2).toContainText('Proof rejected');
  await expect(card2).toContainText('Receipt is not clear');

  const ref2 = 'E2E-BANK2-' + stamp;
  await customerPage.fill('#proof-ref-' + orderId, ref2);
  await customerPage.setInputFiles('#proof-file-' + orderId, {
    name: 'statement.pdf',
    mimeType: 'application/pdf',
    buffer: TINY_PDF,
  });
  await customerPage.click('[data-proof="' + orderId + '"]');
  await expect(customerPage.locator('#notice')).toContainText('Payment proof submitted');
  await expect(card2).toContainText('Waiting for staff verification');

  /* 6. Staff approve the PDF proof and the customer payment status becomes paid. */
  await staffPage.locator('.modal [data-act="close"]').click();
  await staffPage.locator('#ord-body tr', { hasText: orderNo }).locator('[data-open]').click();
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText(ref2);
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('statement.pdf');
  await staffPage.locator('.modal [data-verify]').first().click();
  await staffPage.locator('.modal [data-act="yes"]').click();
  await expect(staffPage.locator('.modal')).toContainText('Paid');
  await expect(staffPage.locator('.modal #ord-proofs')).toContainText('Verified');

  await customerPage.reload();
  const card3 = customerPage.locator('.order-card[data-order="' + orderId + '"]');
  await expect(card3).toContainText('Bank transfer verified. Thank you.');
  await expect(card3).toContainText('Payment verified');
  await expect(card3).toContainText('Paid');

  /* 7. Unauthorized access is refused. */
  /* The owning customer can download the proof file. */
  const ownFile = await customerPage.request.get(
    `/api/customer/orders/${orderId}/payment-proofs/${proofId}/file`
  );
  expect(ownFile.status()).toBe(200);

  /* Anonymous visitors cannot read the proof file or the staff proof list. */
  const anonFile = await request.get(`/api/customer/orders/${orderId}/payment-proofs/${proofId}/file`);
  expect(anonFile.status()).toBe(401);
  const anonStaff = await request.get(`/api/orders/${orderId}/payment-proofs`);
  expect(anonStaff.status()).toBe(401);

  /* Another customer cannot read this order's proof or file. */
  const otherContext = await browser.newContext();
  const otherPage = await registerCustomer(otherContext, otherPhone);
  const otherList = await otherPage.evaluate(async () => (await fetch('/api/customer/orders')).json());
  expect(otherList.data.length).toBe(0);
  const otherFile = await otherPage.request.get(
    `/api/customer/orders/${orderId}/payment-proofs/${proofId}/file`
  );
  expect(otherFile.status()).toBe(404);
  const otherProof = await otherPage.evaluate(async (id) => {
    const params = new URLSearchParams({ bank_reference: 'OTHER-REF-1', filename: 'x.png' });
    const res = await fetch(`/api/customer/orders/${id}/payment-proof?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]),
    });
    return res.status;
  }, orderId);
  expect(otherProof).toBe(404);

  /* A customer session cannot use staff proof routes. */
  const customerOnStaff = await customerPage.request.get(`/api/orders/${orderId}/payment-proofs`);
  expect(customerOnStaff.status()).toBe(401);

  /* A cashier has orders.review: the Orders menu is visible and receipts can be reviewed. */
  await otherContext.close();
  const cashierContext = await browser.newContext();
  const cashierPage = await cashierContext.newPage();
  await staffLogin(cashierPage, 'cashierbrowser', 'Secret#123456');
  await expect(cashierPage.locator('a[data-view="orders"]')).not.toHaveClass(/hidden/);
  const cashierList = await cashierPage.request.get(`/api/orders/${orderId}/payment-proofs`);
  expect(cashierList.status()).toBe(200);
  const cashierView = await cashierPage.request.get(
    `/api/orders/${orderId}/payment-proofs/${proofId}/file`
  );
  expect(cashierView.status()).toBe(200);

  await cashierContext.close();
  await customerContext.close();
  await staffContext.close();
});

test('customer cannot submit a proof for another customer order or without a file', async ({ browser }) => {
  const stamp = Date.now();
  const medName = 'Proof Guard Medicine ' + stamp;
  const staffContext = await browser.newContext();
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage);
  const medRes = await staffPage.request.post('/api/medicines', {
    headers: { origin: new URL(staffPage.url()).origin },
    data: {
      name: medName,
      selling_price: 5,
      opening_quantity: 5,
      expiry_date: '2030-01-01',
    },
  });
  expect(medRes.status()).toBe(201);

  const ownerContext = await browser.newContext();
  const ownerPage = await registerCustomer(ownerContext, '09' + String(stamp).slice(-8));
  await expect(ownerPage.locator('#med-gallery')).toContainText(medName);
  await ownerPage.locator('.med-card', { hasText: medName }).locator('[data-add]').click();
  await ownerPage.goto('/cart.html');
  await ownerPage.fill('#co-name', 'Owner Customer');
  await ownerPage.fill('#co-phone', '09' + String(stamp).slice(-8));
  await ownerPage.fill('#co-city', 'Jimma');
  await ownerPage.fill('#co-area', 'Hermata');
  await ownerPage.fill('#co-address', 'Kebele 04, near the bus station, blue gate');
  await ownerPage.check('#pay-bank');
  await ownerPage.click('#place-btn');
  await ownerPage.waitForURL(/\/my-orders\.html/);
  const orderCard = ownerPage.locator('.order-card').first();
  const orderId = await orderCard.getAttribute('data-order');

  /* The owner cannot upload without a file. */
  await ownerPage.fill('#proof-ref-' + orderId, 'NOFILE-' + stamp);
  await ownerPage.click('[data-proof="' + orderId + '"]');
  await expect(ownerPage.locator('#notice')).toContainText('Choose the receipt file');

  /* Another signed-in customer cannot use this order id. */
  const intruderContext = await browser.newContext();
  const intruderPage = await registerCustomer(intruderContext, '09' + String(stamp + 2).slice(-8));
  const blocked = await intruderPage.evaluate(async (id) => {
    const params = new URLSearchParams({ bank_reference: 'INTRUDER-' + id, filename: 'x.png' });
    const res = await fetch(`/api/customer/orders/${id}/payment-proof?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]),
    });
    return res.status;
  }, orderId);
  expect(blocked).toBe(404);

  await intruderContext.close();
  await ownerContext.close();
  await staffContext.close();
});
