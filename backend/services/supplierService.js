/* Supplier records. A supplier with purchases is never deleted. */
const { pool } = require('../config/db');
const { pageParams, clampPager, likeTerm, pageResult, withTransaction, audit } = require('../utils/query');
const { ApiError } = require('../utils/errors');

function text(value, max) {
  if (value === undefined || value === null) return null;
  const out = String(value).trim();
  return out ? out.slice(0, max) : null;
}

async function list(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  const term = likeTerm(query.q);
  if (term) {
    where.push('(s.name LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ? OR s.email LIKE ?)');
    params.push(term, term, term, term);
  }
  if (query.active === '0') where.push('s.is_active = 0');
  if (query.active === '1') where.push('s.is_active = 1');

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM suppliers s ${whereSql}`, params);
  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT s.id, s.name, s.contact_person, s.phone, s.email, s.address, s.business_info,
            s.notes, s.is_active, s.created_at,
            (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_count,
            (SELECT COALESCE(SUM(p.total), 0) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_total
     FROM suppliers s ${whereSql} ORDER BY s.name ASC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  return pageResult(
    rows.map((row) => ({ ...row, is_active: Boolean(row.is_active) })),
    countRows[0].total,
    page
  );
}

async function getById(id) {
  const [rows] = await pool.query('SELECT * FROM suppliers WHERE id = ?', [id]);
  if (rows.length === 0) throw new ApiError(404, 'Supplier not found.', 'not_found');
  return { ...rows[0], is_active: Boolean(rows[0].is_active) };
}

async function create(input, user, ip) {
  const name = text(input.name, 150);
  if (!name) throw new ApiError(400, 'The supplier name is required.', 'bad_request');

  const [result] = await pool.query(
    `INSERT INTO suppliers (name, contact_person, phone, email, address, business_info, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      name,
      text(input.contact_person, 120),
      text(input.phone, 40),
      text(input.email, 120),
      text(input.address, 255),
      text(input.business_info, 255),
      text(input.notes, 500),
    ]
  );

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: 'supplier.create',
      entity: 'suppliers',
      entityId: result.insertId,
      newValues: { name },
      ip,
    })
  );

  return getById(result.insertId);
}

async function update(id, input, user, ip) {
  const name = text(input.name, 150);
  if (!name) throw new ApiError(400, 'The supplier name is required.', 'bad_request');

  const [result] = await pool.query(
    `UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?,
       business_info = ?, notes = ?, is_active = ?
     WHERE id = ?`,
    [
      name,
      text(input.contact_person, 120),
      text(input.phone, 40),
      text(input.email, 120),
      text(input.address, 255),
      text(input.business_info, 255),
      text(input.notes, 500),
      input.is_active === false ? 0 : 1,
      id,
    ]
  );
  if (result.affectedRows === 0) throw new ApiError(404, 'Supplier not found.', 'not_found');

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: 'supplier.update',
      entity: 'suppliers',
      entityId: id,
      newValues: { name },
      ip,
    })
  );

  return getById(id);
}

module.exports = { list, getById, create, update };
