const { pool } = require('../config/db');
const { asyncHandler } = require('../utils/async');

/* A customer reads only their own notifications. */
const list = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, type, title, message, link, is_read, created_at
     FROM notifications
     WHERE customer_id = ?
     ORDER BY id DESC LIMIT 30`,
    [req.customer.id]
  );
  const [countRows] = await pool.query(
    'SELECT COUNT(*) AS unread FROM notifications WHERE customer_id = ? AND is_read = 0',
    [req.customer.id]
  );
  res.json({ data: rows, unread: Number(countRows[0].unread) || 0 });
});

const markAllRead = asyncHandler(async (req, res) => {
  await pool.query('UPDATE notifications SET is_read = 1 WHERE customer_id = ? AND is_read = 0', [
    req.customer.id,
  ]);
  res.json({ message: 'Notifications marked as read.' });
});

const markRead = asyncHandler(async (req, res) => {
  await pool.query('UPDATE notifications SET is_read = 1 WHERE id = ? AND customer_id = ?', [
    req.params.id,
    req.customer.id,
  ]);
  res.json({ message: 'Notification marked as read.' });
});

module.exports = { list, markAllRead, markRead };
