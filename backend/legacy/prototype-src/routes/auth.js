const express = require('express');
const bcrypt = require('bcryptjs');
const { body } = require('express-validator');
const { pool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { asyncHandler } = require('../utils/async');

const router = express.Router();

const MAX_FAILED_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map();

function attemptKey(req) {
  return `${req.ip}:${String(req.body.username || '').toLowerCase()}`;
}

function isLocked(key) {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailure(key) {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) {
    attempts.set(key, { count: 1, first: Date.now() });
  } else {
    entry.count += 1;
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) {
    if (now - entry.first > WINDOW_MS) attempts.delete(key);
  }
}, WINDOW_MS).unref();

router.post(
  '/login',
  body('username').trim().notEmpty().withMessage('Username is required.').isLength({ max: 60 }),
  body('password').isString().notEmpty().withMessage('Password is required.').isLength({ max: 200 }),
  handleValidation,
  asyncHandler(async (req, res) => {
    const key = attemptKey(req);
    if (isLocked(key)) {
      return res
        .status(429)
        .json({ message: 'Too many failed attempts. Wait 15 minutes and try again.' });
    }

    const username = req.body.username.trim();
    const [rows] = await pool.query(
      'SELECT id, full_name, username, password_hash, role, is_active FROM users WHERE username = ?',
      [username]
    );
    const user = rows[0];

    const ok = user ? await bcrypt.compare(req.body.password, user.password_hash) : false;
    if (!user || !ok || !user.is_active) {
      recordFailure(key);
      return res.status(401).json({ message: 'The username or password is not correct.' });
    }

    attempts.delete(key);
    await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
    const safeUser = { id: user.id, full_name: user.full_name, username: user.username, role: user.role };

    req.session.regenerate((err) => {
      if (err) {
        return res.status(500).json({ message: 'Could not start your session. Try again.' });
      }
      req.session.user = safeUser;
      req.session.save((saveErr) => {
        if (saveErr) {
          return res.status(500).json({ message: 'Could not start your session. Try again.' });
        }
        return res.json({ user: safeUser });
      });
    });
  })
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.session.user });
});

router.post('/logout', (req, res) => {
  if (!req.session) return res.status(204).end();
  req.session.destroy(() => {
    res.clearCookie('biftu.sid');
    res.status(204).end();
  });
});

router.put(
  '/password',
  requireAuth,
  body('currentPassword').isString().notEmpty(),
  body('newPassword')
    .isString()
    .isLength({ min: 8, max: 100 })
    .withMessage('The new password must have at least 8 characters.'),
  handleValidation,
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.session.user.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    const ok = await bcrypt.compare(req.body.currentPassword, rows[0].password_hash);
    if (!ok) return res.status(400).json({ message: 'The current password is not correct.' });
    const hash = await bcrypt.hash(req.body.newPassword, 12);
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.session.user.id]);
    res.json({ message: 'Password changed.' });
  })
);

module.exports = router;
