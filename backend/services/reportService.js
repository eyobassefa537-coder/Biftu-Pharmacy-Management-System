/*
 * Reports for the screen and for printing.
 * A report is a plain list plus a totals object. The browser prints it.
 */
const { pool } = require('../config/db');
const inventoryService = require('./inventoryService');

function dateRange(query) {
  const from = query.from || null;
  const to = query.to || null;
  return { from, to };
}

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

/* The completed refunds of one sale. It reads the refunds ledger once per
   sale, so a refund is never counted twice. */
const REFUND_OF_SALE = '(SELECT COALESCE(SUM(rf.amount), 0) FROM refunds rf WHERE rf.sale_id = s.id)';

/* Add the net value to a period row. */
function withNet(row) {
  const gross = money(row.gross_total);
  const refunded = money(row.refund_total);
  return { ...row, gross_total: gross, refund_total: refunded, net_total: money(gross - refunded) };
}

async function inventory() {
  const [rows] = await pool.query(
    `SELECT m.id, m.code, m.name, m.generic_name, m.unit,
            COALESCE(c.name, 'Uncategorised') AS category,
            COALESCE(st.qty, 0) AS quantity,
            m.min_stock_level, m.purchase_cost, m.selling_price,
            COALESCE(st.qty, 0) * m.purchase_cost AS cost_value,
            COALESCE(st.qty, 0) * m.selling_price AS retail_value,
            st.next_expiry
     FROM medicines m
     LEFT JOIN categories c ON c.id = m.category_id
     LEFT JOIN (
       SELECT medicine_id, SUM(quantity_available) AS qty, MIN(expiry_date) AS next_expiry
       FROM medicine_batches
       WHERE status = 'active' AND expiry_date >= CURDATE()
       GROUP BY medicine_id
     ) st ON st.medicine_id = m.id
     WHERE m.is_active = 1
     ORDER BY m.name ASC`
  );

  const totals = rows.reduce(
    (sum, row) => ({
      quantity: sum.quantity + Number(row.quantity),
      cost_value: sum.cost_value + Number(row.cost_value),
      retail_value: sum.retail_value + Number(row.retail_value),
    }),
    { quantity: 0, cost_value: 0, retail_value: 0 }
  );

  return { rows, totals };
}

async function lowStock() {
  const data = await inventoryService.alerts();
  return { rows: data.low_stock };
}

async function outOfStock() {
  const data = await inventoryService.alerts();
  return { rows: data.out_of_stock };
}

async function expired() {
  const data = await inventoryService.alerts();
  return { rows: data.expired };
}

async function expiring() {
  const data = await inventoryService.alerts();
  return { rows: data.expiring, alert_days: data.expiry_alert_days };
}

