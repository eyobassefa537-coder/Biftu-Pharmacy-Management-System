/*
 * Customer online orders.
 *
 *  - The server reads every price and stock figure from the database. The
 *    browser only sends medicine ids, quantities and the delivery address.
 *  - An order starts as `pending`. Staff approve, reject or update it with
 *    the existing `orders.review` permission. Nothing is approved by code.
 *  - Stock is checked again and taken from the batches when staff approve.
 *    Reject or cancel puts the stock back.
 *  - The delivery address is kept on the order row, so the admin sees exactly
 *    where the customer asked for delivery.
 */
const { pool } = require('../config/db');
const {
  pageParams,
  clampPager,
  likeTerm,
  pageResult,
  withTransaction,
  reference,
  audit,
} = require('../utils/query');
const { ApiError } = require('../utils/errors');
const settingsService = require('./settingsService');
const proofFileService = require('./proofFileService');

const STATUSES = ['pending', 'approved', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'rejected', 'cancelled'];
const PAYMENT_STATUSES = ['unpaid', 'pending', 'pending_verification', 'paid', 'failed', 'refunded'];

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

function clean(value, max) {
  const text = String(value === undefined || value === null ? '' : value).trim();
  return text ? text.slice(0, max) : '';
}

/*
 * The stage a customer sees on the dashboard and in All Orders.
 * It joins the order status and the payment state into the clear steps:
 * pending payment, payment verification, payment approved, preparing, ready,
 * out for delivery, delivered, cancelled and payment rejected.
 */
function customerStatus(order) {
  const status = order.status;
  const payment = order.payment_status;
  const proof = order.proof_status || order.latest_proof_status || null;
  if (status === 'cancelled') return 'cancelled';
  if (status === 'rejected') return 'rejected';
  if (status === 'delivered') return 'delivered';
  if (status === 'out_for_delivery') return 'out_for_delivery';
  if (status === 'ready') return 'ready';
  if (status === 'preparing') return 'preparing';
  if (payment === 'paid') return 'payment_approved';
  if (payment === 'pending_verification') return 'payment_verification';
  if (proof === 'rejected') return 'payment_rejected';
  return 'pending_payment';
}

/* A short notice for the customer, stored in the existing notifications table
   and shown in the dashboard notification popup. */
async function notifyCustomer(conn, customerId, type, title, message) {
  await conn.query(
    'INSERT INTO notifications (customer_id, type, title, message) VALUES (?, ?, ?, ?)',
    [customerId, type, title, message]
  );
}

const STAGE_LABELS = {
  approved: 'Approved by the pharmacy',
  rejected: 'Rejected by the pharmacy',
  preparing: 'Preparing your order',
  ready: 'Ready',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled by the pharmacy',
};

