/*
 * Sales.
 *
 * One database transaction writes the sale, the sale lines, the batch
 * deduction, the stock movements and the payment. If any part fails,
 * nothing is written, so stock and the sale always agree.
 *
 * The browser sends one client_reference per checkout. The unique key on
 * sales.client_reference stops a second submit from deducting stock again.
 */
const crypto = require('crypto');
const { pool } = require('../config/db');
const { pageParams, clampPager, likeTerm, pageResult, withTransaction, reference, audit } = require('../utils/query');
const { ApiError } = require('../utils/errors');
const { stockStatus } = require('./medicineService');
const settingsService = require('./settingsService');

const PAYMENT_METHODS = ['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card'];

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

/* The note column is small; the route also limits it. */
function cleanNote(note) {
  const text = String(note || '').trim().slice(0, 500);
  return text || null;
}

function statusFor(remaining, minLevel) {
  const status = stockStatus(remaining, minLevel);
  if (status === 'out_of_stock') return 'Out of stock';
  if (status === 'low_stock') return 'Low stock';
  return 'In stock';
}

async function saleWithItems(connOrPool, saleId) {
  const [rows] = await connOrPool.query(
    `SELECT s.id, s.receipt_no, s.client_reference, s.channel, s.status, s.payment_status,
            s.subtotal, s.discount, s.vat_rate, s.vat_amount, s.total, s.note, s.created_at,
            s.cancelled_at, s.cancel_reason,
            u.full_name AS staff_name
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id
     WHERE s.id = ?`,
    [saleId]
  );
  if (rows.length === 0) return null;

  const [items] = await connOrPool.query(
    `SELECT si.id, si.medicine_id, si.batch_id, si.medicine_name, si.unit,
            si.unit_price, si.quantity, si.subtotal, b.batch_number
     FROM sale_items si LEFT JOIN medicine_batches b ON b.id = si.batch_id
     WHERE si.sale_id = ? ORDER BY si.id ASC`,
    [saleId]
  );
  const [payments] = await connOrPool.query(
    'SELECT method, amount, reference, paid_at FROM payments WHERE sale_id = ? ORDER BY id ASC',
    [saleId]
  );

  const sale = rows[0];
  const vatAmount = money(sale.vat_amount);
  return {
    ...sale,
    vat_rate: money(sale.vat_rate),
    vat_amount: vatAmount,
    /* The part of the total that is not VAT. The selling price includes VAT. */
    subtotal_excl_vat: money(Number(sale.subtotal) - Number(sale.discount) - vatAmount),
    items,
    payments,
  };
}

async function findByClientReference(clientReference) {
  if (!clientReference) return null;
  const [rows] = await pool.query('SELECT id FROM sales WHERE client_reference = ?', [clientReference]);
  if (rows.length === 0) return null;
  return saleWithItems(pool, rows[0].id);
}

