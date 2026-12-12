/*
 * Sales returns and refunds.
 *
 * A return is one database transaction:
 *   - the sale line is locked, so two staff cannot return the same unit,
 *   - the returned quantity is checked against what is still left,
 *   - a sellable unit goes back into its own batch and a stock movement row
 *     records the change; a damaged, expired or quarantined unit does not,
 *   - the refund row, the return row and the sale status change together.
 * If one step fails, nothing is written.
 *
 * The browser sends one client_reference per return form. The unique key on
 * returns.client_reference stops a second submit from refunding twice.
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
const { usableStock } = require('./inventoryService');

const REFUND_METHODS = ['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card', 'none'];
const CONDITIONS = ['sellable', 'quarantine', 'damaged'];

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

function text(value, max) {
  if (value === undefined || value === null) return null;
  const out = String(value).trim();
  return out ? out.slice(0, max) : null;
}

/* One return with its lines and its refund rows. */
async function returnWithItems(conn, returnId) {
  const [rows] = await conn.query(
    `SELECT r.id, r.return_no, r.client_reference, r.sale_id, r.reason, r.status,
            r.refund_amount, r.refund_method, r.refund_reference, r.created_at,
            s.receipt_no, s.total AS sale_total, s.status AS sale_status,
            cu.full_name AS created_by_name, au.full_name AS approved_by_name
     FROM returns r
     JOIN sales s ON s.id = r.sale_id
     LEFT JOIN users cu ON cu.id = r.created_by
     LEFT JOIN users au ON au.id = r.approved_by
     WHERE r.id = ?`,
    [returnId]
  );
  if (rows.length === 0) return null;

  const [items] = await conn.query(
    `SELECT ri.id, ri.sale_item_id, ri.medicine_id, ri.batch_id, ri.quantity,
            ri.unit_price, ri.item_condition, ri.restocked,
            si.medicine_name, si.unit, b.batch_number, b.expiry_date
     FROM return_items ri
     LEFT JOIN sale_items si ON si.id = ri.sale_item_id
     LEFT JOIN medicine_batches b ON b.id = ri.batch_id
     WHERE ri.return_id = ? ORDER BY ri.id ASC`,
    [returnId]
  );
  const [refunds] = await conn.query(
    'SELECT method, amount, reference, refunded_at FROM refunds WHERE return_id = ? ORDER BY id ASC',
    [returnId]
  );

  return { ...rows[0], items, refunds };
}

async function findByClientReference(clientReference) {
  const [rows] = await pool.query('SELECT id FROM returns WHERE client_reference = ?', [clientReference]);
  if (rows.length === 0) return null;
  return returnWithItems(pool, rows[0].id);
}