async function customerAudit(conn, customerId, action, entityId, newValues, ip) {
  await conn.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id, new_values, ip)
     VALUES ('customer', ?, ?, 'orders', ?, ?, ?)`,
    [customerId, action, entityId, newValues ? JSON.stringify(newValues) : null, ip || null]
  );
}

async function findByReference(clientReference) {
  const [rows] = await pool.query(
    'SELECT id, customer_id FROM orders WHERE client_reference = ?',
    [clientReference]
  );
  return rows[0] || null;
}

function aggregateItems(items) {
  const wanted = new Map();
  for (const item of items || []) {
    const id = Number(item.medicine_id);
    const qty = Math.trunc(Number(item.quantity));
    if (!id || !Number.isFinite(qty) || qty <= 0) {
      throw new ApiError(400, 'Each order line needs a medicine and a quantity of 1 or more.', 'bad_request');
    }
    wanted.set(id, (wanted.get(id) || 0) + qty);
  }
  if (wanted.size === 0) throw new ApiError(400, 'Add at least one medicine to the order.', 'bad_request');
  for (const qty of wanted.values()) {
    if (qty > 1000) throw new ApiError(400, 'The quantity is too large for one order.', 'bad_request');
  }
  return wanted;
}

function cleanDelivery(input, fulfillment) {
  const delivery = {
    name: clean(input.delivery_name, 120),
    phone: clean(input.delivery_phone, 40),
    city: clean(input.delivery_city, 100),
    area: clean(input.delivery_area, 120),
    address: clean(input.delivery_address, 255),
    note: clean(input.delivery_note, 255) || null,
  };
  const missing = [];
  if (delivery.name.length < 2) missing.push('the receiver name');
  if (delivery.phone.replace(/\D/g, '').length < 7) missing.push('a valid phone number');

  /* A pickup order only needs a contact name and phone. */
  if (fulfillment === 'pickup') {
    if (missing.length) {
      throw new ApiError(400, `Enter the pickup contact: ${missing.join(', ')}.`, 'bad_request');
    }
    return {
      name: delivery.name,
      phone: delivery.phone,
      city: delivery.city || 'Pharmacy pickup',
      area: delivery.area || 'Biftu Pharmacy',
      address: delivery.address || 'Customer picks up the order at the pharmacy.',
      note: delivery.note,
    };
  }

  if (delivery.city.length < 2) missing.push('the city or town');
  if (delivery.area.length < 2) missing.push('the area or woreda');
  if (delivery.address.length < 5) missing.push('the address detail');
  if (missing.length) {
    throw new ApiError(400, `Enter the delivery address: ${missing.join(', ')}.`, 'bad_request');
  }
  return delivery;
}

/*
 * Read the optional bank transfer proof sent with the order from checkout.
 * The file arrives as Base64 in the JSON body. The real bytes are checked by
 * proofFileService. Other payment methods must not send proof fields.
 */
async function prepareCheckoutProof(input, paymentMethod) {
  const rawFile = typeof input.proof_file === 'string' ? input.proof_file.trim() : '';
  const reference = clean(input.bank_reference, 100);
  const filename = clean(input.proof_filename, 200);
  const description = clean(input.proof_description || input.payment_description, 500) || null;
  const hasAmount = input.proof_amount !== undefined && input.proof_amount !== null && input.proof_amount !== '';
  const hasAny = Boolean(rawFile || reference || filename || hasAmount);

  if (paymentMethod !== 'bank_transfer') {
    if (hasAny) {
      throw new ApiError(400, 'Payment proof is only used with bank transfer.', 'bad_request');
    }
    return null;
  }
  if (!hasAny) return null;
  if (reference.length < 3) {
    throw new ApiError(400, 'Enter the bank reference from your transfer.', 'bad_request');
  }
  if (!rawFile) {
    throw new ApiError(400, 'Choose a receipt file to upload.', 'missing_file');
  }
  if (!filename) {
    throw new ApiError(400, 'The receipt file name is missing.', 'invalid_file_type');
  }

  let amount = 0;
  if (hasAmount) {
    amount = Number(input.proof_amount);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new ApiError(400, 'The transferred amount must be 0 or more.', 'bad_request');
    }
    amount = money(amount);
  }

  /* Reject a Base64 string that is clearly too large before decoding it. */
  const base64 = rawFile.replace(/\s+/g, '');
  const maxBase64 = Math.ceil((proofFileService.MAX_BYTES * 4) / 3) + 4;
  if (base64.length > maxBase64) {
    throw new ApiError(413, 'The proof file must be 5 MB or smaller.', 'file_too_large');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new ApiError(400, 'The receipt file is not valid.', 'invalid_file_type');
  }
  const buffer = Buffer.from(base64, 'base64');
  proofFileService.verify(buffer, filename);

  const saved = await proofFileService.save(buffer, filename);
  return {
    reference,
    amount,
    description,
    file_path: saved.file_path,
    original_name: saved.original_name,
    mime_type: saved.mime_type,
    file_size: saved.file_size,
  };
}

async function createOrder(customer, input, ip) {
  const clientReference = clean(input.client_reference, 64);
  if (clientReference.length < 8) {
    throw new ApiError(400, 'The order reference is missing. Reload the cart and try again.', 'bad_request');
  }

  const existing = await findByReference(clientReference);
  if (existing) {
    if (existing.customer_id === customer.id) {
      return { order: await getOrder(existing.id, customer.id), duplicate: true };
    }
    throw new ApiError(409, 'This order reference is already used.', 'conflict');
  }

  const requestedFulfillment = input.fulfillment === 'pickup' ? 'pickup' : 'delivery';
  const delivery = cleanDelivery(input, requestedFulfillment);
  const wanted = aggregateItems(input.items);
  const paymentMethod =
    input.payment_method === 'pickup'
      ? 'pickup'
      : input.payment_method === 'bank_transfer'
      ? 'bank_transfer'
      : 'online';

  const settings = await settingsService.receiptSettings();
  const vatRate = settings.vat_registered ? money(settings.vat_rate) : 0;
  const deliverySettings = await settingsService.deliverySettings();
  /* When the owner turns delivery off, every order is a pickup order. */
  const fulfillment = !deliverySettings.enabled ? 'pickup' : requestedFulfillment;

  /* The proof file is checked and stored before the database transaction, so
     a bad file never locks a row. A failed order removes the stored file. */
  const proof = await prepareCheckoutProof(input, paymentMethod);

  let orderId;
  try {
    orderId = await withTransaction(async (conn) => {
      if (!deliverySettings.enabled && paymentMethod !== 'pickup') {
        throw new ApiError(
          400,
          'Delivery is disabled. Choose pay at pickup, or contact the pharmacy.',
          'delivery_disabled'
        );
      }

      const ids = [...wanted.keys()];
      const [meds] = await conn.query(
        `SELECT id, name, unit, selling_price, requires_prescription
         FROM medicines WHERE id IN (?) AND is_active = 1 FOR UPDATE`,
        [ids]
      );
      if (meds.length !== ids.length) {
        throw new ApiError(400, 'One or more medicines are not available.', 'bad_request');
      }

      const lines = [];
      for (const med of meds) {
        const qty = wanted.get(med.id);
        const [batches] = await conn.query(
          `SELECT id, quantity_available FROM medicine_batches
           WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()
             AND quantity_available > 0
           ORDER BY expiry_date ASC, id ASC FOR UPDATE`,
          [med.id]
        );
        const available = batches.reduce((sum, b) => sum + Number(b.quantity_available), 0);
        if (available < qty) {
          const reason =
            available === 0
              ? `${med.name} is out of stock.`
              : `Not enough stock for ${med.name}. Available: ${available}.`;
          throw new ApiError(409, reason, 'insufficient_stock');
        }
        const unitPrice = money(med.selling_price);
        lines.push({
          medicine_id: med.id,
          medicine_name: med.name,
          unit: med.unit,
          unit_price: unitPrice,
          quantity: qty,
          subtotal: money(unitPrice * qty),
          requires_prescription: med.requires_prescription ? 1 : 0,
        });
      }

      const subtotal = money(lines.reduce((sum, line) => sum + line.subtotal, 0));

      /* Minimum order amount and delivery fee come from the settings row only.
         A fee or total sent by the browser is never read. */
      const minOrder = money(deliverySettings.min_order_amount);
      if (minOrder > 0 && subtotal < minOrder) {
        throw new ApiError(
          400,
          `The minimum order amount is ${minOrder} ETB. Add more medicines to continue.`,
          'below_minimum_order'
        );
      }
      const deliveryFee =
        fulfillment === 'pickup' ? 0 : settingsService.calculateDeliveryFee(deliverySettings, subtotal);
      const vatAmount = vatRate > 0 ? money((subtotal * vatRate) / (100 + vatRate)) : 0;
      const total = money(subtotal + deliveryFee);
      const orderNo = reference('OD');
      const paymentStatus = proof ? 'pending_verification' : 'unpaid';

      const [result] = await conn.query(
        `INSERT INTO orders
          (order_no, customer_id, client_reference, status, payment_method, fulfillment, payment_status,
           subtotal, vat_rate, vat_amount, delivery_fee, total,
           delivery_name, delivery_phone, delivery_city, delivery_area, delivery_address, delivery_note)
         VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderNo,
          customer.id,
          clientReference,
          paymentMethod,
          fulfillment,
          paymentStatus,
          subtotal,
          vatRate,
          vatAmount,
          deliveryFee,
          total,
          delivery.name,
          delivery.phone,
          delivery.city,
          delivery.area,
          delivery.address,
          delivery.note,
        ]
      );

      for (const line of lines) {
        await conn.query(
          `INSERT INTO order_items
            (order_id, medicine_id, medicine_name, unit, unit_price, quantity, subtotal, requires_prescription)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            result.insertId,
            line.medicine_id,
            line.medicine_name,
            line.unit,
            line.unit_price,
            line.quantity,
            line.subtotal,
            line.requires_prescription,
          ]
        );
      }

      await conn.query(
        "INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, 'pending', ?, NULL)",
        [result.insertId, 'Order placed by customer']
      );

      if (proof) {
        const [proofResult] = await conn.query(
          `INSERT INTO order_payment_proofs
            (order_id, customer_id, bank_reference, amount, description, file_path, original_name, mime_type, file_size, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`,
          [
            result.insertId,
            customer.id,
            proof.reference,
            proof.amount,
            proof.description,
            proof.file_path,
            proof.original_name,
            proof.mime_type,
            proof.file_size,
          ]
        );
        await conn.query(
          "INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, 'pending_verification', ?, NULL)",
          [result.insertId, `Bank transfer proof submitted: ${proof.reference}`]
        );
        await customerAudit(
          conn,
          customer.id,
          'order.payment_proof',
          result.insertId,
          { proof_id: proofResult.insertId, bank_reference: proof.reference, amount: proof.amount },
          ip
        );
      }

      await customerAudit(
        conn,
        customer.id,
        'order.create',
        result.insertId,
        { order_no: orderNo, total, delivery_fee: deliveryFee, fulfillment, lines: lines.length, has_proof: Boolean(proof) },
        ip
      );
      await notifyCustomer(
        conn,
        customer.id,
        'order',
        'Order received',
        `Order ${orderNo} was received by the pharmacy. Total ${total.toFixed(2)} ETB.`
      );
      if (proof) {
        await notifyCustomer(
          conn,
          customer.id,
          'payment',
          'Payment receipt received',
          `Your receipt for order ${orderNo} was received and is waiting for pharmacy verification.`
        );
      }

      return result.insertId;
    });
  } catch (err) {
    if (proof) await proofFileService.remove(proof.file_path);
    if (err && err.code === 'ER_DUP_ENTRY') {
      const again = await findByReference(clientReference);
      if (again && again.customer_id === customer.id) {
        return { order: await getOrder(again.id, customer.id), duplicate: true };
      }
      throw new ApiError(409, 'This order reference is already used.', 'conflict');
    }
    throw err;
  }

  return { order: await getOrder(orderId, customer.id), duplicate: false };
}

async function getOrder(id, customerId) {
  const [rows] = await pool.query(
    `SELECT o.*, c.full_name AS customer_name, c.phone AS customer_phone, c.email AS customer_email,
            u.full_name AS reviewed_by_name
     FROM orders o
     JOIN customers c ON c.id = o.customer_id
     LEFT JOIN users u ON u.id = o.reviewed_by
     WHERE o.id = ?`,
    [id]
  );
  if (rows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
  const order = rows[0];
  if (customerId !== undefined && Number(order.customer_id) !== Number(customerId)) {
    throw new ApiError(404, 'Order not found.', 'not_found');
  }

  const [items] = await pool.query(
    `SELECT oi.id, oi.medicine_id, oi.medicine_name, oi.unit, oi.unit_price, oi.quantity,
            oi.subtotal, oi.requires_prescription, m.image_url
     FROM order_items oi
     LEFT JOIN medicines m ON m.id = oi.medicine_id
     WHERE oi.order_id = ? ORDER BY oi.id ASC`,
    [id]
  );
  const [history] = await pool.query(
    `SELECT h.status, h.note, h.created_at, u.full_name AS changed_by_name
     FROM order_status_history h
     LEFT JOIN users u ON u.id = h.changed_by
     WHERE h.order_id = ? ORDER BY h.id ASC`,
    [id]
  );
  const [payments] = await pool.query(
    `SELECT id, provider, tx_ref, provider_ref, amount, currency, status, paid_at, created_at
     FROM online_payments WHERE order_id = ? ORDER BY id DESC`,
    [id]
  );
  const [proofs] = await pool.query(
    `SELECT id, bank_reference, amount, original_name, mime_type, file_size, status, staff_note,
            verified_at, created_at, updated_at, (file_path IS NOT NULL) AS has_file
     FROM order_payment_proofs WHERE order_id = ? ORDER BY id DESC`,
    [id]
  );
  const latestProof = proofs[0] || null;

  return {
    ...order,
    items,
    history,
    payments,
    proofs,
    customer_status: customerStatus({ ...order, proof_status: latestProof ? latestProof.status : null }),
  };
}

async function listMine(customerId, query = {}) {
  const pager = pageParams(query, 20, 50);
  const [countRows] = await pool.query('SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?', [customerId]);
  const page = clampPager(pager, countRows[0].total);
  const [rows] = await pool.query(
    `SELECT o.id, o.order_no, o.status, o.payment_method, o.fulfillment, o.payment_status, o.subtotal, o.delivery_fee,
            o.total, o.delivery_name, o.delivery_phone, o.delivery_city, o.delivery_area, o.delivery_address,
            o.delivery_note, o.delivery_courier_name, o.delivery_courier_phone, o.created_at,
            (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS line_count,
            pp.id AS proof_id, pp.status AS proof_status, pp.bank_reference AS proof_reference,
            pp.original_name AS proof_original_name, pp.staff_note AS proof_note,
            (pp.file_path IS NOT NULL) AS proof_has_file
     FROM orders o
     LEFT JOIN (
       SELECT p.* FROM order_payment_proofs p
       JOIN (
         SELECT order_id, MAX(id) AS max_id FROM order_payment_proofs GROUP BY order_id
       ) latest ON latest.max_id = p.id
     ) pp ON pp.order_id = o.id
     WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    [customerId, page.limit, page.offset]
  );

  /* Items for each order, so the customer page can show what was ordered. */
  const ids = rows.map((row) => row.id);
  if (ids.length) {
    const [items] = await pool.query(
      `SELECT order_id, medicine_name, unit, unit_price, quantity, subtotal
       FROM order_items WHERE order_id IN (?) ORDER BY id ASC`,
      [ids]
    );
    const byOrder = new Map(ids.map((id) => [id, []]));
    for (const item of items) byOrder.get(item.order_id).push(item);
    for (const row of rows) row.items = byOrder.get(row.id) || [];
  }
  for (const row of rows) row.customer_status = customerStatus(row);

  return pageResult(rows, countRows[0].total, page);
}

async function cancelMine(customerId, id, ip) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, order_no, status, payment_status FROM orders WHERE id = ? AND customer_id = ? FOR UPDATE',
      [id, customerId]
    );
    if (rows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
    const order = rows[0];
    if (order.status !== 'pending') {
      throw new ApiError(409, 'Only a pending order can be cancelled. Contact the pharmacy.', 'not_cancellable');
    }
    if (['pending', 'paid'].includes(order.payment_status)) {
      throw new ApiError(
        409,
        order.payment_status === 'paid'
          ? 'This order is already paid. Contact the pharmacy to cancel it.'
          : 'A payment is in progress. Wait a moment or contact the pharmacy.',
        'not_cancellable'
      );
    }
    await conn.query("UPDATE orders SET status = 'cancelled' WHERE id = ?", [id]);
    await conn.query(
      "INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, 'cancelled', ?, NULL)",
      [id, 'Cancelled by customer']
    );
    await customerAudit(conn, customerId, 'order.cancel', id, { order_no: order.order_no }, ip);
  });
  return getOrder(id, customerId);
}

