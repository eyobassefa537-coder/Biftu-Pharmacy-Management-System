/*
 * Purchases from suppliers.
 *
 * A purchase moves through two steps:
 *   draft     the papers are entered; no stock moves
 *   received  the goods are confirmed; batches and stock movements are written
 *
 * All stock work happens in one transaction. A second "receive" does nothing,
 * and one client_reference stops a double submit at the draft step.
 */
const crypto = require('crypto');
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

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

function numberOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

async function usableStock(conn, medicineId) {
  const [rows] = await conn.query(
    `SELECT COALESCE(SUM(quantity_available), 0) AS total
     FROM medicine_batches
     WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()`,
    [medicineId]
  );
  return Number(rows[0].total) || 0;
}

/* A date from MySQL as YYYY-MM-DD text. */
function dayText(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

async function findByClientReference(clientReference) {
  const [rows] = await pool.query('SELECT id FROM purchases WHERE client_reference = ?', [clientReference]);
  if (rows.length === 0) return null;
  return getPurchase(rows[0].id);
}

function cleanItems(items, { requireExpiry }) {
  return items.map((item, index) => {
    const medicineId = Number(item.medicine_id);
    const quantity = Math.trunc(numberOr(item.quantity, 0));
    if (!medicineId) throw new ApiError(400, `Item ${index + 1}: choose a medicine.`, 'bad_request');
    if (quantity <= 0) throw new ApiError(400, `Item ${index + 1}: the quantity must be 1 or more.`, 'bad_request');
    if (requireExpiry && !item.expiry_date) {
      throw new ApiError(400, `Item ${index + 1}: give the expiry date.`, 'bad_request');
    }
    return {
      medicine_id: medicineId,
      batch_number: String(item.batch_number || `PO-${Date.now()}-${index + 1}`).slice(0, 60),
      manufacture_date: item.manufacture_date || null,
      expiry_date: item.expiry_date || null,
      quantity,
      purchase_price: money(item.purchase_price),
      selling_price: money(item.selling_price),
    };
  });
}

/*
 * Write the batches and the stock movements of one received purchase.
 * The caller must already hold the transaction.
 */
async function addGoodsToStock(conn, { purchaseId, supplierId, poNumber, items, userId }) {
  for (const item of items) {
    if (!item.expiry_date) {
      throw new ApiError(400, 'Give the expiry date for every received item.', 'expiry_required');
    }

    const before = await usableStock(conn, item.medicine_id);

    /* The same batch number means the same box. A different expiry date is a
       different box, so it is refused instead of being merged silently. */
    const [existingBatches] = await conn.query(
      'SELECT id, expiry_date FROM medicine_batches WHERE medicine_id = ? AND batch_number = ? FOR UPDATE',
      [item.medicine_id, item.batch_number]
    );

    let batchId;
    if (existingBatches.length > 0) {
      const batch = existingBatches[0];
      if (dayText(batch.expiry_date) !== dayText(item.expiry_date)) {
        throw new ApiError(
          409,
          `Batch ${item.batch_number} already exists with expiry ${dayText(batch.expiry_date)}. Use a new batch number.`,
          'batch_expiry_conflict'
        );
      }
      await conn.query(
        `UPDATE medicine_batches
         SET quantity_received = quantity_received + ?, quantity_available = quantity_available + ?,
             purchase_price = ?, selling_price = ?
         WHERE id = ?`,
        [item.quantity, item.quantity, item.purchase_price, item.selling_price, batch.id]
      );
      batchId = batch.id;
    } else {
      const [batch] = await conn.query(
        `INSERT INTO medicine_batches
          (medicine_id, batch_number, supplier_id, purchase_id, manufacture_date, expiry_date,
           quantity_received, quantity_available, purchase_price, selling_price, status, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW())`,
        [
          item.medicine_id,
          item.batch_number,
          supplierId,
          purchaseId,
          item.manufacture_date,
          item.expiry_date,
          item.quantity,
          item.quantity,
          item.purchase_price,
          item.selling_price,
        ]
      );
      batchId = batch.insertId;
    }

    await conn.query(
      `INSERT INTO stock_movements
        (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
         reason, reference_type, reference_id, user_id)
       VALUES (?, ?, 'purchase', ?, ?, ?, ?, 'purchase', ?, ?)`,
      [
        item.medicine_id,
        batchId,
        item.quantity,
        before,
        before + item.quantity,
        `Purchase ${poNumber}`,
        purchaseId,
        userId,
      ]
    );
  }
}

async function createPurchase(input, user, ip) {
  /* One stable reference per purchase form. A second submit returns the first
     purchase and adds no stock again. */
  const given = input.client_reference ? String(input.client_reference).trim().slice(0, 64) : '';
  const clientReference = given || `srv-${crypto.randomUUID()}`;

  const existing = await findByClientReference(clientReference);
  if (existing) return { purchase: existing, duplicate: true };

  const items = Array.isArray(input.items) ? input.items : [];
  if (items.length === 0) throw new ApiError(400, 'Add at least one item to the purchase.', 'bad_request');
  if (!input.supplier_id) throw new ApiError(400, 'Choose a supplier.', 'bad_request');

  const status = input.status === 'draft' ? 'draft' : 'received';
  const isDraft = status === 'draft';
  const clean = cleanItems(items, { requireExpiry: !isDraft });

  const paidAmount = money(numberOr(input.paid_amount, 0));
  const paymentMethod = input.payment_method ? String(input.payment_method).slice(0, 30) : null;

  let purchaseId;
  try {
    purchaseId = await withTransaction(async (conn) => {
      const [suppliers] = await conn.query('SELECT id, name FROM suppliers WHERE id = ?', [input.supplier_id]);
      if (suppliers.length === 0) throw new ApiError(404, 'Supplier not found.', 'not_found');

      const subtotal = money(clean.reduce((sum, i) => sum + i.purchase_price * i.quantity, 0));
      const discount = money(Math.min(Math.max(0, numberOr(input.discount, 0)), subtotal));
      const total = money(subtotal - discount);
      if (paidAmount > total) {
        throw new ApiError(400, 'The paid amount cannot be more than the purchase total.', 'bad_request');
      }
      const paymentStatus = paidAmount <= 0 ? 'unpaid' : paidAmount >= total ? 'paid' : 'partial';
      const poNumber = reference('PO');
      const orderDate = input.order_date || new Date().toISOString().slice(0, 10);

      const [purchaseResult] = await conn.query(
        `INSERT INTO purchases
          (po_number, client_reference, supplier_id, supplier_invoice_no, status, order_date,
           received_date, subtotal, discount, total, payment_status, paid_amount, payment_method,
           notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ${isDraft ? 'NULL' : 'CURDATE()'}, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          poNumber,
          clientReference,
          input.supplier_id,
          input.supplier_invoice_no ? String(input.supplier_invoice_no).slice(0, 80) : null,
          status,
          orderDate,
          subtotal,
          discount,
          total,
          paymentStatus,
          paidAmount,
          paymentMethod,
          input.notes ? String(input.notes).slice(0, 500) : null,
          user.id,
        ]
      );
      const id = purchaseResult.insertId;

      for (const item of clean) {
        await conn.query(
          `INSERT INTO purchase_items
            (purchase_id, medicine_id, batch_number, manufacture_date, expiry_date,
             quantity_ordered, quantity_received, purchase_price, selling_price)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            item.medicine_id,
            item.batch_number,
            item.manufacture_date,
            item.expiry_date,
            item.quantity,
            isDraft ? 0 : item.quantity,
            item.purchase_price,
            item.selling_price,
          ]
        );
      }

      /* Stock moves at the received step only. A draft is paper, not goods. */
      if (!isDraft) {
        await addGoodsToStock(conn, {
          purchaseId: id,
          supplierId: Number(input.supplier_id),
          poNumber,
          items: clean,
          userId: user.id,
        });
      }

      await audit(conn, {
        userId: user.id,
        action: isDraft ? 'purchase.draft' : 'purchase.receive',
        entity: 'purchases',
        entityId: id,
        newValues: { po_number: poNumber, status, total, items: clean.length },
        ip,
      });

      return id;
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      const duplicate = await findByClientReference(clientReference);
      if (duplicate) return { purchase: duplicate, duplicate: true };
    }
    throw err;
  }

  return { purchase: await getPurchase(purchaseId), duplicate: false };
}