/* The original sale, its lines and how much of each line is still returnable. */
async function saleForReturn(saleId) {
  const [sales] = await pool.query(
    `SELECT s.id, s.receipt_no, s.status, s.payment_status, s.subtotal, s.discount, s.total,
            s.created_at, u.full_name AS staff_name
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id
     WHERE s.id = ?`,
    [saleId]
  );
  if (sales.length === 0) throw new ApiError(404, 'Sale not found.', 'not_found');
  const sale = sales[0];

  const [items] = await pool.query(
    `SELECT si.id, si.medicine_id, si.batch_id, si.medicine_name, si.unit, si.unit_price,
            si.quantity, si.subtotal, b.batch_number, b.expiry_date,
            CASE WHEN si.batch_id IS NOT NULL AND b.status = 'active' AND b.expiry_date >= CURDATE()
                 THEN 1 ELSE 0 END AS can_restock,
            COALESCE((
              SELECT SUM(ri.quantity) FROM return_items ri
              JOIN returns r ON r.id = ri.return_id
              WHERE ri.sale_item_id = si.id AND r.status = 'completed'
            ), 0) AS returned_quantity
     FROM sale_items si
     LEFT JOIN medicine_batches b ON b.id = si.batch_id
     WHERE si.sale_id = ? ORDER BY si.id ASC`,
    [saleId]
  );

  const [previous] = await pool.query(
    `SELECT id, return_no, refund_amount, refund_method, status, created_at
     FROM returns WHERE sale_id = ? ORDER BY id DESC`,
    [saleId]
  );

  /* A discount is shared over the lines. A line is refunded at the price the
     customer really paid, so the parts never add up to more than the sale. */
  const factor = Number(sale.subtotal) > 0 ? Number(sale.total) / Number(sale.subtotal) : 1;

  const lines = items.map((item) => {
    const returned = Number(item.returned_quantity) || 0;
    const remaining = Math.max(0, Number(item.quantity) - returned);
    return {
      ...item,
      returned_quantity: returned,
      remaining_quantity: remaining,
      can_restock: Boolean(item.can_restock),
      refund_value: money(Number(item.unit_price) * remaining * factor),
    };
  });

  return {
    sale: {
      ...sale,
      refunded_amount: money(
        previous.filter((r) => r.status === 'completed').reduce((sum, r) => sum + Number(r.refund_amount), 0)
      ),
      refund_factor: Number(factor.toFixed(4)),
      can_refund: sale.status !== 'cancelled' && sale.payment_status === 'paid',
    },
    items: lines,
    returns: previous,
  };
}

