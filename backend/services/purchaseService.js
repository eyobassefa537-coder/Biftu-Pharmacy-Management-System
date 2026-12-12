/*
 * Purchases from suppliers.
 *
 * A received purchase adds batches and stock movements in one transaction.
 * The supplier invoice number is kept for the paper record.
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

  let purchaseId;
  try {
    purchaseId = await withTransaction(async (conn) => {
    const [suppliers] = await conn.query('SELECT id, name FROM suppliers WHERE id = ?', [input.supplier_id]);
    if (suppliers.length === 0) throw new ApiError(404, 'Supplier not found.', 'not_found');

    const cleanItems = items.map((item, index) => {
      const medicineId = Number(item.medicine_id);
      const quantity = Math.trunc(numberOr(item.quantity, 0));
      if (!medicineId) throw new ApiError(400, `Item ${index + 1}: choose a medicine.`, 'bad_request');
      if (quantity <= 0) throw new ApiError(400, `Item ${index + 1}: the quantity must be 1 or more.`, 'bad_request');
      if (!item.expiry_date) throw new ApiError(400, `Item ${index + 1}: give the expiry date.`, 'bad_request');
      return {
        medicine_id: medicineId,
        batch_number: String(item.batch_number || `PO-${Date.now()}-${index + 1}`).slice(0, 60),
        manufacture_date: item.manufacture_date || null,
        expiry_date: item.expiry_date,
        quantity,
        purchase_price: money(item.purchase_price),
        selling_price: money(item.selling_price),
      };
    });

    const subtotal = money(cleanItems.reduce((sum, i) => sum + i.purchase_price * i.quantity, 0));
    const discount = money(Math.min(Math.max(0, numberOr(input.discount, 0)), subtotal));
    const total = money(subtotal - discount);
    const poNumber = reference('PO');
    const orderDate = input.order_date || new Date().toISOString().slice(0, 10);

    const [purchaseResult] = await conn.query(
      `INSERT INTO purchases
        (po_number, client_reference, supplier_id, supplier_invoice_no, status, order_date,
         received_date, subtotal, discount, total, notes, created_by)
       VALUES (?, ?, ?, ?, 'received', ?, CURDATE(), ?, ?, ?, ?, ?)`,
      [
        poNumber,
        clientReference,
        input.supplier_id,
        input.supplier_invoice_no ? String(input.supplier_invoice_no).slice(0, 80) : null,
        orderDate,
        subtotal,
        discount,
        total,
        input.notes ? String(input.notes).slice(0, 500) : null,
        user.id,
      ]
    );
    const id = purchaseResult.insertId;

    for (const item of cleanItems) {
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
          item.quantity,
          item.purchase_price,
          item.selling_price,
        ]
      );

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
            `Item ${item.medicine_id}: batch ${item.batch_number} already exists with expiry ${dayText(batch.expiry_date)}. Use a new batch number.`,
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
            input.supplier_id,
            id,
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
          id,
          user.id,
        ]
      );

      /* The catalog price is not changed here. A new price belongs to this
         batch and is changed on the medicine form by an authorized user. */
    }

    await audit(conn, {
      userId: user.id,
      action: 'purchase.receive',
      entity: 'purchases',
      entityId: id,
      newValues: { po_number: poNumber, total, items: cleanItems.length },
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
            p.subtotal, p.discount, p.total, s.name AS supplier_name, u.full_name AS created_by_name,
            (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     FROM purchases p
     JOIN suppliers s ON s.id = p.supplier_id
     LEFT JOIN users u ON u.id = p.created_by
     ${whereSql} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  const [summaryRows] = await pool.query(
    `SELECT COUNT(*) AS purchase_count, COALESCE(SUM(p.total), 0) AS total_cost
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${whereSql}`,
    params
  );

  const result = pageResult(rows, countRows[0].total, page);
  result.summary = summaryRows[0];
  return result;
}

async function getPurchase(id) {
  const [rows] = await pool.query(
    `SELECT p.id, p.po_number, p.supplier_invoice_no, p.status, p.order_date, p.received_date,
            p.subtotal, p.discount, p.total, p.notes, p.created_at,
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

module.exports = { createPurchase, listPurchases, getPurchase };
