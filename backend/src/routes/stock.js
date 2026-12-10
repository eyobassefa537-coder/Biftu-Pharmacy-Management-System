const express = require('express');
const { body, query } = require('express-validator');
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

    if (req.query.type) {
      where.push('sm.type = ?');
      params.push(req.query.type);
    }
    if (req.query.medicine_id) {
      where.push('sm.medicine_id = ?');
      params.push(req.query.medicine_id);
    }
    if (req.query.from) {
      where.push('DATE(sm.created_at) >= ?');
      params.push(req.query.from);
    }
    if (req.query.to) {
      where.push('DATE(sm.created_at) <= ?');
      params.push(req.query.to);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM stock_movements sm ${whereSql}`, params);
    const [rows] = await pool.query(
      `SELECT sm.id, sm.medicine_id, sm.type, sm.quantity, sm.reason, sm.created_at,
              m.name AS medicine_name, m.unit, u.full_name AS user_name
       FROM stock_movements sm
       JOIN medicines m ON m.id = sm.medicine_id
       LEFT JOIN users u ON u.id = sm.user_id
       ${whereSql} ORDER BY sm.created_at DESC LIMIT ? OFFSET ?`,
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

router.post(
  '/',
  requireRole('admin', 'pharmacist'),
  body('medicine_id').isInt({ min: 1 }).withMessage('Select a medicine.'),
  body('type').isIn(['in', 'out', 'adjustment']).withMessage('Select a movement type.'),
  body('quantity').isInt().withMessage('Quantity must be a whole number.'),
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 255 }),
  handleValidation,
  asyncHandler(async (req, res) => {
    const { medicine_id, type } = req.body;
    let quantity = Number(req.body.quantity);

    if (type === 'in' && quantity <= 0) {
      return res.status(422).json({ message: 'The quantity must be more than 0.' });
    }
    if (type === 'out' && quantity <= 0) {
      return res.status(422).json({ message: 'The quantity must be more than 0.' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT id, name, quantity FROM medicines WHERE id = ? AND is_active = 1 FOR UPDATE', [
        medicine_id,
      ]);
      if (rows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ message: 'Medicine not found.' });
      }
      const med = rows[0];

      let change;
      if (type === 'in') change = quantity;
      else if (type === 'out') change = -quantity;
      else change = quantity; // adjustment: signed change

      const newQuantity = med.quantity + change;
      if (newQuantity < 0) {
        await conn.rollback();
        return res.status(400).json({ message: `Not enough stock. Available: ${med.quantity}.` });
      }

      await conn.query('UPDATE medicines SET quantity = ? WHERE id = ?', [newQuantity, medicine_id]);
      await conn.query(
        'INSERT INTO stock_movements (medicine_id, type, quantity, reason, user_id) VALUES (?, ?, ?, ?, ?)',
        [medicine_id, type, change, req.body.reason || null, req.session.user.id]
      );
      await conn.commit();
      res.status(201).json({ message: 'Stock updated.', data: { medicine_id, quantity: newQuantity } });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  })
);

module.exports = router;