async function listReturns(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  const term = likeTerm(query.q);
  if (term) {
    where.push('(r.return_no LIKE ? OR s.receipt_no LIKE ?)');
    params.push(term, term);
  }
  if (query.from) {
    where.push('DATE(r.created_at) >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('DATE(r.created_at) <= ?');
    params.push(query.to);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM returns r JOIN sales s ON s.id = r.sale_id ${whereSql}`,
    params
  );

  /* Clamp the page: a shorter list never shows an empty page. */
  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT r.id, r.return_no, r.sale_id, s.receipt_no, r.reason, r.status,
            r.refund_amount, r.refund_method, r.created_at,
            u.full_name AS staff_name,
            (SELECT COUNT(*) FROM return_items ri WHERE ri.return_id = r.id) AS line_count,
            (SELECT COALESCE(SUM(ri.quantity), 0) FROM return_items ri WHERE ri.return_id = r.id) AS quantity
     FROM returns r
     JOIN sales s ON s.id = r.sale_id
     LEFT JOIN users u ON u.id = r.created_by
     ${whereSql} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  return pageResult(rows, countRows[0].total, page);
}

async function getReturn(id) {
  const data = await returnWithItems(pool, id);
  if (!data) throw new ApiError(404, 'Return not found.', 'not_found');
  return data;
}

async function createReturn(input, user, ip) {
  /* One stable reference per return form. The server makes one only to keep
     an older client working; it cannot stop a second submit. */
  const given = input.client_reference ? String(input.client_reference).trim().slice(0, 64) : '';
  const clientReference = given || `srv-${crypto.randomUUID()}`;

  const existing = await findByClientReference(clientReference);
  if (existing) return { return: existing, duplicate: true };

  const saleId = Number(input.sale_id);
  if (!saleId) throw new ApiError(400, 'Choose the sale to return.', 'bad_request');

  const reason = text(input.reason, 255);
  if (!reason || reason.length < 5) {
    throw new ApiError(400, 'Give the reason for the return. Use at least 5 characters.', 'bad_request');
  }

  const method = REFUND_METHODS.includes(input.refund_method) ? input.refund_method : 'cash';

  const wanted = new Map();
  for (const item of input.items || []) {
    const saleItemId = Number(item.sale_item_id);
    const quantity = Math.trunc(Number(item.quantity));
    const condition = CONDITIONS.includes(item.condition) ? item.condition : 'quarantine';
    if (!saleItemId || !Number.isFinite(quantity) || quantity <= 0) {
      throw new ApiError(400, 'Each return line needs an item and a quantity of 1 or more.', 'bad_request');
    }
    if (wanted.has(saleItemId)) {
      throw new ApiError(400, 'The same sale line is in the return twice.', 'bad_request');
    }
    wanted.set(saleItemId, { quantity, condition });
  }
  if (wanted.size === 0) throw new ApiError(400, 'Choose at least one item to return.', 'bad_request');

  let created;
  try {
    created = await withTransaction(async (conn) => {
      const [sales] = await conn.query(
        `SELECT id, receipt_no, status, payment_status, subtotal, discount, total
         FROM sales WHERE id = ? FOR UPDATE`,
        [saleId]
      );
      if (sales.length === 0) throw new ApiError(404, 'Sale not found.', 'not_found');

      const sale = sales[0];
      if (sale.status === 'cancelled') {
        throw new ApiError(409, 'A cancelled sale cannot take a return.', 'invalid_sale');
      }
      if (sale.payment_status !== 'paid') {
        throw new ApiError(409, 'Only a paid sale can be refunded.', 'invalid_sale');
      }

      const ids = [...wanted.keys()];
      const [saleItems] = await conn.query(
        `SELECT id, medicine_id, batch_id, medicine_name, unit, unit_price, quantity
         FROM sale_items WHERE sale_id = ? AND id IN (?) FOR UPDATE`,
        [saleId, ids]
      );
      if (saleItems.length !== ids.length) {
        throw new ApiError(400, 'A return line does not belong to this sale.', 'bad_request');
      }

      const [returnedRows] = await conn.query(
        `SELECT ri.sale_item_id, COALESCE(SUM(ri.quantity), 0) AS returned
         FROM return_items ri
         JOIN returns r ON r.id = ri.return_id
         WHERE r.sale_id = ? AND r.status = 'completed' AND ri.sale_item_id IN (?)
         GROUP BY ri.sale_item_id`,
        [saleId, ids]
      );
      const alreadyReturned = new Map(returnedRows.map((row) => [row.sale_item_id, Number(row.returned)]));

      const factor = Number(sale.subtotal) > 0 ? Number(sale.total) / Number(sale.subtotal) : 1;

      const lines = [];
      let refundAmount = 0;
      for (const item of saleItems) {
        const want = wanted.get(item.id);
        const already = alreadyReturned.get(item.id) || 0;
        const remaining = Number(item.quantity) - already;

        if (remaining <= 0) {
          throw new ApiError(
            409,
            `${item.medicine_name} was already fully returned.`,
            'invalid_return_quantity'
          );
        }
        if (want.quantity > remaining) {
          throw new ApiError(
            409,
            `Only ${remaining} of ${item.medicine_name} can still be returned.`,
            'invalid_return_quantity'
          );
        }

        const refund = money(Number(item.unit_price) * want.quantity * factor);
        refundAmount += refund;
        lines.push({ ...item, want_quantity: want.quantity, condition: want.condition, refund });
      }

      refundAmount = money(refundAmount);
      if (method === 'none') refundAmount = 0;

      /* The money returned over all returns never goes above the sale total. */
      const [refundedRows] = await conn.query(
        `SELECT COALESCE(SUM(refund_amount), 0) AS refunded
         FROM returns WHERE sale_id = ? AND status = 'completed'`,
        [saleId]
      );
      const refundedSoFar = Number(refundedRows[0].refunded) || 0;
      const maxRefund = money(Number(sale.total) - refundedSoFar);
      if (refundAmount > maxRefund) refundAmount = money(maxRefund);

      const refundReference = text(input.refund_reference, 80);
      const returnNo = reference('RT');

      const [result] = await conn.query(
        `INSERT INTO returns
          (return_no, client_reference, sale_id, reason, status, refund_amount,
           refund_method, refund_reference, approved_by, created_by)
         VALUES (?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?)`,
        [returnNo, clientReference, saleId, reason, refundAmount, method, refundReference, user.id, user.id]
      );
      const returnId = result.insertId;

      for (const line of lines) {
        let condition = line.condition;
        let restocked = 0;

        /* Only a sellable unit from a live batch goes back on the shelf. */
        if (condition === 'sellable' && line.batch_id) {
          const [batches] = await conn.query(
            `SELECT id, status, expiry_date, (expiry_date >= CURDATE()) AS not_expired
             FROM medicine_batches
             WHERE id = ? AND medicine_id = ? FOR UPDATE`,
            [line.batch_id, line.medicine_id]
          );
          const batch = batches[0];
          const usable = Boolean(batch) && batch.status === 'active' && Number(batch.not_expired) === 1;

          if (usable) {
            const before = await usableStock(conn, line.medicine_id);
            await conn.query(
              'UPDATE medicine_batches SET quantity_available = quantity_available + ? WHERE id = ?',
              [line.want_quantity, batch.id]
            );
            restocked = 1;
            await conn.query(
              `INSERT INTO stock_movements
                (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
                 reason, reference_type, reference_id, user_id)
               VALUES (?, ?, 'return', ?, ?, ?, ?, 'return', ?, ?)`,
              [
                line.medicine_id,
                batch.id,
                line.want_quantity,
                before,
                before + line.want_quantity,
                `Return ${returnNo}`,
                returnId,
                user.id,
              ]
            );
          } else {
            /* The batch expired after the sale, or it is no longer active. */
            condition = 'quarantine';
          }
        } else if (condition === 'sellable' && !line.batch_id) {
          condition = 'quarantine';
        }

        await conn.query(
          `INSERT INTO return_items
            (return_id, sale_item_id, medicine_id, batch_id, quantity, unit_price,
             item_condition, restocked)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            returnId,
            line.id,
            line.medicine_id,
            line.batch_id,
            line.want_quantity,
            line.unit_price,
            condition,
            restocked,
          ]
        );
      }

      if (refundAmount > 0) {
        await conn.query(
          `INSERT INTO refunds (return_id, sale_id, method, amount, reference, refunded_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [returnId, saleId, method === 'none' ? 'cash' : method, refundAmount, refundReference, user.id]
        );
      }

      /* Close the sale only when every unit of every line came back. */
      const [soldRows] = await conn.query(
        'SELECT COALESCE(SUM(quantity), 0) AS sold FROM sale_items WHERE sale_id = ?',
        [saleId]
      );
      const [allReturnedRows] = await conn.query(
        `SELECT COALESCE(SUM(ri.quantity), 0) AS returned
         FROM return_items ri JOIN returns r ON r.id = ri.return_id
         WHERE r.sale_id = ? AND r.status = 'completed'`,
        [saleId]
      );
      const fullyReturned = Number(allReturnedRows[0].returned) >= Number(soldRows[0].sold);

      await conn.query('UPDATE sales SET status = ?, payment_status = ? WHERE id = ?', [
        fullyReturned ? 'returned' : sale.status,
        fullyReturned ? 'refunded' : sale.payment_status,
        saleId,
      ]);

      await audit(conn, {
        userId: user.id,
        action: 'return.create',
        entity: 'returns',
        entityId: returnId,
        newValues: { return_no: returnNo, sale_receipt: sale.receipt_no, refund_amount: refundAmount, lines: lines.length },
        ip,
      });

      return { returnId, fullyReturned };
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      const existingReturn = await findByClientReference(clientReference);
      if (existingReturn) return { return: existingReturn, duplicate: true };
    }
    throw err;
  }

  const data = await returnWithItems(pool, created.returnId);
  return { return: data, duplicate: false, sale_fully_returned: created.fullyReturned };
}

module.exports = {
  listReturns,
  getReturn,
  saleForReturn,
  createReturn,
  returnWithItems,
};