async function createSale(input, user, ip) {
  /* The browser must send one stable reference per checkout. If an older
     client does not send one, the server makes one, so a sale row always has
     a reference. A server-made reference cannot stop a second submit. */
  const given = input.client_reference ? String(input.client_reference).trim().slice(0, 64) : '';
  const clientReference = given || `srv-${crypto.randomUUID()}`;

  const existing = await findByClientReference(clientReference);
  /* The same checkout came again. Return the first result; touch no stock. */
  if (existing) return { sale: existing, duplicate: true, stock_updates: [], low_stock_alerts: [] };

  const wanted = new Map();
  for (const item of input.items || []) {
    const id = Number(item.medicine_id);
    const qty = Math.trunc(Number(item.quantity));
    if (!id || !Number.isFinite(qty) || qty <= 0) {
      throw new ApiError(400, 'Each sale line needs a medicine and a quantity of 1 or more.', 'bad_request');
    }
    wanted.set(id, (wanted.get(id) || 0) + qty);
  }
  if (wanted.size === 0) throw new ApiError(400, 'Add at least one medicine to the sale.', 'bad_request');

  const method = PAYMENT_METHODS.includes(input.payment_method) ? input.payment_method : 'cash';

  /* The VAT rate of this sale is kept on the sale row. A later settings
     change never changes an old receipt. VAT off means a rate of 0. */
  const settings = await settingsService.receiptSettings();
  const vatRate = settings.vat_registered ? money(settings.vat_rate) : 0;
  const note = cleanNote(input.note);

  let created;
  try {
    created = await withTransaction(async (conn) => {
      const ids = [...wanted.keys()];
      const [meds] = await conn.query(
        `SELECT id, code, name, unit, selling_price, purchase_cost, min_stock_level
         FROM medicines WHERE id IN (?) AND is_active = 1 FOR UPDATE`,
        [ids]
      );
      if (meds.length !== ids.length) {
        throw new ApiError(400, 'One or more medicines are not available.', 'bad_request');
      }

      const lines = [];
      const stockUpdates = [];

      for (const med of meds) {
        const qtyNeeded = wanted.get(med.id);

        const [batches] = await conn.query(
          `SELECT id, batch_number, expiry_date, quantity_available, purchase_price
           FROM medicine_batches
           WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()
             AND quantity_available > 0
           ORDER BY expiry_date ASC, id ASC FOR UPDATE`,
          [med.id]
        );

        const available = batches.reduce((sum, b) => sum + Number(b.quantity_available), 0);
        if (available < qtyNeeded) {
          const reason =
            available === 0
              ? `${med.name} is out of stock.`
              : `Not enough stock for ${med.name}. Available: ${available}.`;
          throw new ApiError(409, reason, 'insufficient_stock');
        }

        let left = qtyNeeded;
        for (const batch of batches) {
          if (left <= 0) break;
          const take = Math.min(Number(batch.quantity_available), left);
          lines.push({
            medicine: med,
            batch_id: batch.id,
            batch_number: batch.batch_number,
            quantity: take,
            unit_price: Number(med.selling_price),
            cost_price: Number(batch.purchase_price),
            subtotal: money(Number(med.selling_price) * take),
          });
          left -= take;
        }

        stockUpdates.push({
          medicine_id: med.id,
          code: med.code,
          name: med.name,
          unit: med.unit,
          quantity_sold: qtyNeeded,
          previous_stock: available,
          remaining_stock: available - qtyNeeded,
          min_stock_level: Number(med.min_stock_level),
        });
      }

      const subtotal = money(lines.reduce((sum, line) => sum + line.subtotal, 0));
      const discount = money(Math.min(Math.max(0, Number(input.discount) || 0), subtotal));
      /* The shelf price includes VAT. The total does not change; the VAT part
         is taken out and shown on its own, so it is never counted as profit. */
      const net = money(subtotal - discount);
      const vatAmount = vatRate > 0 ? money((net * vatRate) / (100 + vatRate)) : 0;
      const total = net;

      const receiptNo = reference('RX');
      const [saleResult] = await conn.query(
        `INSERT INTO sales
          (receipt_no, client_reference, channel, staff_id, status, payment_status,
           subtotal, discount, vat_rate, vat_amount, total, note)
         VALUES (?, ?, 'pos', ?, 'completed', 'paid', ?, ?, ?, ?, ?, ?)`,
        [receiptNo, clientReference, user.id, subtotal, discount, vatRate, vatAmount, total, note]
      );
      const saleId = saleResult.insertId;

      await conn.query(
        `INSERT INTO payments (sale_id, method, amount, reference, received_by)
         VALUES (?, ?, ?, ?, ?)`,
        [saleId, method, total, input.payment_reference || null, user.id]
      );

      /* Batch deduction and the matching movement row, one by one. */
      const running = new Map(stockUpdates.map((u) => [u.medicine_id, u.previous_stock]));
      for (const line of lines) {
        const before = running.get(line.medicine.id);
        const after = before - line.quantity;
        running.set(line.medicine.id, after);

        await conn.query(
          `INSERT INTO sale_items
            (sale_id, medicine_id, batch_id, medicine_name, unit, unit_price, cost_price, quantity, subtotal)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            saleId,
            line.medicine.id,
            line.batch_id,
            line.medicine.name,
            line.medicine.unit,
            line.unit_price,
            line.cost_price,
            line.quantity,
            line.subtotal,
          ]
        );

        const [res] = await conn.query(
          `UPDATE medicine_batches
           SET quantity_available = quantity_available - ?
           WHERE id = ? AND quantity_available >= ?`,
          [line.quantity, line.batch_id, line.quantity]
        );
        if (res.affectedRows === 0) {
          throw new ApiError(409, `Stock for ${line.medicine.name} changed. Try the sale again.`, 'insufficient_stock');
        }

        await conn.query(
          `INSERT INTO stock_movements
            (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
             reason, reference_type, reference_id, user_id)
           VALUES (?, ?, 'sale', ?, ?, ?, ?, 'sale', ?, ?)`,
          [
            line.medicine.id,
            line.batch_id,
            -line.quantity,
            before,
            after,
            `Sale ${receiptNo}`,
            saleId,
            user.id,
          ]
        );
      }

      await audit(conn, {
        userId: user.id,
        action: 'sale.create',
        entity: 'sales',
        entityId: saleId,
        newValues: { receipt_no: receiptNo, total, lines: lines.length },
        ip,
      });

      return { saleId, stockUpdates };
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      const existing = await findByClientReference(clientReference);
      if (existing) return { sale: existing, duplicate: true, stock_updates: [], low_stock_alerts: [] };
    }
    throw err;
  }

  const sale = await saleWithItems(pool, created.saleId);

  const lowStockAlerts = created.stockUpdates
    .filter((u) => u.remaining_stock <= u.min_stock_level)
    .map((u) => ({
      medicine_id: u.medicine_id,
      code: u.code,
      name: u.name,
      remaining_stock: u.remaining_stock,
      min_stock_level: u.min_stock_level,
      type: u.remaining_stock === 0 ? 'out_of_stock' : 'low_stock',
    }));

  return {
    sale,
    duplicate: false,
    stock_updates: created.stockUpdates.map((u) => ({
      ...u,
      status: statusFor(u.remaining_stock, u.min_stock_level),
    })),
    low_stock_alerts: lowStockAlerts,
  };
}

async function listSales(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  if (query.from) {
    where.push('DATE(s.created_at) >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('DATE(s.created_at) <= ?');
    params.push(query.to);
  }
  if (query.status && ['completed', 'cancelled', 'returned', 'pending_review'].includes(query.status)) {
    where.push('s.status = ?');
    params.push(query.status);
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(s.receipt_no LIKE ? OR u.full_name LIKE ?)');
    params.push(term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM sales s LEFT JOIN users u ON u.id = s.staff_id ${whereSql}`,
    params
  );
  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT s.id, s.receipt_no, s.status, s.payment_status, s.subtotal, s.discount, s.total,
            s.created_at, u.full_name AS staff_name,
            (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS line_count
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id
     ${whereSql} ORDER BY s.id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  const [summaryRows] = await pool.query(
    `SELECT COUNT(*) AS sale_count,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN s.total ELSE 0 END), 0) AS gross_total,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled'
                              THEN (SELECT COALESCE(SUM(rf.amount), 0) FROM refunds rf WHERE rf.sale_id = s.id)
                              ELSE 0 END), 0) AS refund_total
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id ${whereSql}`,
    params
  );

  const summary = summaryRows[0];
  const gross = Number(Number(summary.gross_total || 0).toFixed(2));
  const refunded = Number(Number(summary.refund_total || 0).toFixed(2));

  const result = pageResult(rows, countRows[0].total, page);
  result.summary = {
    sale_count: Number(summary.sale_count),
    gross_total: gross,
    refund_total: refunded,
    /* The list total is the money kept, the same rule as the reports. */
    total_sales: Number((gross - refunded).toFixed(2)),
  };
  return result;
}

async function getSale(id) {
  const sale = await saleWithItems(pool, id);
  if (!sale) throw new ApiError(404, 'Sale not found.', 'not_found');
  return sale;
}

/* Cancel a sale and put the exact quantity back into the same batches.
   Stock is never left deducted for a cancelled sale. */
async function cancelSale(id, reason, user, ip) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, receipt_no, status, total FROM sales WHERE id = ? FOR UPDATE',
      [id]
    );
    if (rows.length === 0) throw new ApiError(404, 'Sale not found.', 'not_found');
    const sale = rows[0];
    if (sale.status === 'cancelled') return;

    /* A sale with a return must not be cancelled: the return already put
       stock back, and a cancel would put it back a second time. */
    const [returnRows] = await conn.query(
      `SELECT COUNT(*) AS total FROM return_items ri
       JOIN returns r ON r.id = ri.return_id
       WHERE r.sale_id = ? AND r.status = 'completed'`,
      [id]
    );
    if (Number(returnRows[0].total) > 0) {
      throw new ApiError(409, 'This sale has a return. Handle the return instead of cancelling.', 'has_returns');
    }

    const [items] = await conn.query(
      'SELECT id, medicine_id, batch_id, quantity FROM sale_items WHERE sale_id = ? ORDER BY id ASC',
      [id]
    );

    for (const item of items) {
      const [medRows] = await conn.query(
        `SELECT COALESCE(SUM(quantity_available), 0) AS total
         FROM medicine_batches
         WHERE medicine_id = ? AND status = 'active' AND expiry_date >= CURDATE()`,
        [item.medicine_id]
      );
      const before = Number(medRows[0].total) || 0;

      if (item.batch_id) {
        await conn.query('UPDATE medicine_batches SET quantity_available = quantity_available + ? WHERE id = ?', [
          item.quantity,
          item.batch_id,
        ]);
      }

      await conn.query(
        `INSERT INTO stock_movements
          (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
           reason, reference_type, reference_id, user_id)
         VALUES (?, ?, 'return', ?, ?, ?, ?, 'sale_cancel', ?, ?)`,
        [
          item.medicine_id,
          item.batch_id,
          item.quantity,
          before,
          before + item.quantity,
          `Cancelled sale ${sale.receipt_no}`,
          id,
          user.id,
        ]
      );
    }

    await conn.query(
      `UPDATE sales SET status = 'cancelled', payment_status = 'refunded',
         cancelled_by = ?, cancel_reason = ?, cancelled_at = NOW()
       WHERE id = ?`,
      [user.id, String(reason || 'Cancelled at the counter').slice(0, 255), id]
    );

    await audit(conn, {
      userId: user.id,
      action: 'sale.cancel',
      entity: 'sales',
      entityId: id,
      oldValues: { status: sale.status },
      newValues: { status: 'cancelled', reason },
      ip,
    });
  });

  return getSale(id);
}

module.exports = { createSale, listSales, getSale, cancelSale };
