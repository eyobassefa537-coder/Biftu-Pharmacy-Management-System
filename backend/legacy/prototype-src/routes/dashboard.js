const express = require('express');
const { pool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/async');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const [[stock]] = await pool.query(
      `SELECT COUNT(*) AS medicine_count, COALESCE(SUM(quantity), 0) AS units,
              COALESCE(SUM(quantity * cost_price), 0) AS stock_value,
              COALESCE(SUM(quantity * price), 0) AS retail_value
       FROM medicines WHERE is_active = 1`
    );
    const [[low]] = await pool.query(
      'SELECT COUNT(*) AS low_stock FROM medicines WHERE is_active = 1 AND quantity <= reorder_level'
    );
    const [[expiring]] = await pool.query(
      `SELECT COUNT(*) AS expiring FROM medicines
       WHERE is_active = 1 AND expiry_date IS NOT NULL AND DATEDIFF(expiry_date, CURDATE()) BETWEEN 0 AND 90`
    );
    const [[expired]] = await pool.query(
      `SELECT COUNT(*) AS expired FROM medicines
       WHERE is_active = 1 AND expiry_date IS NOT NULL AND DATEDIFF(expiry_date, CURDATE()) < 0`
    );
    const [[today]] = await pool.query(
      `SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS count FROM sales WHERE DATE(created_at) = CURDATE()`
    );
    const [[month]] = await pool.query(
      `SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS count FROM sales
       WHERE YEAR(created_at) = YEAR(CURDATE()) AND MONTH(created_at) = MONTH(CURDATE())`
    );
    const [[suppliers]] = await pool.query('SELECT COUNT(*) AS suppliers FROM suppliers');

    const [weekRows] = await pool.query(
      `SELECT DATE(created_at) AS day, COALESCE(SUM(total), 0) AS total, COUNT(*) AS count
       FROM sales WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
       GROUP BY DATE(created_at)`
    );
    const byDay = new Map(weekRows.map((r) => [r.day, r]));
    const week = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const row = byDay.get(key);
      week.push({ day: key, total: row ? Number(row.total) : 0, count: row ? row.count : 0 });
    }

    const [recentSales] = await pool.query(
      `SELECT s.id, s.invoice_no, s.customer_name, s.total, s.payment_method, s.created_at, u.full_name AS cashier
       FROM sales s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 6`
    );
    const [lowStockList] = await pool.query(
      `SELECT id, name, quantity, reorder_level, unit FROM medicines
       WHERE is_active = 1 AND quantity <= reorder_level ORDER BY quantity ASC LIMIT 6`
    );
    const [expiringList] = await pool.query(
      `SELECT id, name, quantity, expiry_date, DATEDIFF(expiry_date, CURDATE()) AS days_to_expiry
       FROM medicines
       WHERE is_active = 1 AND expiry_date IS NOT NULL AND DATEDIFF(expiry_date, CURDATE()) <= 90
       ORDER BY expiry_date ASC LIMIT 6`
    );

    res.json({
      data: {
        inventory: { ...stock, ...low, ...expiring, ...expired },
        today: today,
        month: month,
        suppliers: suppliers.suppliers,
        week,
        recentSales,
        lowStockList,
        expiringList,
      },
    });
  })
);

module.exports = router;