/* Confirm that the goods arrived. Stock is added here and only here. */
async function receivePurchase(id, input, user, ip) {
  const changes = Array.isArray(input.items) ? input.items : [];

  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, po_number, supplier_id, status, total FROM purchases WHERE id = ? FOR UPDATE',
      [id]
    );
    if (rows.length === 0) throw new ApiError(404, 'Purchase not found.', 'not_found');
    const purchase = rows[0];
    if (purchase.status === 'received') {
      return;
    }
    if (purchase.status === 'cancelled') {
      throw new ApiError(409, 'A cancelled purchase cannot be received.', 'cancelled_purchase');
    }

    const [items] = await conn.query(
      `SELECT id, medicine_id, batch_number, manufacture_date, expiry_date,
              quantity_ordered, purchase_price, selling_price
       FROM purchase_items WHERE purchase_id = ? ORDER BY id ASC`,
      [id]
    );
    if (items.length === 0) throw new ApiError(400, 'This purchase has no items.', 'bad_request');

    const byId = new Map(items.map((item) => [Number(item.id), item]));
    for (const change of changes) {
      const item = byId.get(Number(change.id));
      if (!item) continue;
      if (change.expiry_date) item.expiry_date = change.expiry_date;
      if (change.batch_number) item.batch_number = String(change.batch_number).slice(0, 60);
      if (change.quantity_received !== undefined && change.quantity_received !== '') {
        const qty = Math.trunc(numberOr(change.quantity_received, 0));
        if (qty <= 0) throw new ApiError(400, 'The received quantity must be 1 or more.', 'bad_request');
        item.quantity_ordered = qty;
      }
      if (change.purchase_price !== undefined) item.purchase_price = money(change.purchase_price);
      if (change.selling_price !== undefined) item.selling_price = money(change.selling_price);
    }

    for (const item of items) {
      if (!item.expiry_date) {
        throw new ApiError(400, 'Give the expiry date for every item before you receive the purchase.', 'expiry_required');
      }
      await conn.query(
        'UPDATE purchase_items SET batch_number = ?, expiry_date = ?, quantity_received = ?, purchase_price = ?, selling_price = ? WHERE id = ?',
        [item.batch_number, item.expiry_date, item.quantity_ordered, item.purchase_price, item.selling_price, item.id]
      );
    }

    const subtotal = money(items.reduce((sum, item) => sum + Number(item.purchase_price) * item.quantity_ordered, 0));
    const [head] = await conn.query('SELECT discount FROM purchases WHERE id = ?', [id]);
    const discount = money(Math.min(Number(head[0].discount) || 0, subtotal));
    const total = money(subtotal - discount);

    await conn.query(
      `UPDATE purchases
       SET status = 'received', received_date = CURDATE(), subtotal = ?, discount = ?, total = ?
       WHERE id = ?`,
      [subtotal, discount, total, id]
    );

    await addGoodsToStock(conn, {
      purchaseId: Number(id),
      supplierId: Number(purchase.supplier_id),
      poNumber: purchase.po_number,
      items: items.map((item) => ({ ...item, quantity: item.quantity_ordered })),
      userId: user.id,
    });

    await audit(conn, {
      userId: user.id,
      action: 'purchase.receive',
      entity: 'purchases',
      entityId: Number(id),
      oldValues: { status: purchase.status },
      newValues: { status: 'received', total, items: items.length },
      ip,
    });
  });

  return getPurchase(id);
}

