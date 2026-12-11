const express = require('express');
const { body, param } = require('express-validator');
const { pool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { asyncHandler, pagination } = require('../utils/async');

const router = express.Router();
router.use(requireAuth);

function invoiceNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(Math.random() * 9000) + 1000;
  return `INV-${y}${m}${d}-${rand}`;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, offset } = pagination(req.query);
    const where = [];
    const params = [];

    if (req.query.from) {
      where.push('DATE(s.created_at) >= ?');
      params.push(req.query.from);
    }
    if (req.query.to) {
      where.push('DATE(s.created_at) <= ?');
      params.push(req.query.to);
    }
    if (req.query.payment_method) {
      where.push('s.payment_method = ?');
      params.push(req.query.payment_method);
    }
    if (req.query.q) {
      const term = `%${String(req.query.q).trim()}%`;
      where.push('(s.invoice_no LIKE ? OR s.customer_name LIKE ? OR s.customer_phone LIKE ?)');
      params.push(term, term, term);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM sales s ${whereSql}`, params);
    const [rows] = await pool.query(
      `SELECT s.id, s.invoice_no, s.customer_name, s.customer_phone, s.subtotal, s.discount, s.total,
              s.payment_method, s.amount_paid, s.change_amount, s.created_at, u.full_name AS cashier,
              (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
       FROM sales s LEFT JOIN users u ON u.id = s.user_id
       ${whereSql} ORDER BY s.created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const [sumRows] = await pool.query(
      `SELECT COALESCE(SUM(s.total), 0) AS total_sales, COUNT(*) AS sale_count FROM sales s ${whereSql}`,
      params
    );

    res.json({
      data: rows,
      total: countRows[0].total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(countRows[0].total / limit)),
      summary: sumRows[0],
    });
  })
);

router.get(
  '/:id',
  param('id').isInt({ min: 1 }),
  handleValidation,
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(
      `SELECT s.*, u.full_name AS cashier FROM sales s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Sale not found.' });
    const [items] = await pool.query(
      'SELECT medicine_name, unit, unit_price, quantity, subtotal FROM sale_items WHERE sale_id = ? ORDER BY id',
      [req.params.id]
    );
    res.json({ data: { ...rows[0], items } });
  })
);

router.post(
  '/',
  body('items').isArray({ min: 1 }).withMessage('Add at least one medicine to the sale.'),
  body('items.*.medicine_id').isInt({ min: 1 }).withMessage('Medicine is not valid.'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Quantity must be 1 or more.'),
  body('discount').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Discount must be 0 or more.'),
  body('payment_method')
    .optional({ values: 'falsy' })
    .isIn(['cash', 'telebirr', 'cbe_birr', 'card', 'credit'])
    .withMessage('Payment method is not valid.'),
  handleValidation,
  asyncHandler(async (req, res) => {
    const items = req.body.items;
    const paymentMethod = req.body.payment_method || 'cash';
    const discountInput = req.body.discount ? Number(req.body.discount) : 0;

    const merged = new Map();
    for (const item of items) {
      const id = Number(item.medicine_id);
      const qty = Number(item.quantity);
      merged.set(id, (merged.get(id) || 0) + qty);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const ids = [...merged.keys()];
      const [medRows] = await conn.query(
        `SELECT id, name, unit, price, cost_price, quantity FROM medicines
         WHERE is_active = 1 AND id IN (?) FOR UPDATE`,
        [ids]
      );
      if (medRows.length !== ids.length) {
        await conn.rollback();
        return res.status(400).json({ message: 'One or more medicines are not available.' });
      }

      let subtotal = 0;
      const lineItems = [];
      for (const med of medRows) {
        const qty = merged.get(med.id);
        if (med.quantity < qty) {
          await conn.rollback();
          return res.status(400).json({
            message: `Not enough stock for ${med.name}. Available: ${med.quantity}.`,
          });
        }
        const lineTotal = Number((med.price * qty).toFixed(2));
        subtotal += lineTotal;
        lineItems.push({
          medicine_id: med.id,
          medicine_name: med.name,
          unit: med.unit,
          unit_price: Number(med.price),
          cost_price: Number(med.cost_price),
          quantity: qty,
          subtotal: lineTotal,
        });
      }

      subtotal = Number(subtotal.toFixed(2));
      if (discountInput > subtotal) {
        await conn.rollback();
        return res.status(400).json({ message: 'The discount cannot be more than the subtotal.' });
      }
      const total = Number((subtotal - discountInput).toFixed(2));

      let amountPaid = req.body.amount_paid === undefined || req.body.amount_paid === ''
        ? total
        : Number(req.body.amount_paid);
      if (!Number.isFinite(amountPaid) || amountPaid < 0) amountPaid = total;
      if (paymentMethod === 'credit') amountPaid = 0;
      if (amountPaid < total && paymentMethod !== 'credit') {
        await conn.rollback();
        return res.status(400).json({ message: 'The amount paid is less than the total.' });
      }
      const change = Number(Math.max(0, amountPaid - total).toFixed(2));

      let invoice = invoiceNumber();
      const [dup] = await conn.query('SELECT id FROM sales WHERE invoice_no = ?', [invoice]);
      if (dup.length > 0) invoice = invoiceNumber();

      const [saleResult] = await conn.query(
        `INSERT INTO sales
          (invoice_no, user_id, customer_name, customer_phone, subtotal, discount, total, payment_method, amount_paid, change_amount, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoice,
          req.session.user.id,
          req.body.customer_name || null,
          req.body.customer_phone || null,
          subtotal,
          Number(discountInput.toFixed(2)),
          total,
          paymentMethod,
          Number(amountPaid.toFixed(2)),
          change,
          req.body.note || null,
        ]
      );

      for (const line of lineItems) {
        await conn.query(
          `INSERT INTO sale_items (sale_id, medicine_id, medicine_name, unit, unit_price, cost_price, quantity, subtotal)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [saleResult.insertId, line.medicine_id, line.medicine_name, line.unit, line.unit_price, line.cost_price, line.quantity, line.subtotal]
        );
        await conn.query('UPDATE medicines SET quantity = quantity - ? WHERE id = ?', [line.quantity, line.medicine_id]);
        await conn.query(
          'INSERT INTO stock_movements (medicine_id, type, quantity, reason, user_id) VALUES (?, ?, ?, ?, ?)',
          [line.medicine_id, 'sale', -line.quantity, `Sale ${invoice}`, req.session.user.id]
        );
      }

      await conn.commit();

      const [saleRows] = await pool.query('SELECT * FROM sales WHERE id = ?', [saleResult.insertId]);
      res.status(201).json({
        data: { ...saleRows[0], items: lineItems, cashier: req.session.user.full_name },
        message: 'Sale completed.',
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  })
);

module.exports = router;
