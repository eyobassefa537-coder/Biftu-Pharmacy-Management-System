const express = require('express');
const bcrypt = require('bcryptjs');
const { body, param } = require('express-validator');
const { pool } = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { asyncHandler } = require('../utils/async');

const router = express.Router();
router.use(requireRole('admin'));

const publicFields = 'id, full_name, username, role, is_active, last_login_at, created_at';

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(`SELECT ${publicFields} FROM users ORDER BY full_name ASC`);
    res.json({ data: rows });
  })
);

router.post(
  '/',
  body('full_name').trim().notEmpty().withMessage('Full name is required.').isLength({ max: 120 }),
  body('username')
    .trim()
    .isLength({ min: 3, max: 60 })
    .withMessage('Username must have 3 to 60 characters.')
    .matches(/^[A-Za-z0-9._-]+$/)
    .withMessage('Username may only use letters, numbers, dot, dash and underscore.'),
  body('password')
    .isLength({ min: 8, max: 100 })
    .withMessage('Password must have at least 8 characters.'),
  body('role').isIn(['admin', 'pharmacist']).withMessage('Role is not valid.'),
  handleValidation,
  asyncHandler(async (req, res) => {
    const { full_name, username, password, role } = req.body;
    const [dup] = await pool.query('SELECT id FROM users WHERE username = ?', [username.trim()]);
    if (dup.length > 0) return res.status(409).json({ message: 'This username is already used.' });

    const hash = await bcrypt.hash(password, 12);
    const [result] = await pool.query(
      'INSERT INTO users (full_name, username, password_hash, role) VALUES (?, ?, ?, ?)',
      [full_name.trim(), username.trim(), hash, role]
    );
    const [rows] = await pool.query(`SELECT ${publicFields} FROM users WHERE id = ?`, [result.insertId]);
    res.status(201).json({ data: rows[0], message: 'User added.' });
  })
);

router.put(
  '/:id',
  param('id').isInt({ min: 1 }),
  body('full_name').trim().notEmpty().withMessage('Full name is required.').isLength({ max: 120 }),
  body('role').isIn(['admin', 'pharmacist']).withMessage('Role is not valid.'),
  body('is_active').isIn([0, 1, true, false]).withMessage('Status is not valid.'),
  handleValidation,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const [existing] = await pool.query('SELECT id, role, is_active FROM users WHERE id = ?', [id]);
    if (existing.length === 0) return res.status(404).json({ message: 'User not found.' });

    const active = req.body.is_active === 1 || req.body.is_active === true || req.body.is_active === '1';
    if (id === req.session.user.id && !active) {
      return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    }
    if (existing[0].role === 'admin' && (req.body.role !== 'admin' || !active)) {
      const [countRows] = await pool.query("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1");
      if (countRows[0].c <= 1) {
        return res.status(400).json({ message: 'The system needs at least one active administrator.' });
      }
    }

    await pool.query('UPDATE users SET full_name = ?, role = ?, is_active = ? WHERE id = ?', [
      req.body.full_name.trim(),
      req.body.role,
      active ? 1 : 0,
      id,
    ]);
    const [rows] = await pool.query(`SELECT ${publicFields} FROM users WHERE id = ?`, [id]);
    res.json({ data: rows[0], message: 'User updated.' });
  })
);

router.put(
  '/:id/password',
  param('id').isInt({ min: 1 }),
  body('password').isLength({ min: 8, max: 100 }).withMessage('Password must have at least 8 characters.'),
  handleValidation,
  asyncHandler(async (req, res) => {
    const hash = await bcrypt.hash(req.body.password, 12);
    const [result] = await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'Password reset.' });
  })
);

module.exports = router;