async function listAll(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  if (STATUSES.includes(query.status)) {
    where.push('o.status = ?');
    params.push(query.status);
  }
  if (PAYMENT_STATUSES.includes(query.payment_status)) {
    where.push('o.payment_status = ?');
    params.push(query.payment_status);
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(o.order_no LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ? OR o.delivery_phone LIKE ?)');
    params.push(term, term, term, term);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM orders o JOIN customers c ON c.id = o.customer_id ${whereSql}`,
    params
  );
  const page = clampPager(pager, countRows[0].total);
  const [rows] = await pool.query(
    `SELECT o.id, o.order_no, o.status, o.payment_method, o.fulfillment, o.payment_status, o.total,
            o.delivery_name, o.delivery_city, o.created_at,
            c.full_name AS customer_name, c.phone AS customer_phone,
            (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS line_count,
            pp.status AS proof_status, pp.bank_reference AS proof_reference
     FROM orders o JOIN customers c ON c.id = o.customer_id
     LEFT JOIN (
       SELECT p.* FROM order_payment_proofs p
       JOIN (
         SELECT order_id, MAX(id) AS max_id FROM order_payment_proofs GROUP BY order_id
       ) latest ON latest.max_id = p.id
     ) pp ON pp.order_id = o.id
     ${whereSql} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );
  for (const row of rows) row.customer_status = customerStatus(row);

  const [summaryRows] = await pool.query(
    `SELECT
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
       SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_count,
       SUM(CASE WHEN payment_status = 'pending_verification' THEN 1 ELSE 0 END) AS pending_verification_count,
       COUNT(*) AS total_count
     FROM orders`
  );
  const result = pageResult(rows, countRows[0].total, page);
  result.summary = {
    pending: Number(summaryRows[0].pending_count) || 0,
    approved: Number(summaryRows[0].approved_count) || 0,
    pending_verification: Number(summaryRows[0].pending_verification_count) || 0,
    total: Number(summaryRows[0].total_count) || 0,
  };
  return result;
}

async function takeStock(conn, order, userId) {
  const [items] = await conn.query(
    'SELECT medicine_id, medicine_name, quantity FROM order_items WHERE order_id = ?',
    [order.id]
  );
  for (const item of items) {
    const [batches] = await conn.query(
      `SELECT id, quantity_available FROM medicine_batches
       WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()
         AND quantity_available > 0
       ORDER BY expiry_date ASC, id ASC FOR UPDATE`,
      [item.medicine_id]
    );
    const available = batches.reduce((sum, b) => sum + Number(b.quantity_available), 0);
    if (available < item.quantity) {
      const reason =
        available === 0
          ? `${item.medicine_name} is out of stock.`
          : `Not enough stock for ${item.medicine_name}. Available: ${available}.`;
      throw new ApiError(409, reason, 'insufficient_stock');
    }

    let running = available;
    let left = Number(item.quantity);
    for (const batch of batches) {
      if (left <= 0) break;
      const take = Math.min(Number(batch.quantity_available), left);
      const before = running;
      const after = running - take;
      running = after;
      const [res] = await conn.query(
        'UPDATE medicine_batches SET quantity_available = quantity_available - ? WHERE id = ? AND quantity_available >= ?',
        [take, batch.id, take]
      );
      if (res.affectedRows === 0) {
        throw new ApiError(409, `Stock for ${item.medicine_name} changed. Try again.`, 'insufficient_stock');
      }
      await conn.query(
        `INSERT INTO stock_movements
          (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
           reason, reference_type, reference_id, user_id)
         VALUES (?, ?, 'sale', ?, ?, ?, ?, 'order', ?, ?)`,
        [
          item.medicine_id,
          batch.id,
          -take,
          before,
          after,
          `Online order ${order.order_no}`,
          order.id,
          userId,
        ]
      );
      left -= take;
    }
  }
}

async function returnStock(conn, order, userId) {
  const [moves] = await conn.query(
    `SELECT medicine_id, batch_id, quantity_change FROM stock_movements
     WHERE reference_type = 'order' AND reference_id = ? AND type = 'sale' AND quantity_change < 0
     ORDER BY id ASC FOR UPDATE`,
    [order.id]
  );
  for (const move of moves) {
    const restore = -Number(move.quantity_change);
    if (!move.batch_id || restore <= 0) continue;
    const [stockRows] = await conn.query(
      `SELECT COALESCE(SUM(quantity_available), 0) AS total FROM medicine_batches
       WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()`,
      [move.medicine_id]
    );
    const before = Number(stockRows[0].total) || 0;
    await conn.query('UPDATE medicine_batches SET quantity_available = quantity_available + ? WHERE id = ?', [
      restore,
      move.batch_id,
    ]);
    await conn.query(
      `INSERT INTO stock_movements
        (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
         reason, reference_type, reference_id, user_id)
       VALUES (?, ?, 'return', ?, ?, ?, ?, 'order_cancel', ?, ?)`,
      [
        move.medicine_id,
        move.batch_id,
        restore,
        before,
        before + restore,
        `Cancelled order ${order.order_no}`,
        order.id,
        userId,
      ]
    );
  }
}

const TRANSITIONS = {
  approve: { from: ['pending'], to: 'approved', label: 'Approved by staff' },
  reject: { from: ['pending'], to: 'rejected', label: 'Rejected by staff' },
  prepare: { from: ['approved'], to: 'preparing', label: 'Started preparing' },
  ready: { from: ['preparing'], to: 'ready', label: 'Ready for delivery' },
  dispatch: { from: ['ready'], to: 'out_for_delivery', label: 'Out for delivery' },
  deliver: { from: ['approved', 'ready', 'out_for_delivery'], to: 'delivered', label: 'Delivered to customer' },
  cancel: { from: ['pending', 'approved', 'preparing', 'ready'], to: 'cancelled', label: 'Cancelled by staff' },
};

async function updateStatus(id, action, note, staff, ip) {
  const rule = TRANSITIONS[action];
  if (!rule) throw new ApiError(400, 'Unknown order action.', 'bad_request');
  const cleanNote = clean(note, 500) || null;

  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, order_no, status, payment_status FROM orders WHERE id = ? FOR UPDATE',
      [id]
    );
    if (rows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
    const order = rows[0];

    /* A retry of the same action (for example an offline change sent twice)
       finds the order already in the target state and changes nothing. Cancel
       is the one action that stays strict, so a repeated cancel is refused. */
    if (order.status === rule.to && action !== 'cancel') return;

    if (!rule.from.includes(order.status)) {
      throw new ApiError(409, `This order is ${order.status}. It cannot be changed to ${rule.to}.`, 'bad_transition');
    }
    if (order.payment_status === 'paid' && ['reject', 'cancel'].includes(action)) {
      throw new ApiError(
        409,
        'This order is already paid online. Contact the customer and handle the refund before you close it.',
        'paid_order'
      );
    }

    if (action === 'approve') await takeStock(conn, order, staff.id);
    if (action === 'cancel' && ['approved', 'preparing', 'ready'].includes(order.status)) {
      await returnStock(conn, order, staff.id);
    }

    await conn.query(
      `UPDATE orders SET status = ?, reviewed_by = ?, reviewed_at = NOW(),
         admin_note = COALESCE(?, admin_note),
         delivered_at = CASE WHEN ? = 'delivered' THEN NOW() ELSE delivered_at END
       WHERE id = ?`,
      [rule.to, staff.id, cleanNote, rule.to, id]
    );
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)',
      [id, rule.to, cleanNote || rule.label, staff.id]
    );
    const [orderInfo] = await conn.query('SELECT customer_id, order_no FROM orders WHERE id = ?', [id]);
    if (orderInfo.length) {
      const label = STAGE_LABELS[rule.to] || rule.to;
      await notifyCustomer(
        conn,
        orderInfo[0].customer_id,
        'order_status',
        `Order ${orderInfo[0].order_no}: ${label}`,
        `Order ${orderInfo[0].order_no} is now: ${label}.${cleanNote ? ' Note: ' + cleanNote : ''}`
      );
    }
    await audit(conn, {
      userId: staff.id,
      action: `order.${action}`,
      entity: 'orders',
      entityId: id,
      oldValues: { status: order.status },
      newValues: { status: rule.to, note: cleanNote },
      ip,
    });
  });

  return getOrder(id);
}

