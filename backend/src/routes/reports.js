const express = require('express');
const { pool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/async');

const router = express.Router();
router.use(requireAuth);

function range(req) {
  const to = req.query.to || new Date().toISOString().slice(0, 10);
  const from = req.query.from || (() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  })();
  return { from, to };
}

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const { from, to } = range(req);
    const [[summary]] = await pool.query(
      `SELECT COUNT(*) AS sale_count,
              COALESCE(SUM(subtotal), 0) AS gross,
              COALESCE(SUM(discount), 0) AS discount,
              COALESCE(SUM(total), 0) AS net
       FROM sales WHERE DATE(created_at) BETWEEN ? AND ?`,
      [from, to]
    );
    const [[items]] = await pool.query(
      `SELECT COALESCE(SUM(si.quantity), 0) AS units,
              COALESCE(SUM(si.unit_price * si.quantity), 0) AS gross,
              COALESCE(SUM(si.cost_price * si.quantity), 0) AS cost
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE DATE(s.created_at) BETWEEN ? AND ?`,
      [from, to]
    );
    const [payment] = await pool.query(
      `SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(total), 0) AS total
       FROM sales WHERE DATE(created_at) BETWEEN ? AND ? GROUP BY payment_method`,
      [from, to]
    );
    const [daily] = await pool.query(
      `SELECT DATE(created_at) AS day, COALESCE(SUM(total), 0) AS total, COUNT(*) AS count
       FROM sales WHERE DATE(created_at) BETWEEN ? AND ?
       GROUP BY DATE(created_at) ORDER BY day ASC`,
      [from, to]
    );
    const [topProducts] = await pool.query(
      `SELECT si.medicine_name, SUM(si.quantity) AS units,
              SUM(si.unit_price * si.quantity) AS revenue,
              SUM((si.unit_price - si.cost_price) * si.quantity) AS profit
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE DATE(s.created_at) BETWEEN ? AND ?
       GROUP BY si.medicine_name ORDER BY units DESC LIMIT 10`,
      [from, to]
    );

    res.json({
      data: {
        from,
        to,
        summary,
        items,
        gross_profit: Number((items.gross - items.cost).toFixed(2)),
        net_profit: Number((items.gross - items.cost - summary.discount).toFixed(2)),
        payment,
        daily,
        topProducts,
      },
    });
  })
);

router.get(
  '/inventory',
  asyncHandler(async (req, res) => {
    const [[totals]] = await pool.query(
      `SELECT COUNT(*) AS medicine_count, COALESCE(SUM(quantity), 0) AS units,
              COALESCE(SUM(quantity * cost_price), 0) AS cost_value,
              COALESCE(SUM(quantity * price), 0) AS retail_value
       FROM medicines WHERE is_active = 1`
    );
    const [byCategory] = await pool.query(
      `SELECT COALESCE(category, 'Uncategorized') AS category, COUNT(*) AS count,
              COALESCE(SUM(quantity), 0) AS units, COALESCE(SUM(quantity * cost_price), 0) AS cost_value
       FROM medicines WHERE is_active = 1 GROUP BY category ORDER BY cost_value DESC`
    );
    const [lowStock] = await pool.query(
      `SELECT id, name, quantity, reorder_level, unit FROM medicines
       WHERE is_active = 1 AND quantity <= reorder_level ORDER BY quantity ASC`
    );
    const [expiring] = await pool.query(
      `SELECT id, name, quantity, expiry_date, DATEDIFF(expiry_date, CURDATE()) AS days_to_expiry
       FROM medicines WHERE is_active = 1 AND expiry_date IS NOT NULL
         AND DATEDIFF(expiry_date, CURDATE()) <= 90 ORDER BY expiry_date ASC`
    );
    res.json({ data: { totals, byCategory, lowStock, expiring } });
  })
);

router.get(
  '/sales.csv',
  asyncHandler(async (req, res) => {
    const { from, to } = range(req);
    const [rows] = await pool.query(
      `SELECT s.invoice_no, s.created_at, s.customer_name, s.payment_method,
              s.subtotal, s.discount, s.total, u.full_name AS cashier
       FROM sales s LEFT JOIN users u ON u.id = s.user_id
       WHERE DATE(s.created_at) BETWEEN ? AND ? ORDER BY s.created_at ASC`,
      [from, to]
    );
    const esc = (v) => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""')}"`;
    const header = ['Invoice', 'Date', 'Customer', 'Payment', 'Subtotal', 'Discount', 'Total', 'Cashier'];
    const lines = [header.map(esc).join(',')];
    for (const r of rows) {
      lines.push(
        [r.invoice_no, r.created_at, r.customer_name, r.payment_method, r.subtotal, r.discount, r.total, r.cashier]
          .map(esc)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="biftu-sales-${from}-to-${to}.csv"`);
    res.send(lines.join('\r\n'));
  })
);

module.exports = router;
