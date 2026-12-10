const express = require('express');
const { body, param } = require('express-validator');
const { pool } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { asyncHandler, pagination } = require('../utils/async');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, offset } = pagination(req.query);
    const where = [];
    const params = [];
    if (req.query.q) {
      const term = `%${String(req.query.q).trim()}%`;
      where.push('(s.name LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ?)');
      params.push(term, term, term);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM suppliers s ${whereSql}`, params);
    const [rows] = await pool.query(
      `SELECT s.*, (SELECT COUNT(*) FROM medicines m WHERE m.supplier_id = s.id AND m.is_active = 1) AS medicine_count
       FROM suppliers s ${whereSql} ORDER BY s.name ASC LIMIT ? OFFSET ?`,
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

const rules = [
  body('name').trim().notEmpty().withMessage('Supplier name is required.').isLength({ max: 150 }),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('Email is not valid.'),
  body('phone').optional({ values: 'falsy' }).isLength({ max: 40 }),
];

router.post(
  '/',
  requireRole('admin', 'pharmacist'),
  rules,
  handleValidation,
  asyncHandler(async (req, res) => {
    const b = req.body;
    const [result] = await pool.query(
      'INSERT INTO suppliers (name, contact_person, phone, email, address, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [b.name.trim(), b.contact_person || null, b.phone || null, b.email || null, b.address || null, b.notes || null]
    );
    const [rows] = await pool.query('SELECT * FROM suppliers WHERE id = ?', [result.insertId]);
    res.status(201).json({ data: rows[0], message: 'Supplier added.' });
  })
);

router.put(
  '/:id',
  requireRole('admin', 'pharmacist'),
  param('id').isInt({ min: 1 }),
  rules,
  handleValidation,
  asyncHandler(async (req, res) => {
    const b = req.body;
    const [result] = await pool.query(
      'UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, notes = ? WHERE id = ?',
      [b.name.trim(), b.contact_person || null, b.phone || null, b.email || null, b.address || null, b.notes || null, req.params.id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Supplier not found.' });
    const [rows] = await pool.query('SELECT * FROM suppliers WHERE id = ?', [req.params.id]);
    res.json({ data: rows[0], message: 'Supplier updated.' });
  })
);

router.delete(
  '/:id',
  requireRole('admin'),
  param('id').isInt({ min: 1 }),
  handleValidation,
  asyncHandler(async (req, res) => {
    const [result] = await pool.query('DELETE FROM suppliers WHERE id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Supplier not found.' });
    res.json({ message: 'Supplier deleted.' });
  })
);

module.exports = router;
