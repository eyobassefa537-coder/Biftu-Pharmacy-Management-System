const { pool } = require('../config/db');
const { ApiError } = require('../utils/errors');
const { hashPassword, passwordProblem } = require('../utils/passwords');
const { withTransaction, audit } = require('../utils/query');

const ROLES = ['owner', 'pharmacist', 'cashier', 'inventory_manager'];

function publicUser(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    role: row.role,
    role_id: row.role_id,
    is_active: Boolean(row.is_active),
    must_change_password: Boolean(row.must_change_password),
    last_login_at: row.last_login_at,
    created_at: row.created_at,
  };
}

async function roleId(name, queryRunner = pool) {
  const [rows] = await queryRunner.query('SELECT id FROM roles WHERE name = ?', [name]);
  if (rows.length === 0) throw new ApiError(400, 'The role is not valid.', 'bad_request');
  return rows[0].id;
}

async function list() {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.is_active, u.must_change_password,
            u.last_login_at, u.created_at, u.role_id, r.name AS role
     FROM users u JOIN roles r ON r.id = u.role_id
     ORDER BY u.id ASC`
  );
  return rows.map(publicUser);
}

async function get(id) {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.is_active, u.must_change_password,
            u.last_login_at, u.created_at, u.role_id, r.name AS role
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = ?`,
    [id]
  );
  if (rows.length === 0) throw new ApiError(404, 'Staff account not found.', 'not_found');
  return publicUser(rows[0]);
}

function cleanText(value, max) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.slice(0, max);
}

async function create(input, actor, ip) {
  const fullName = cleanText(input.full_name, 120);
  const username = cleanText(input.username, 60);
  const password = input.password;
  const role = input.role;

  if (!fullName) throw new ApiError(400, 'The full name is required.', 'bad_request');
  if (!username || !/^[A-Za-z0-9._-]+$/.test(username)) {
    throw new ApiError(400, 'The username is not valid.', 'bad_request');
  }
  if (!ROLES.includes(role)) throw new ApiError(400, 'The role is not valid.', 'bad_request');
  const problem = passwordProblem(password, { username, fullName });
  if (problem) throw new ApiError(400, problem, 'weak_password');

  const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
  if (existing.length > 0) throw new ApiError(409, 'This username is already used.', 'duplicate');

  const id = await withTransaction(async (conn) => {
    const rid = await roleId(role, conn);
    const hash = await hashPassword(password);
    const [result] = await conn.query(
      `INSERT INTO users (full_name, username, password_hash, role_id, is_active, must_change_password)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [fullName, username, hash, rid, input.is_active === false ? 0 : 1]
    );

    await audit(conn, {
      userId: actor.id,
      action: 'user.create',
      entity: 'users',
      entityId: result.insertId,
      newValues: { username, role },
      ip,
    });

    return result.insertId;
  });

  return get(id);
}

async function update(id, input, actor, ip) {
  const before = await get(id);

  const fullName = cleanText(input.full_name, 120);
  const username = cleanText(input.username, 60);
  const role = input.role;

  if (!fullName) throw new ApiError(400, 'The full name is required.', 'bad_request');
  if (!username || !/^[A-Za-z0-9._-]+$/.test(username)) {
    throw new ApiError(400, 'The username is not valid.', 'bad_request');
  }
  if (!ROLES.includes(role)) throw new ApiError(400, 'The role is not valid.', 'bad_request');

  if (Number(id) === Number(actor.id) && input.is_active === false) {
    throw new ApiError(400, 'You cannot disable your own account.', 'bad_request');
  }

  if (Number(id) === Number(actor.id) && role !== before.role) {
    throw new ApiError(400, 'You cannot change your own role.', 'bad_request');
  }

  if (before.role === 'owner' && role !== 'owner') {
    const [ownerRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'owner' AND u.is_active = 1`
    );
    if (Number(ownerRows[0].total) <= 1) {
      throw new ApiError(400, 'At least one active owner must remain.', 'bad_request');
    }
  }

  if (before.role === 'owner' && input.is_active === false) {
    const [ownerRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'owner' AND u.is_active = 1`
    );
    if (Number(ownerRows[0].total) <= 1) {
      throw new ApiError(400, 'At least one active owner must remain.', 'bad_request');
    }
  }

  if (username !== before.username) {
    const [existing] = await pool.query('SELECT id FROM users WHERE username = ? AND id <> ?', [username, id]);
    if (existing.length > 0) throw new ApiError(409, 'This username is already used.', 'duplicate');
  }

  const rid = await roleId(role);

  await pool.query(
    `UPDATE users SET full_name = ?, username = ?, role_id = ?, is_active = ? WHERE id = ?`,
    [fullName, username, rid, input.is_active === false ? 0 : 1, id]
  );

  await withTransaction((conn) =>
    audit(conn, {
      userId: actor.id,
      action: 'user.update',
      entity: 'users',
      entityId: id,
      oldValues: { username: before.username, role: before.role, is_active: before.is_active },
      newValues: { username, role, is_active: input.is_active !== false },
      ip,
    })
  );

  return get(id);
}

async function setStatus(id, active, actor, ip) {
  if (Number(id) === Number(actor.id) && !active) {
    throw new ApiError(400, 'You cannot disable your own account.', 'bad_request');
  }

  const before = await get(id);

  if (before.role === 'owner' && !active) {
    const [ownerRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'owner' AND u.is_active = 1`
    );
    if (Number(ownerRows[0].total) <= 1) {
      throw new ApiError(400, 'At least one active owner must remain.', 'bad_request');
    }
  }

  const [result] = await pool.query('UPDATE users SET is_active = ? WHERE id = ?', [active ? 1 : 0, id]);
  if (result.affectedRows === 0) throw new ApiError(404, 'Staff account not found.', 'not_found');

  await withTransaction((conn) =>
    audit(conn, {
      userId: actor.id,
      action: active ? 'user.enable' : 'user.disable',
      entity: 'users',
      entityId: id,
      oldValues: { is_active: before.is_active },
      newValues: { is_active: Boolean(active) },
      ip,
    })
  );

  return get(id);
}

async function resetPassword(id, newPassword, actor, ip) {
  const before = await get(id);
  const problem = passwordProblem(newPassword, {
    username: before.username,
    fullName: before.full_name,
  });
  if (problem) throw new ApiError(400, problem, 'weak_password');

  const hash = await hashPassword(newPassword);
  const [result] = await pool.query(
    'UPDATE users SET password_hash = ?, must_change_password = 1, password_changed_at = NOW() WHERE id = ?',
    [hash, id]
  );
  if (result.affectedRows === 0) throw new ApiError(404, 'Staff account not found.', 'not_found');

  await withTransaction((conn) =>
    audit(conn, {
      userId: actor.id,
      action: 'user.reset_password',
      entity: 'users',
      entityId: id,
      newValues: { must_change_password: true },
      ip,
    })
  );

  return get(id);
}

async function roles() {
  const [rows] = await pool.query(
    `SELECT r.id, r.name, r.label,
            GROUP_CONCAT(p.code ORDER BY p.code SEPARATOR ',') AS permissions
     FROM roles r
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id
     GROUP BY r.id, r.name, r.label
     ORDER BY r.id ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    label: row.label,
    permissions: row.permissions ? row.permissions.split(',') : [],
  }));
}

module.exports = {
  ROLES,
  list,
  get,
  create,
  update,
  setStatus,
  resetPassword,
  roles,
  publicUser,
};