async function submitPaymentProof(orderId, customerId, input, fileBuffer, ip) {
  const clientReference = clean(input.bank_reference, 100);
  if (clientReference.length < 3) {
    throw new ApiError(400, 'Enter the bank reference from your transfer.', 'bad_request');
  }
  const amount = money(input.amount);
  if (amount < 0) throw new ApiError(400, 'The amount cannot be negative.', 'bad_request');
  const description = clean(input.description || input.payment_description, 500) || null;

  /* Check the file before the transaction opens, so a bad file never locks a row. */
  proofFileService.verify(fileBuffer, input.original_name);

  let storedPath = null;
  try {
    return await withTransaction(async (conn) => {
      const [rows] = await conn.query(
        'SELECT id, order_no, customer_id, payment_method, payment_status, total FROM orders WHERE id = ? FOR UPDATE',
        [orderId]
      );
      if (rows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
      const order = rows[0];
      if (Number(order.customer_id) !== Number(customerId)) {
        throw new ApiError(404, 'Order not found.', 'not_found');
      }
      if (order.payment_method !== 'bank_transfer') {
        throw new ApiError(400, 'This order is not paid by bank transfer.', 'bad_request');
      }
      if (order.payment_status === 'paid') {
        throw new ApiError(409, 'This order is already paid.', 'already_paid');
      }

      const file = await proofFileService.save(fileBuffer, input.original_name);
      storedPath = file.file_path;
      let proofId;
      try {
        const [result] = await conn.query(
          `INSERT INTO order_payment_proofs
            (order_id, customer_id, bank_reference, amount, description, file_path, original_name, mime_type, file_size, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`,
          [
            orderId,
            customerId,
            clientReference,
            amount,
            description,
            file.file_path,
            file.original_name,
            file.mime_type,
            file.file_size,
          ]
        );
        proofId = result.insertId;
      } catch (err) {
        if (err && err.code === 'ER_DUP_ENTRY') {
          throw new ApiError(409, 'This bank reference was already submitted for this order.', 'duplicate_reference');
        }
        throw err;
      }

      await conn.query(
        "UPDATE orders SET payment_status = 'pending_verification' WHERE id = ?",
        [orderId]
      );
      await conn.query(
        "INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, 'pending_verification', ?, NULL)",
        [orderId, `Bank transfer proof submitted: ${clientReference}`]
      );

      await customerAudit(conn, customerId, 'order.payment_proof', orderId, { bank_reference: clientReference, amount }, ip);
      await notifyCustomer(
        conn,
        customerId,
        'payment',
        'Payment receipt received',
        `Your receipt for order ${order.order_no} was received and is waiting for pharmacy verification.`
      );
      return {
        id: proofId,
        order_id: orderId,
        bank_reference: clientReference,
        amount,
        original_name: file.original_name,
        mime_type: file.mime_type,
        file_size: file.file_size,
        status: 'submitted',
      };
    });
  } catch (err) {
    /* A failed save must not leave an orphan file on disk. */
    if (storedPath) await proofFileService.remove(storedPath);
    throw err;
  }
}

async function listAllPaymentProofs(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  if (['submitted', 'verified', 'rejected'].includes(query.status)) {
    where.push('p.status = ?');
    params.push(query.status);
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push(
      '(o.order_no LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ? OR p.bank_reference LIKE ?)'
    );
    params.push(term, term, term, term);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM order_payment_proofs p
     JOIN orders o ON o.id = p.order_id
     JOIN customers c ON c.id = p.customer_id
     ${whereSql}`,
    params
  );
  const page = clampPager(pager, countRows[0].total);
  const [rows] = await pool.query(
    `SELECT p.id, p.order_id, p.customer_id, p.bank_reference, p.amount, p.description,
            p.original_name, p.mime_type, p.file_size, p.status, p.staff_note,
            p.verified_at, p.created_at, p.updated_at,
            (p.file_path IS NOT NULL) AS has_file,
            o.order_no, o.total AS order_total, o.payment_status, o.status AS order_status,
            c.full_name AS customer_name, c.phone AS customer_phone, c.email AS customer_email,
            u.full_name AS verified_by_name
     FROM order_payment_proofs p
     JOIN orders o ON o.id = p.order_id
     JOIN customers c ON c.id = p.customer_id
     LEFT JOIN users u ON u.id = p.verified_by
     ${whereSql}
     ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );
  return pageResult(rows, countRows[0].total, page);
}

async function listPaymentProofs(orderId) {
  const [rows] = await pool.query(
    `SELECT p.*, c.full_name AS customer_name, c.phone AS customer_phone,
            u.full_name AS verified_by_name
     FROM order_payment_proofs p
     JOIN customers c ON c.id = p.customer_id
     LEFT JOIN users u ON u.id = p.verified_by
     WHERE p.order_id = ? ORDER BY p.id DESC`,
    [orderId]
  );
  return rows;
}

/* A proof row with its file, checked against the order it belongs to. */
async function getPaymentProof(orderId, proofId, customerId) {
  const params = [proofId, orderId];
  let sql =
    `SELECT p.id, p.order_id, p.file_path, p.original_name, p.mime_type, p.status
     FROM order_payment_proofs p WHERE p.id = ? AND p.order_id = ?`;
  if (customerId !== undefined) {
    sql += ' AND p.customer_id = ?';
    params.push(customerId);
  }
  const [rows] = await pool.query(sql, params);
  if (rows.length === 0 || !rows[0].file_path) {
    throw new ApiError(404, 'Payment proof file not found.', 'not_found');
  }
  const abs = proofFileService.existingFile(rows[0].file_path);
  if (!abs) throw new ApiError(404, 'Payment proof file not found.', 'not_found');
  return { ...rows[0], absolute_path: abs };
}

async function verifyPaymentProof(orderId, proofId, staff, ip) {
  return await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, order_id, customer_id, bank_reference, amount, status FROM order_payment_proofs WHERE id = ? FOR UPDATE',
      [proofId]
    );
    if (rows.length === 0 || Number(rows[0].order_id) !== Number(orderId)) {
      throw new ApiError(404, 'Payment proof not found.', 'not_found');
    }
    const proof = rows[0];
    if (proof.status !== 'submitted') {
      throw new ApiError(409, 'This proof was already reviewed.', 'already_reviewed');
    }
    /* Never mark a paid order paid again, even with another proof row. */
    const [orderRows] = await conn.query(
      'SELECT id, customer_id, order_no, payment_status FROM orders WHERE id = ? FOR UPDATE',
      [proof.order_id]
    );
    if (orderRows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
    if (orderRows[0].payment_status === 'paid') {
      throw new ApiError(409, 'This order is already marked paid.', 'already_paid');
    }

    await conn.query(
      "UPDATE order_payment_proofs SET status = 'verified', verified_by = ?, verified_at = NOW() WHERE id = ?",
      [staff.id, proofId]
    );
    await conn.query(
      "UPDATE orders SET payment_status = 'paid', payment_verified_by = ?, payment_verified_at = NOW() WHERE id = ?",
      [staff.id, proof.order_id]
    );
    await conn.query(
      "INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, 'paid', ?, ?)",
      [proof.order_id, `Bank transfer verified: ${proof.bank_reference}`, staff.id]
    );
    await notifyCustomer(
      conn,
      orderRows[0].customer_id,
      'payment',
      'Payment approved',
      `The bank transfer for order ${orderRows[0].order_no} was verified. Your payment is approved.`
    );
    await audit(conn, {
      userId: staff.id,
      action: 'order.payment_proof.verify',
      entity: 'order_payment_proofs',
      entityId: proofId,
      newValues: { order_id: proof.order_id, bank_reference: proof.bank_reference },
      ip,
    });
    return { id: proofId, order_id: proof.order_id, status: 'verified' };
  });
}

