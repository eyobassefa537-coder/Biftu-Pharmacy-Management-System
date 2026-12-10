const express = require('express');
const { body, param, query } = require('express-validator');
const { pool } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { asyncHandler, pagination } = require('../utils/async');

const router = express.Router();
router.use(requireAuth);

const listSelect = `
  SELECT m.id, m.name, m.generic_name, m.category, m.manufacturer, m.unit, m.barcode,
         m.price, m.cost_price, m.quantity, m.reorder_level, m.expiry_date,
         m.supplier_id, m.description, m.is_active, m.created_at, m.updated_at,
         s.name AS supplier_name,
         DATEDIFF(m.expiry_date, CURDATE()) AS days_to_expiry
  FROM medicines m
  LEFT JOIN suppliers s ON s.id = m.supplier_id
`;

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, offset } = pagination(req.query);
    const where = ['m.is_active = 1'];
    const params = [];

    if (req.query.q) {
      const term = `%${String(req.query.q).trim()}%`;
      where.push('(m.name LIKE ? OR m.generic_name LIKE ? OR m.barcode LIKE ? OR m.manufacturer LIKE ?)');
      params.push(term, term, term, term);
    }
    if (req.query.category) {
      where.push('m.category = ?');
      params.push(req.query.category);
    }
    if (req.query.lowStock === '1' || req.query.lowStock === 'true') {
      where.push('m.quantity <= m.reorder_level');
    }
    if (req.query.expiring) {
      const days = Math.max(0, parseInt(req.query.expiring, 10) || 90);
      where.push('m.expiry_date IS NOT NULL AND DATEDIFF(m.expiry_date, CURDATE()) <= ?');
      params.push(days);
    }

    const whereSql = `WHERE ${where.join(' AND ')}`;
    const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM medicines m ${whereSql}`, params);
    const [rows] = await pool.query(
      `${listSelect} ${whereSql} ORDER BY m.name ASC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.json({
      data: rows,
      total: countRows[0].total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(countRows[0].total / limit)),
    });
  })
);

router.get(
  '/meta/categories',
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(
      'SELECT DISTINCT category FROM medicines WHERE category IS NOT NULL AND category <> "" ORDER BY category'
    );
    res.json({ data: rows.map((r) => r.category) });
  })
);

router.get(
  '/:id',
  param('id').isInt({ min: 1 }),
  handleValidation,
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(`${listSelect} WHERE m.id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Medicine not found.' });
    res.json({ data: rows[0] });
  })
);

const medicineRules = [
  body('name').trim().notEmpty().withMessage('Medicine name is required.').isLength({ max: 150 }),
  body('price').isFloat({ min: 0 }).withMessage('Selling price must be 0 or more.'),
  body('cost_price').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('quantity').optional({ values: 'falsy' }).isInt({ min: 0 }),
  body('reorder_level').optional({ values: 'falsy' }).isInt({ min: 0 }),
  body('unit').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
  body('expiry_date').optional({ values: 'falsy' }).isISO8601().withMessage('Expiry date is not valid.'),
  body('supplier_id').optional({ values: 'null' }).isInt({ min: 1 }),
];

router.post(
  '/',
  requireRole('admin', 'pharmacist'),
  medicineRules,
  handleValidation,
  asyncHandler(async (req, res) => {
    const b = req.body;
    const [result] = await pool.query(
      `INSERT INTO medicines
        (name, generic_name, category, manufacturer, unit, barcode, price, cost_price, quantity, reorder_level, expiry_date, supplier_id, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        b.name.trim(),
        b.generic_name || null,
        b.category || null,
        b.manufacturer || null,
        b.unit || 'Tablet',
        b.barcode || null,
        b.price,
        b.cost_price || 0,
        b.quantity || 0,
        b.reorder_level || 0,
        b.expiry_date || null,
        b.supplier_id || null,
        b.description || null,
      ]
    );

    if (Number(b.quantity) > 0) {
      await pool.query(
        'INSERT INTO stock_movements (medicine_id, type, quantity, reason, user_id) VALUES (?, ?, ?, ?, ?)',
        [result.insertId, 'in', Number(b.quantity), 'Opening stock', req.session.user.id]
      );
    }

    const [rows] = await pool.query(`${listSelect} WHERE m.id = ?`, [result.insertId]);
    res.status(201).json({ data: rows[0], message: 'Medicine added.' });
  })
);

router.put(
  '/:id',
  requireRole('admin', 'pharmacist'),
  param('id').isInt({ min: 1 }),
  medicineRules,
  handleValidation,
  asyncHandler(async (req, res) => {
    const b = req.body;
    const [existing] = await pool.query('SELECT id, quantity FROM medicines WHERE id = ? AND is_active = 1', [
      req.params.id,
    ]);
    if (existing.length === 0) return res.status(404).json({ message: 'Medicine not found.' });

    const newQuantity = b.quantity === undefined || b.quantity === '' ? existing[0].quantity : Number(b.quantity);
    const diff = newQuantity - existing[0].quantity;

    await pool.query(
      `UPDATE medicines SET name = ?, generic_name = ?, category = ?, manufacturer = ?, unit = ?, barcode = ?,
         price = ?, cost_price = ?, quantity = ?, reorder_level = ?, expiry_date = ?, supplier_id = ?, description = ?
       WHERE id = ?`,
      [
        b.name.trim(),
        b.generic_name || null,
        b.category || null,
        b.manufacturer || null,
        b.unit || 'Tablet',
        b.barcode || null,
        b.price,
        b.cost_price || 0,
        newQuantity,
        b.reorder_level || 0,
        b.expiry_date || null,
        b.supplier_id || null,
        b.description || null,
        req.params.id,
      ]
    );

    if (diff !== 0) {
      await pool.query(
        'INSERT INTO stock_movements (medicine_id, type, quantity, reason, user_id) VALUES (?, ?, ?, ?, ?)',
        [req.params.id, 'adjustment', diff, 'Edited in medicine record', req.session.user.id]
      );
    }

    const [rows] = await pool.query(`${listSelect} WHERE m.id = ?`, [req.params.id]);
    res.json({ data: rows[0], message: 'Medicine updated.' });
  })
);

router.delete(
  '/:id',
  requireRole('admin'),
  param('id').isInt({ min: 1 }),
  handleValidation,
  asyncHandler(async (req, res) => {
    const [result] = await pool.query('UPDATE medicines SET is_active = 0 WHERE id = ? AND is_active = 1', [
      req.params.id,
    ]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Medicine not found.' });
    res.json({ message: 'Medicine removed from inventory.' });
  })
);

module.exports = router;
