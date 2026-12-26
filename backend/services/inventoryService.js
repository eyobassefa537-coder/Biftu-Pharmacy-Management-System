/*
 * Stock: batches, movements, adjustments and alerts.
 * Stock never goes below zero. Every change writes one stock_movements row.
 */
const { pool } = require('../config/db');
const { pageParams, clampPager, likeTerm, pageResult, withTransaction, audit } = require('../utils/query');
const { ApiError } = require('../utils/errors');

const MOVEMENT_TYPES = ['purchase', 'sale', 'return', 'adjustment', 'disposal'];

function numberOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/* A date from MySQL as YYYY-MM-DD text. */
function dayText(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function text(value, max) {
  if (value === undefined || value === null) return null;
  const out = String(value).trim();
  return out ? out.slice(0, max) : null;
}

/* A stock change that was already saved with the same offline reference.
   The retry gets the first answer and changes no stock again. */
async function movementByReference(connOrPool, clientReference, kind) {
  if (!clientReference) return null;
  const [rows] = await connOrPool.query(
    `SELECT sm.id, sm.medicine_id, m.name AS medicine_name, m.min_stock_level,
            sm.batch_id, sm.quantity_change, sm.quantity_before, sm.quantity_after
     FROM stock_movements sm
     JOIN medicines m ON m.id = sm.medicine_id
     WHERE sm.client_reference = ?`,
    [clientReference]
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  const after = Number(row.quantity_after);
  const min = Number(row.min_stock_level) || 0;
  if (kind === 'stockIn') {
    return {
      medicine_id: row.medicine_id,
      medicine_name: row.medicine_name,
      batch_id: row.batch_id,
      quantity: Number(row.quantity_change),
      previous_stock: Number(row.quantity_before),
      remaining_stock: after,
      stock_status: after <= 0 ? 'out_of_stock' : 'in_stock',
      duplicate: true,
    };
  }
  return {
    medicine_id: row.medicine_id,
    medicine_name: row.medicine_name,
    quantity_change: Number(row.quantity_change),
    previous_stock: Number(row.quantity_before),
    remaining_stock: after,
    batch_id: row.batch_id,
    stock_status: after <= 0 ? 'out_of_stock' : after <= min ? 'low_stock' : 'in_stock',
    duplicate: true,
  };
}

/* Total usable stock of one medicine, inside the current transaction. */
async function usableStock(conn, medicineId) {
  const [rows] = await conn.query(
    `SELECT COALESCE(SUM(quantity_available), 0) AS total
     FROM medicine_batches
     WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()`,
    [medicineId]
  );
  return Number(rows[0].total) || 0;
}

async function movements(query = {}) {
  const pager = pageParams(query, 25, 200);
  const where = [];
  const params = [];

  if (query.medicine_id) {
    where.push('sm.medicine_id = ?');
    params.push(query.medicine_id);
  }
  if (query.type && MOVEMENT_TYPES.includes(query.type)) {
    where.push('sm.type = ?');
    params.push(query.type);
  }
  if (query.from) {
    where.push('DATE(sm.created_at) >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('DATE(sm.created_at) <= ?');
    params.push(query.to);
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(m.name LIKE ? OR m.code LIKE ?)');
    params.push(term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id ${whereSql}`,
    params
  );
  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT sm.id, sm.medicine_id, m.name AS medicine_name, m.code AS medicine_code,
            m.unit, sm.batch_id, b.batch_number, sm.type, sm.quantity_change,
            sm.quantity_before, sm.quantity_after, sm.reason, sm.reference_type,
            sm.reference_id, sm.created_at,
            u.full_name AS staff_name,
            CASE WHEN sm.reference_type = 'sale' THEN s.receipt_no
                 WHEN sm.reference_type = 'purchase' THEN p.po_number
                 ELSE NULL END AS reference_no
     FROM stock_movements sm
     JOIN medicines m ON m.id = sm.medicine_id
     LEFT JOIN medicine_batches b ON b.id = sm.batch_id
     LEFT JOIN users u ON u.id = sm.user_id
     LEFT JOIN sales s ON sm.reference_type = 'sale' AND s.id = sm.reference_id
     LEFT JOIN purchases p ON sm.reference_type = 'purchase' AND p.id = sm.reference_id
     ${whereSql}
     ORDER BY sm.id DESC
     LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  return pageResult(
    rows.map((row) => ({ ...row, quantity_change: Number(row.quantity_change) })),
    countRows[0].total,
    page
  );
}

/* Stock that arrives without a purchase invoice (a transfer, a gift, a
   correction from a stock count that found more). */
async function stockIn(input, user, ip) {
  const medicineId = Number(input.medicine_id);
  const quantity = Math.trunc(numberOr(input.quantity, 0));
  const expiryDate = input.expiry_date;
  const batchNumber = text(input.batch_number, 60) || `IN-${Date.now()}`;
  const clientReference = text(input.client_reference, 64);

  if (!medicineId) throw new ApiError(400, 'Choose a medicine.', 'bad_request');
  if (quantity <= 0) throw new ApiError(400, 'The quantity must be 1 or more.', 'bad_request');
  if (!expiryDate) throw new ApiError(400, 'Give the expiry date.', 'bad_request');

  try {
    return await withTransaction(async (conn) => {
      if (clientReference) {
        const existing = await movementByReference(conn, clientReference, 'stockIn');
        if (existing) return existing;
      }
      const [meds] = await conn.query('SELECT id, name, unit, purchase_cost, selling_price FROM medicines WHERE id = ?', [
        medicineId,
      ]);
    if (meds.length === 0) throw new ApiError(404, 'Medicine not found.', 'not_found');

    const before = await usableStock(conn, medicineId);

    const price = numberOr(input.purchase_price, meds[0].purchase_cost);
    const sellPrice = numberOr(input.selling_price, meds[0].selling_price);

    /* The same batch number means the same box. A different expiry date is a
       different box, so it is refused instead of being merged silently. */
    const [existingBatches] = await conn.query(
      'SELECT id, expiry_date FROM medicine_batches WHERE medicine_id = ? AND batch_number = ? FOR UPDATE',
      [medicineId, batchNumber]
    );

    let batchId;
    if (existingBatches.length > 0) {
      const batch = existingBatches[0];
      if (dayText(batch.expiry_date) !== dayText(expiryDate)) {
        throw new ApiError(
          409,
          `Batch ${batchNumber} already exists for this medicine with expiry ${dayText(batch.expiry_date)}. Use a new batch number.`,
          'batch_expiry_conflict'
        );
      }
      await conn.query(
        `UPDATE medicine_batches
         SET quantity_received = quantity_received + ?, quantity_available = quantity_available + ?,
             purchase_price = ?, selling_price = ?
         WHERE id = ?`,
        [quantity, quantity, price, sellPrice, batch.id]
      );
      batchId = batch.id;
    } else {
      const [batch] = await conn.query(
        `INSERT INTO medicine_batches
          (medicine_id, batch_number, supplier_id, manufacture_date, expiry_date,
           quantity_received, quantity_available, purchase_price, selling_price, status, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW())`,
        [
          medicineId,
          batchNumber,
          input.supplier_id || null,
          input.manufacture_date || null,
          expiryDate,
          quantity,
          quantity,
          price,
          sellPrice,
        ]
      );
      batchId = batch.insertId;
    }

    const after = before + quantity;

    await conn.query(
      `INSERT INTO stock_movements
        (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
         reason, reference_type, reference_id, user_id, client_reference)
       VALUES (?, ?, 'purchase', ?, ?, ?, ?, 'stock_in', ?, ?, ?)`,
      [
        medicineId,
        batchId,
        quantity,
        before,
        after,
        text(input.reason, 255) || 'Stock received',
        batchId,
        user.id,
        clientReference,
      ]
    );

    await audit(conn, {
      userId: user.id,
      action: 'stock.in',
      entity: 'medicines',
      entityId: medicineId,
      newValues: { quantity, before, after, batch_number: batchNumber, expiry_date: expiryDate },
      ip,
    });

    return {
      medicine_id: medicineId,
      medicine_name: meds[0].name,
      batch_id: batchId,
      quantity,
      previous_stock: before,
      remaining_stock: after,
      stock_status: after <= 0 ? 'out_of_stock' : 'in_stock',
    };
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY' && clientReference) {
      const existing = await movementByReference(pool, clientReference, 'stockIn');
      if (existing) return existing;
    }
    throw err;
  }
}

/* A manual correction. A reason is required, and stock cannot go below zero. */
async function adjust(input, user, ip) {
  const medicineId = Number(input.medicine_id);
  const change = Math.trunc(numberOr(input.quantity_change, 0));
  const reason = text(input.reason, 255);
  const clientReference = text(input.client_reference, 64);

  if (!medicineId) throw new ApiError(400, 'Choose a medicine.', 'bad_request');
  if (!change) throw new ApiError(400, 'The quantity change cannot be zero.', 'bad_request');
  if (!reason || reason.length < 5) {
    throw new ApiError(400, 'Give a reason for the adjustment.', 'bad_request');
  }

  try {
    return await withTransaction(async (conn) => {
      if (clientReference) {
        const existing = await movementByReference(conn, clientReference, 'adjust');
        if (existing) return existing;
      }
      const [meds] = await conn.query(
      'SELECT id, name, min_stock_level FROM medicines WHERE id = ? FOR UPDATE',
      [medicineId]
    );
    if (meds.length === 0) throw new ApiError(404, 'Medicine not found.', 'not_found');

    const before = await usableStock(conn, medicineId);
    const after = before + change;
    if (after < 0) {
      throw new ApiError(
        409,
        `The stock cannot go below zero. Available: ${before}.`,
        'insufficient_stock'
      );
    }

    let batchId = input.batch_id ? Number(input.batch_id) : null;

    if (change > 0) {
      if (!batchId) {
        const expiry = input.expiry_date;
        if (!expiry) throw new ApiError(400, 'Give the expiry date for added stock.', 'bad_request');
        const [batch] = await conn.query(
          `INSERT INTO medicine_batches
            (medicine_id, batch_number, expiry_date, quantity_received, quantity_available,
             purchase_price, selling_price, status, received_at)
           VALUES (?, ?, ?, ?, ?, 0, 0, 'active', NOW())`,
          [medicineId, text(input.batch_number, 60) || `ADJ-${Date.now()}`, expiry, change, change]
        );
        batchId = batch.insertId;
      } else {
        const [res] = await conn.query(
          `UPDATE medicine_batches
           SET quantity_available = quantity_available + ?, quantity_received = quantity_received + ?
           WHERE id = ? AND medicine_id = ?`,
          [change, change, batchId, medicineId]
        );
        if (res.affectedRows === 0) throw new ApiError(404, 'Batch not found for this medicine.', 'not_found');
      }
    } else {
      let toRemove = -change;
      if (batchId) {
        const [res] = await conn.query(
          'UPDATE medicine_batches SET quantity_available = quantity_available - ? WHERE id = ? AND medicine_id = ? AND quantity_available >= ?',
          [toRemove, batchId, medicineId, toRemove]
        );
        if (res.affectedRows === 0) {
          throw new ApiError(409, 'That batch does not have enough stock.', 'insufficient_stock');
        }
      } else {
        const [batches] = await conn.query(
          `SELECT id, quantity_available FROM medicine_batches
           WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()
             AND quantity_available > 0
           ORDER BY expiry_date ASC, id ASC FOR UPDATE`,
          [medicineId]
        );
        for (const row of batches) {
          if (toRemove <= 0) break;
          const take = Math.min(Number(row.quantity_available), toRemove);
          await conn.query('UPDATE medicine_batches SET quantity_available = quantity_available - ? WHERE id = ?', [
            take,
            row.id,
          ]);
          toRemove -= take;
          batchId = batchId || row.id;
        }
        if (toRemove > 0) {
          throw new ApiError(409, `The stock cannot go below zero. Available: ${before}.`, 'insufficient_stock');
        }
      }
    }

    await conn.query(
      `INSERT INTO stock_movements
        (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
         reason, reference_type, reference_id, user_id, client_reference)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'adjustment', NULL, ?, ?)`,
      [medicineId, batchId, change < 0 ? 'disposal' : 'adjustment', change, before, after, reason, user.id, clientReference]
    );

    await audit(conn, {
      userId: user.id,
      action: 'stock.adjust',
      entity: 'medicines',
      entityId: medicineId,
      oldValues: { quantity: before },
      newValues: { quantity: after, change, reason },
      ip,
    });

    return {
      medicine_id: medicineId,
      medicine_name: meds[0].name,
      quantity_change: change,
      previous_stock: before,
      remaining_stock: after,
      batch_id: batchId,
      stock_status:
        after <= 0 ? 'out_of_stock' : after <= Number(meds[0].min_stock_level) ? 'low_stock' : 'in_stock',
    };
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY' && clientReference) {
      const existing = await movementByReference(pool, clientReference, 'adjust');
      if (existing) return existing;
    }
    throw err;
  }
}

async function alertSettings() {
  const [rows] = await pool.query('SELECT expiry_alert_days FROM pharmacy_settings WHERE id = 1');
  return { expiryAlertDays: rows.length ? Number(rows[0].expiry_alert_days) : 90 };
}

/* Everything the dashboard needs to warn staff. It is computed from the
   current rows, so no manual stock edit is needed to make it appear. */
async function alerts() {
  const { expiryAlertDays } = await alertSettings();

  const [lowStock] = await pool.query(
    `SELECT m.id, m.code, m.name, m.unit, m.min_stock_level,
            COALESCE(st.qty, 0) AS quantity
     FROM medicines m
     LEFT JOIN (
       SELECT medicine_id, SUM(quantity_available) AS qty
       FROM medicine_batches
       WHERE status = 'active' AND expiry_date >= CURDATE()
       GROUP BY medicine_id
     ) st ON st.medicine_id = m.id
     WHERE m.is_active = 1
       AND COALESCE(st.qty, 0) > 0
       AND COALESCE(st.qty, 0) <= m.min_stock_level
     ORDER BY quantity ASC, m.name ASC`
  );

  const [outOfStock] = await pool.query(
    `SELECT m.id, m.code, m.name, m.unit, m.min_stock_level,
            COALESCE(st.qty, 0) AS quantity
     FROM medicines m
     LEFT JOIN (
       SELECT medicine_id, SUM(quantity_available) AS qty
       FROM medicine_batches
       WHERE status = 'active' AND expiry_date >= CURDATE()
       GROUP BY medicine_id
     ) st ON st.medicine_id = m.id
     WHERE m.is_active = 1 AND COALESCE(st.qty, 0) = 0
     ORDER BY m.name ASC`
  );

  const [expired] = await pool.query(
    `SELECT b.id AS batch_id, b.batch_number, b.expiry_date, b.quantity_available,
            m.id AS medicine_id, m.code, m.name, m.unit,
            DATEDIFF(b.expiry_date, CURDATE()) AS days_to_expiry
     FROM medicine_batches b
     JOIN medicines m ON m.id = b.medicine_id
     WHERE b.status = 'active' AND b.expiry_date < CURDATE() AND b.quantity_available > 0
     ORDER BY b.expiry_date ASC`
  );

  const [expiring] = await pool.query(
    `SELECT b.id AS batch_id, b.batch_number, b.expiry_date, b.quantity_available,
            m.id AS medicine_id, m.code, m.name, m.unit,
            DATEDIFF(b.expiry_date, CURDATE()) AS days_to_expiry
     FROM medicine_batches b
     JOIN medicines m ON m.id = b.medicine_id
     WHERE b.status = 'active' AND b.quantity_available > 0
       AND b.expiry_date >= CURDATE()
       AND b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)
     ORDER BY b.expiry_date ASC`,
    [expiryAlertDays]
  );

  return {
    expiry_alert_days: expiryAlertDays,
    counts: {
      low_stock: lowStock.length,
      out_of_stock: outOfStock.length,
      expired: expired.length,
      expiring: expiring.length,
    },
    low_stock: lowStock,
    out_of_stock: outOfStock,
    expired,
    expiring,
  };
}

async function valuation() {
  const [rows] = await pool.query(
    `SELECT c.id AS category_id, COALESCE(c.name, 'Uncategorised') AS category,
            COUNT(DISTINCT m.id) AS medicine_count,
            COALESCE(SUM(b.quantity_available), 0) AS quantity,
            COALESCE(SUM(b.quantity_available * b.purchase_price), 0) AS cost_value,
            COALESCE(SUM(b.quantity_available * COALESCE(NULLIF(b.selling_price, 0), m.selling_price)), 0) AS retail_value
     FROM medicine_batches b
     JOIN medicines m ON m.id = b.medicine_id
     LEFT JOIN categories c ON c.id = m.category_id
     WHERE b.status = 'active' AND b.expiry_date >= CURDATE()
     GROUP BY c.id, c.name
     ORDER BY category ASC`
  );

  const totals = rows.reduce(
    (sum, row) => ({
      quantity: sum.quantity + Number(row.quantity),
      cost_value: sum.cost_value + Number(row.cost_value),
      retail_value: sum.retail_value + Number(row.retail_value),
    }),
    { quantity: 0, cost_value: 0, retail_value: 0 }
  );

  return { categories: rows, totals };
}

module.exports = { movements, stockIn, adjust, alerts, valuation, usableStock };