async function rejectPaymentProof(orderId, proofId, note, staff, ip) {
  return await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, order_id, bank_reference, status FROM order_payment_proofs WHERE id = ? FOR UPDATE',
      [proofId]
    );
    if (rows.length === 0 || Number(rows[0].order_id) !== Number(orderId)) {
      throw new ApiError(404, 'Payment proof not found.', 'not_found');
    }
    const proof = rows[0];
    if (proof.status !== 'submitted') {
      throw new ApiError(409, 'This proof was already reviewed.', 'already_reviewed');
    }
    const [rejectOrderRows] = await conn.query(
      'SELECT id, customer_id, order_no FROM orders WHERE id = ? FOR UPDATE',
      [proof.order_id]
    );
    if (rejectOrderRows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
    const reason = clean(note, 500) || null;
    await conn.query(
      "UPDATE order_payment_proofs SET status = 'rejected', verified_by = ?, verified_at = NOW(), staff_note = ? WHERE id = ?",
      [staff.id, reason, proofId]
    );
    await conn.query(
      "UPDATE orders SET payment_status = 'pending' WHERE id = ? AND payment_status = 'pending_verification'",
      [proof.order_id]
    );
    await conn.query(
      "INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, 'payment_rejected', ?, ?)",
      [proof.order_id, note || 'Bank transfer proof rejected.', staff.id]
    );
    await notifyCustomer(
      conn,
      rejectOrderRows[0].customer_id,
      'payment',
      'Payment rejected',
      `Your receipt for order ${rejectOrderRows[0].order_no} was rejected${reason ? ': ' + reason : ''}. Upload a new receipt in All Orders.`
    );
    await audit(conn, {
      userId: staff.id,
      action: 'order.payment_proof.reject',
      entity: 'order_payment_proofs',
      entityId: proofId,
      newValues: { order_id: proof.order_id, note },
      ip,
    });
    return { id: proofId, order_id: proof.order_id, status: 'rejected' };
  });
}

