/*
 * Online bank payment through Chapa (licensed Ethiopian payment gateway).
 *
 * Real money flow:
 *  1. The server starts a payment with the order total and gets a checkout URL.
 *  2. The customer pays on Chapa's page (bank card, bank account, Telebirr).
 *  3. Chapa calls our webhook and the customer returns to the order page.
 *  4. The server checks the payment with Chapa's verify endpoint and stores
 *     the amount it reports. Only then is the order marked paid.
 *
 * No key means no online payment: the functions answer 503 and nothing is
 * marked paid. There is no fake success path.
 */
const { pool } = require('../config/db');
const { withTransaction } = require('../utils/query');
const { ApiError } = require('../utils/errors');

function config() {
  const secretKey = String(process.env.CHAPA_SECRET_KEY || '').trim();
  const baseUrl = String(process.env.CHAPA_BASE_URL || 'https://api.chapa.co/v1').replace(/\/+$/, '');
  const appUrl = String(
    process.env.APP_BASE_URL || `http://127.0.0.1:${process.env.PORT || 4000}`
  ).replace(/\/+$/, '');
  let mode = 'none';
  if (secretKey) mode = secretKey.startsWith('CHASECK_TEST') ? 'test' : 'live';
  return { provider: 'chapa', secretKey, baseUrl, appUrl, configured: Boolean(secretKey), mode };
}

function status() {
  const c = config();
  return { provider: c.provider, configured: c.configured, mode: c.mode };
}

async function providerRequest(path, options = {}) {
  const c = config();
  const res = await fetch(`${c.baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${c.secretKey}`,
      'Content-Type': 'application/json',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, data };
}

async function initializePayment(order, customer) {
  const c = config();
  if (!c.configured) {
    throw new ApiError(
      503,
      'Online bank payment is not set up yet. Choose pay at pickup or contact the pharmacy.',
      'payment_not_configured'
    );
  }
  if (order.payment_method !== 'online') {
    throw new ApiError(400, 'This order is marked for payment at pickup.', 'bad_request');
  }
  if (order.payment_status === 'paid') {
    throw new ApiError(409, 'This order is already paid.', 'already_paid');
  }
  if (order.status === 'cancelled' || order.status === 'rejected') {
    throw new ApiError(409, 'This order is closed.', 'order_closed');
  }

  const txRef = `BFT-${order.order_no}-${Date.now().toString(36)}`.slice(0, 80);
  const parts = String(customer.full_name || 'Customer').trim().split(/\s+/);
  const firstName = parts[0].slice(0, 60);
  const lastName = (parts.slice(1).join(' ') || 'Customer').slice(0, 60);
  const email = customer.email || `customer${customer.id}@biftu-pharmacy.local`;

  const result = await providerRequest('/transaction/initialize', {
    method: 'POST',
    body: {
      amount: String(Number(order.total).toFixed(2)),
      currency: 'ETB',
      email,
      first_name: firstName,
      last_name: lastName,
      tx_ref: txRef,
      callback_url: `${c.appUrl}/api/payments/chapa/webhook`,
      return_url: `${c.appUrl}/my-orders.html?verify=${order.id}`,
      customization: {
        title: `Biftu Pharmacy order ${order.order_no}`,
        description: `Payment for order ${order.order_no}`,
      },
    },
  });

  const checkoutUrl = result.data && result.data.data && result.data.data.checkout_url;
  if (!result.ok || !result.data || result.data.status !== 'success' || !checkoutUrl) {
    const reason =
      (result.data && (result.data.message || (result.data.data && result.data.data.message))) ||
      'The payment service did not answer.';
    throw new ApiError(502, `Payment could not start: ${reason}`, 'payment_failed');
  }

  await withTransaction(async (conn) => {
    await conn.query(
      `INSERT INTO online_payments (order_id, provider, tx_ref, amount, currency, status, checkout_url)
       VALUES (?, 'chapa', ?, ?, 'ETB', 'pending', ?)`,
      [order.id, txRef, order.total, String(checkoutUrl).slice(0, 500)]
    );
    await conn.query(
      "UPDATE orders SET payment_status = 'pending' WHERE id = ? AND payment_status IN ('unpaid', 'failed')",
      [order.id]
    );
  });

  return { checkout_url: checkoutUrl, tx_ref: txRef, provider: 'chapa', mode: c.mode };
}

async function markPaid(payment, providerRef) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, order_id, status FROM online_payments WHERE id = ? FOR UPDATE',
      [payment.id]
    );
    if (rows.length === 0 || rows[0].status === 'paid') return;

    await conn.query(
      "UPDATE online_payments SET status = 'paid', paid_at = NOW(), provider_ref = ? WHERE id = ?",
      [providerRef ? String(providerRef).slice(0, 120) : null, payment.id]
    );

    const [orderRows] = await conn.query(
      "SELECT id, order_no, status FROM orders WHERE id = ? FOR UPDATE",
      [payment.order_id]
    );
    if (orderRows.length === 0) return;
    const order = orderRows[0];

    await conn.query("UPDATE orders SET payment_status = 'paid' WHERE id = ?", [order.id]);
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, NULL)',
      [order.id, order.status, 'Online payment confirmed by Chapa']
    );
    await conn.query(
      `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id, new_values)
       VALUES ('system', NULL, 'order.payment_paid', 'orders', ?, ?)`,
      [order.id, JSON.stringify({ order_no: order.order_no, amount: payment.amount, provider: 'chapa' })]
    );
  });
}

/*
 * Ask Chapa for the real state of a payment. A webhook body or a browser
 * redirect is never trusted as proof of payment on its own.
 */
async function verifyAndMark(txRef) {
  const [rows] = await pool.query(
    'SELECT id, order_id, amount, status, tx_ref FROM online_payments WHERE tx_ref = ?',
    [txRef]
  );
  if (rows.length === 0) throw new ApiError(404, 'Payment not found.', 'not_found');
  const payment = rows[0];
  if (payment.status === 'paid') return { paid: true, order_id: payment.order_id };

  const c = config();
  if (!c.configured) return { paid: false, order_id: payment.order_id };

  const result = await providerRequest(`/transaction/verify/${encodeURIComponent(txRef)}`);
  const info = result.data && result.data.data;
  const paidStatus = result.ok && result.data && result.data.status === 'success' && info && info.status === 'success';
  const paidAmount = info ? Number(info.amount) : 0;

  if (paidStatus && Number.isFinite(paidAmount) && paidAmount + 0.01 >= Number(payment.amount)) {
    await markPaid(payment, info.reference || info.tx_ref || txRef);
    return { paid: true, order_id: payment.order_id };
  }

  if (info && ['failed', 'cancelled'].includes(info.status)) {
    await pool.query(
      "UPDATE online_payments SET status = 'failed' WHERE id = ? AND status <> 'paid'",
      [payment.id]
    );
  }
  return { paid: false, order_id: payment.order_id };
}

async function handleChapaWebhook(body) {
  const txRef =
    (body && (body.tx_ref || (body.data && body.data.tx_ref))) || null;
  if (!txRef) throw new ApiError(400, 'Missing payment reference.', 'bad_request');
  const result = await verifyAndMark(String(txRef));
  return { received: true, paid: result.paid, order_id: result.order_id };
}

module.exports = { status, config, initializePayment, verifyAndMark, handleChapaWebhook };