/* Record what the pharmacy paid the supplier so far. */
async function updatePayment(id, input, user, ip) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT id, total, paid_amount, payment_status FROM purchases WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw new ApiError(404, 'Purchase not found.', 'not_found');
    const total = money(rows[0].total);
    const paid = input.paid_amount === undefined ? money(rows[0].paid_amount) : money(numberOr(input.paid_amount, 0));
    if (paid < 0 || paid > total) {
      throw new ApiError(400, 'The paid amount must be between 0 and the purchase total.', 'bad_request');
    }
    const status = paid <= 0 ? 'unpaid' : paid >= total ? 'paid' : 'partial';
    await conn.query(
      'UPDATE purchases SET paid_amount = ?, payment_status = ?, payment_method = ? WHERE id = ?',
      [paid, status, input.payment_method ? String(input.payment_method).slice(0, 30) : null, id]
    );
    await audit(conn, {
      userId: user.id,
      action: 'purchase.payment',
      entity: 'purchases',
      entityId: Number(id),
      oldValues: { paid_amount: rows[0].paid_amount, payment_status: rows[0].payment_status },
      newValues: { paid_amount: paid, payment_status: status },
      ip,
    });
  });
  return getPurchase(id);
}

async function listPurchases(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  if (query.from) {
    where.push('DATE(p.order_date) >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('DATE(p.order_date) <= ?');
    params.push(query.to);
  }
  if (query.supplier_id) {
    where.push('p.supplier_id = ?');
    params.push(query.supplier_id);
  }
  if (query.status && ['draft', 'ordered', 'received', 'cancelled'].includes(query.status)) {
    where.push('p.status = ?');
    params.push(query.status);
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(p.po_number LIKE ? OR p.supplier_invoice_no LIKE ? OR s.name LIKE ?)');
    params.push(term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${whereSql}`,
    params
  );
  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT p.id, p.po_number, p.supplier_invoice_no, p.status, p.order_date, p.received_date,
            p.subtotal, p.discount, p.total, p.payment_status, p.paid_amount,
            s.name AS supplier_name, u.full_name AS created_by_name,
            (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     FROM purchases p
     JOIN suppliers s ON s.id = p.supplier_id
     LEFT JOIN users u ON u.id = p.created_by
     ${whereSql} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  const [summaryRows] = await pool.query(
    `SELECT COUNT(*) AS purchase_count,
            COALESCE(SUM(CASE WHEN p.status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_count,
            COALESCE(SUM(CASE WHEN p.status = 'received' THEN p.total ELSE 0 END), 0) AS total_cost,
            COALESCE(SUM(CASE WHEN p.status <> 'cancelled' THEN p.total - p.paid_amount ELSE 0 END), 0) AS unpaid_total
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${whereSql}`,
    params
  );

  const result = pageResult(rows, countRows[0].total, page);
  result.summary = {
    purchase_count: Number(summaryRows[0].purchase_count),
    draft_count: Number(summaryRows[0].draft_count),
    total_cost: money(summaryRows[0].total_cost),
    unpaid_total: money(summaryRows[0].unpaid_total),
  };
  return result;
}

async function getPurchase(id) {
  const [rows] = await pool.query(
    `SELECT p.id, p.po_number, p.supplier_invoice_no, p.status, p.order_date, p.received_date,
            p.subtotal, p.discount, p.total, p.payment_status, p.paid_amount, p.payment_method,
            p.notes, p.created_at,
            s.id AS supplier_id, s.name AS supplier_name, s.phone AS supplier_phone,
            u.full_name AS created_by_name
     FROM purchases p
     JOIN suppliers s ON s.id = p.supplier_id
     LEFT JOIN users u ON u.id = p.created_by
     WHERE p.id = ?`,
    [id]
  );
  if (rows.length === 0) throw new ApiError(404, 'Purchase not found.', 'not_found');

  const [items] = await pool.query(
    `SELECT pi.id, pi.medicine_id, m.name AS medicine_name, m.code AS medicine_code,
            pi.batch_number, pi.manufacture_date, pi.expiry_date, pi.quantity_ordered,
            pi.quantity_received, pi.purchase_price, pi.selling_price
     FROM purchase_items pi JOIN medicines m ON m.id = pi.medicine_id
     WHERE pi.purchase_id = ? ORDER BY pi.id ASC`,
    [id]
  );

  return { ...rows[0], items };
}

async function pendingPurchases(limit = 50) {
  const [rows] = await pool.query(
    `SELECT p.id, p.po_number, p.status, p.order_date, p.total, s.name AS supplier_name,
            (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.status IN ('draft', 'ordered')
     ORDER BY p.id DESC LIMIT ?`,
    [limit]
  );
  return rows;
}

module.exports = {
  createPurchase,
  receivePurchase,
  updatePayment,
  listPurchases,
  getPurchase,
  pendingPurchases,
};