async function movements(query) {
  const { from, to } = dateRange(query);
  const params = [];
  const where = [];
  if (from) {
    where.push('DATE(sm.created_at) >= ?');
    params.push(from);
  }
  if (to) {
    where.push('DATE(sm.created_at) <= ?');
    params.push(to);
  }
  if (query.medicine_id) {
    where.push('sm.medicine_id = ?');
    params.push(query.medicine_id);
  }
  if (query.type) {
    where.push('sm.type = ?');
    params.push(query.type);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT sm.id, sm.created_at, m.code, m.name AS medicine_name, sm.type,
            sm.quantity_change, sm.quantity_before, sm.quantity_after, sm.reason,
            u.full_name AS staff_name, sm.reference_type, sm.reference_id
     FROM stock_movements sm
     JOIN medicines m ON m.id = sm.medicine_id
     LEFT JOIN users u ON u.id = sm.user_id
     ${whereSql}
     ORDER BY sm.id DESC LIMIT 5000`,
    params
  );

  const totals = rows.reduce(
    (sum, row) => {
      const change = Number(row.quantity_change);
      if (change > 0) sum.in += change;
      else sum.out += Math.abs(change);
      return sum;
    },
    { in: 0, out: 0 }
  );

  return { rows, totals };
}

async function sales(query) {
  const { from, to } = dateRange(query);
  const params = [];
  const where = [];
  if (from) {
    where.push('DATE(s.created_at) >= ?');
    params.push(from);
  }
  if (to) {
    where.push('DATE(s.created_at) <= ?');
    params.push(to);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT s.id, s.receipt_no, s.created_at, s.status, s.subtotal, s.discount, s.total,
            u.full_name AS staff_name,
            (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS line_count,
            ${REFUND_OF_SALE} AS refund_total
     FROM sales s LEFT JOIN users u ON u.id = s.staff_id
     ${whereSql} ORDER BY s.id DESC LIMIT 5000`,
    params
  );

  const periodSelect = (label) =>
    `SELECT ${label},
            COUNT(*) AS sale_count,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN s.total ELSE 0 END), 0) AS gross_total,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN ${REFUND_OF_SALE} ELSE 0 END), 0) AS refund_total
     FROM sales s ${whereSql}`;

  const [dailyRows] = await pool.query(
    `${periodSelect('DATE(s.created_at) AS day')}
     GROUP BY DATE(s.created_at) ORDER BY day DESC`,
    params
  );
  const [weeklyRows] = await pool.query(
    `${periodSelect(
      "YEARWEEK(s.created_at, 1) AS week_no, MIN(DATE(s.created_at)) AS week_start, MAX(DATE(s.created_at)) AS week_end"
    )}
     GROUP BY YEARWEEK(s.created_at, 1) ORDER BY week_no DESC`,
    params
  );
  const [monthlyRows] = await pool.query(
    `${periodSelect("DATE_FORMAT(s.created_at, '%Y-%m') AS month")}
     GROUP BY DATE_FORMAT(s.created_at, '%Y-%m') ORDER BY month DESC`,
    params
  );

  const daily = dailyRows.map(withNet);
  const weekly = weeklyRows.map(withNet);
  const monthly = monthlyRows.map(withNet);

  const [best] = await pool.query(
    `SELECT si.medicine_name, SUM(si.quantity) AS quantity, COALESCE(SUM(si.subtotal), 0) AS total
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     ${whereSql ? `${whereSql} AND s.status <> 'cancelled'` : "WHERE s.status <> 'cancelled'"}
     GROUP BY si.medicine_name ORDER BY quantity DESC LIMIT 10`,
    params
  );

  const totals = rows.reduce(
    (sum, row) => {
      if (row.status === 'cancelled') {
        sum.cancelled_count += 1;
        return sum;
      }
      sum.sale_count += 1;
      sum.subtotal += Number(row.subtotal);
      sum.discount += Number(row.discount);
      sum.gross_total += Number(row.total);
      sum.refund_total += Number(row.refund_total);
      return sum;
    },
    { sale_count: 0, cancelled_count: 0, subtotal: 0, discount: 0, gross_total: 0, refund_total: 0 }
  );

  totals.subtotal = money(totals.subtotal);
  totals.discount = money(totals.discount);
  totals.gross_total = money(totals.gross_total);
  totals.refund_total = money(totals.refund_total);
  /* `total` stays the net value, so the dashboard and the report agree. */
  totals.net_total = money(totals.gross_total - totals.refund_total);
  totals.total = totals.net_total;

  /* Each sale row shows the money of that sale: gross, refunded, net. */
  const saleRows = rows.map((row) => {
    const gross = money(row.total);
    const refunded = money(row.refund_total);
    return { ...row, gross_total: gross, refund_total: refunded, net_total: money(gross - refunded) };
  });

  return { rows: saleRows, totals, daily, weekly, monthly, best };
}

async function purchases(query) {
  const { from, to } = dateRange(query);
  const params = [];
  const where = [];
  if (from) {
    where.push('DATE(p.order_date) >= ?');
    params.push(from);
  }
  if (to) {
    where.push('DATE(p.order_date) <= ?');
    params.push(to);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT p.id, p.po_number, p.supplier_invoice_no, p.order_date, p.received_date,
            p.total, s.name AS supplier_name
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
     ${whereSql} ORDER BY p.id DESC LIMIT 5000`,
    params
  );

  const totals = rows.reduce(
    (sum, row) => ({ count: sum.count + 1, total: sum.total + Number(row.total) }),
    { count: 0, total: 0 }
  );

  return { rows, totals };
}

async function valuation() {
  return inventoryService.valuation();
}

module.exports = {
  inventory,
  lowStock,
  outOfStock,
  expired,
  expiring,
  movements,
  sales,
  purchases,
  valuation,
};
