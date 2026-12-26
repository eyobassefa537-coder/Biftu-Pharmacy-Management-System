/*
 * Staff view of the customer accounts.
 *
 * Only a role with customers.view can read this. The password hash is never
 * selected. A customer sees only their own record through /api/customer,
 * never through this service.
 */
const { pool } = require('../config/db');
const { pageParams, clampPager, likeTerm, pageResult, audit } = require('../utils/query');
const { ApiError } = require('../utils/errors');

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

const REFUND_OF_SALE = '(SELECT COALESCE(SUM(rf.amount), 0) FROM refunds rf WHERE rf.sale_id = s.id)';

async function list(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  const term = likeTerm(query.q);
  if (term) {
    where.push('(c.full_name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)');
    params.push(term, term, term);
  }
  if (query.active === '1' || query.active === '0') {
    where.push('c.is_active = ?');
    params.push(Number(query.active));
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM customers c ${whereSql}`, params);
  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT c.id, c.full_name, c.phone, c.email, c.address, c.is_active,
            c.last_login_at, c.created_at,
            COALESCE(st.sale_count, 0) AS sale_count,
            COALESCE(st.spent, 0) AS total_spent,
            st.last_purchase
     FROM customers c
     LEFT JOIN (
       SELECT s.customer_id,
              COUNT(*) AS sale_count,
              SUM(CASE WHEN s.status <> 'cancelled' THEN s.total ELSE 0 END) AS spent,
              MAX(s.created_at) AS last_purchase
       FROM sales s
       WHERE s.customer_id IS NOT NULL AND s.status <> 'cancelled'
       GROUP BY s.customer_id
     ) st ON st.customer_id = c.id
     ${whereSql}
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  const result = pageResult(
    rows.map((row) => ({
      ...row,
      is_active: Boolean(row.is_active),
      sale_count: Number(row.sale_count),
      total_spent: money(row.total_spent),
    })),
    countRows[0].total,
    page
  );

  /* A count that is safe to show on a dashboard: no personal data. */
  const [statRows] = await pool.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(is_active = 1), 0) AS active
     FROM customers`
  );
  result.summary = {
    total: Number(statRows[0].total),
    active: Number(statRows[0].active),
  };
  return result;
}

async function getById(id, user, ip) {
  const [rows] = await pool.query(
    `SELECT c.id, c.full_name, c.phone, c.email, c.address, c.is_active,
            c.last_login_at, c.created_at, c.updated_at
     FROM customers c WHERE c.id = ?`,
    [id]
  );
  if (rows.length === 0) throw new ApiError(404, 'Customer not found.', 'not_found');

  const [sales] = await pool.query(
    `SELECT s.id, s.receipt_no, s.created_at, s.status, s.payment_status,
            s.subtotal, s.discount, s.vat_amount, s.total,
            ${REFUND_OF_SALE} AS refund_total,
            (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS line_count
     FROM sales s
     WHERE s.customer_id = ?
     ORDER BY s.id DESC
     LIMIT 50`,
    [id]
  );

  const [totals] = await pool.query(
    `SELECT COUNT(*) AS sale_count,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN s.total ELSE 0 END), 0) AS total_spent,
            MAX(s.created_at) AS last_purchase
     FROM sales s WHERE s.customer_id = ?`,
    [id]
  );

  /* Reading a customer record is a private action; it is written to the
     audit log so the owner can see who looked. */
  const conn = await pool.getConnection();
  try {
    await audit(conn, {
      userId: user ? user.id : null,
      action: 'customer.view',
      entity: 'customers',
      entityId: Number(id),
      ip,
    });
  } finally {
    conn.release();
  }

  return {
    ...rows[0],
    is_active: Boolean(rows[0].is_active),
    sales: sales.map((sale) => {
      const refunded = money(sale.refund_total);
      return {
        ...sale,
        refund_total: refunded,
        net_total: money(Number(sale.total) - refunded),
      };
    }),
    summary: {
      sale_count: Number(totals[0].sale_count),
      total_spent: money(totals[0].total_spent),
      last_purchase: totals[0].last_purchase,
    },
  };
}

module.exports = { list, getById };
