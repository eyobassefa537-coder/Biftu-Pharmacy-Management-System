/*
 * Small query helpers shared by the pharmacy services.
 */
const { pool } = require('../config/db');

/* Page size and offset from a query string. Limits are fixed, so a client
   cannot ask for the whole table. */
function pageParams(query = {}, defaultLimit = 20, maxLimit = 100) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

/* A LIKE term with wildcards escaped, wrapped in % ... % */
function likeTerm(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/* Keep the page inside the real range. A page above the last page is moved
   to the last page, so a shorter list never shows an empty page. */
function clampPager(pager, total) {
  const pages = Math.max(1, Math.ceil(Number(total) / pager.limit));
  const page = Math.min(Math.max(1, Number(pager.page) || 1), pages);
  return { page, limit: pager.limit, offset: (page - 1) * pager.limit };
}

function pageResult(rows, total, { page, limit }) {
  return { data: rows, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

/* Run work inside one transaction. The work gets a connection and must use
   it for every query. A thrown error rolls back. */
async function withTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* The original error is the useful one. */
    }
    throw err;
  } finally {
    conn.release();
  }
}

/* A readable reference, for example RX-20261211-8F3A21. */
function reference(prefix) {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');
  const random = require('crypto').randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${stamp}-${random}`;
}

async function audit(conn, { userId, action, entity, entityId, oldValues, newValues, ip }) {
  await conn.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id, old_values, new_values, ip)
     VALUES ('user', ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId || null,
      action,
      entity,
      entityId || null,
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null,
      ip || null,
    ]
  );
}

module.exports = {
  pageParams,
  clampPager,
  likeTerm,
  pageResult,
  withTransaction,
  reference,
  audit,
};