async function updateDelivery(orderId, input, staff, ip) {
  const courierName = clean(input.courier_name, 120);
  const courierPhone = clean(input.courier_phone, 40);
  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, order_no, status FROM orders WHERE id = ? FOR UPDATE',
      [orderId]
    );
    if (rows.length === 0) throw new ApiError(404, 'Order not found.', 'not_found');
    const order = rows[0];
    if (!['approved', 'preparing', 'ready', 'out_for_delivery'].includes(order.status)) {
      throw new ApiError(409, `This order is ${order.status}. It cannot be sent out now.`, 'bad_transition');
    }
    await conn.query(
      `UPDATE orders SET delivery_courier_name = ?, delivery_courier_phone = ?, delivery_updated_by = ? WHERE id = ?`,
      [courierName || null, courierPhone || null, staff.id, orderId]
    );
    await audit(conn, {
      userId: staff.id,
      action: 'order.delivery.update',
      entity: 'orders',
      entityId: orderId,
      newValues: { courier_name: courierName, courier_phone: courierPhone },
      ip,
    });
  });
  return getOrder(orderId);
}

module.exports = {
  createOrder,
  getOrder,
  listMine,
  cancelMine,
  listAll,
  updateStatus,
  submitPaymentProof,
  listAllPaymentProofs,
  listPaymentProofs,
  getPaymentProof,
  verifyPaymentProof,
  rejectPaymentProof,
  updateDelivery,
  STATUSES,
};
