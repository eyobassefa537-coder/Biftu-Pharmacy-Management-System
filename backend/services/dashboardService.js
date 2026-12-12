/*
 * Numbers for the dashboard. All values come from the database at request time.
 *
 * Money in a period is gross sales minus the refunds of the sales of that
 * period. A refund is read from the refunds ledger, so one refund is never
 * counted twice. Cancelled sales are left out on both sides.
 */
const { pool } = require('../config/db');
const inventoryService = require('./inventoryService');

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

/* salesWhere works on the sales table; refundsWhere works on the joined
   sales alias `s`, so both parts describe the same period. */
async function periodTotals(salesWhere, refundsWhere) {
  const [sales] = await pool.query(
    `SELECT COUNT(*) AS sale_count, COALESCE(SUM(total), 0) AS gross_total
     FROM sales WHERE ${salesWhere} AND status <> 'cancelled'`
  );
  const [refunds] = await pool.query(
    `SELECT COALESCE(SUM(rf.amount), 0) AS refund_total
     FROM refunds rf JOIN sales s ON s.id = rf.sale_id
     WHERE ${refundsWhere} AND s.status <> 'cancelled'`
  );

  const gross = money(sales[0].gross_total);
  const refunded = money(refunds[0].refund_total);

  return {
    sale_count: Number(sales[0].sale_count),
    gross_total: gross,
    refund_total: refunded,
    total: money(gross - refunded),
  };
}

async function summary() {
  const today = await periodTotals('DATE(created_at) = CURDATE()', 'DATE(s.created_at) = CURDATE()');
  const month = await periodTotals(
    'YEAR(created_at) = YEAR(CURDATE()) AND MONTH(created_at) = MONTH(CURDATE())',
    'YEAR(s.created_at) = YEAR(CURDATE()) AND MONTH(s.created_at) = MONTH(CURDATE())'
  );
  const [recent] = await pool.query(
    `SELECT s.id, s.receipt_no, s.total, s.status, s.created_at, u.full_name AS staff_name,
            COALESCE((SELECT SUM(rf.amount) FROM refunds rf WHERE rf.sale_id = s.id), 0) AS refund_total
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id
     ORDER BY s.id DESC LIMIT 6`
  );
  const [medicineCount] = await pool.query(
    'SELECT COUNT(*) AS total, SUM(is_active = 1) AS active FROM medicines'
  );

  const alerts = await inventoryService.alerts();

  return {
    today,
    month,
    medicines: medicineCount[0],
    alerts: {
      counts: alerts.counts,
      low_stock: alerts.low_stock.slice(0, 5),
      out_of_stock: alerts.out_of_stock.slice(0, 5),
      expiring: alerts.expiring.slice(0, 5),
      expired: alerts.expired.slice(0, 5),
    },
    recent_sales: recent,
  };
}

/* A smaller first screen for a role that sells but cannot read reports.
   It holds today's takings, today's receipts and medicine availability.
   No month figure, no cost, no profit, no expiry report. */
async function cashierSummary() {
  const today = await periodTotals('DATE(created_at) = CURDATE()', 'DATE(s.created_at) = CURDATE()');
  const [recent] = await pool.query(
    `SELECT s.id, s.receipt_no, s.total, s.status, s.created_at, u.full_name AS staff_name
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id
     WHERE DATE(s.created_at) = CURDATE()
     ORDER BY s.id DESC LIMIT 8`
  );
  const [available] = await pool.query(
    `SELECT COUNT(*) AS total FROM (
       SELECT medicine_id FROM medicine_batches
       WHERE status = 'active' AND expiry_date >= CURDATE() AND quantity_available > 0
       GROUP BY medicine_id
     ) t`
  );

  const alerts = await inventoryService.alerts();

  return {
    scope: 'cashier',
    today,
    available_medicines: available[0].total,
    alerts: {
      counts: {
        low_stock: alerts.counts.low_stock,
        out_of_stock: alerts.counts.out_of_stock,
      },
      low_stock: alerts.low_stock.slice(0, 5),
      out_of_stock: alerts.out_of_stock.slice(0, 5),
    },
    recent_sales: recent,
  };
}

module.exports = { summary, cashierSummary };
