/*
 * First owner setup.
 *
 * The pharmacy must have at least one active owner account. When there is
 * none, the setup page can create it once. A second attempt is refused, so a
 * stranger cannot add another owner later.
 *
 * The password is hashed only after the transaction proves that no owner
 * exists, so a refused request does no expensive work.
 */
const { pool } = require('../config/db');
const { hashPassword } = require('../utils/passwords');
const { ApiError, conflict } = require('../utils/errors');

const OWNER_ROLE = 'owner';

async function setupRequired() {
  const [rows] = await pool.query(
    `SELECT u.id
       FROM users u
       JOIN roles r ON r.id = u.role_id
      WHERE r.name = ? AND u.is_active = 1
      LIMIT 1`,
    [OWNER_ROLE]
  );
  return rows.length === 0;
}

async function createFirstOwner({ fullName, username, password, ip }) {
  const passwordHash = await hashPassword(password);
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    /* The row lock keeps two setup requests apart: the second one waits,
       then sees the owner that the first one made. */
    const [owners] = await conn.query(
      `SELECT u.id
         FROM users u
         JOIN roles r ON r.id = u.role_id
        WHERE r.name = ? AND u.is_active = 1
        FOR UPDATE`,
      [OWNER_ROLE]
    );
    if (owners.length > 0) {
      throw conflict('An administrator account already exists. Sign in instead.');
    }

    const [roleRows] = await conn.query('SELECT id FROM roles WHERE name = ?', [OWNER_ROLE]);
    if (roleRows.length === 0) {
      throw new ApiError(503, 'The owner role is missing. Run the database migrations.', 'role_missing');
    }

    const [sameName] = await conn.query('SELECT id FROM users WHERE username = ?', [username]);
    if (sameName.length > 0) {
      throw conflict('That username is already used. Choose another one.');
    }

    const [result] = await conn.query(
      `INSERT INTO users (full_name, username, password_hash, role_id, is_active,
                          must_change_password, password_changed_at)
       VALUES (?, ?, ?, ?, 1, 0, NOW())`,
      [fullName, username, passwordHash, roleRows[0].id]
    );

    await conn.query(
      `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id, new_values, ip)
       VALUES ('system', NULL, 'owner.setup', 'users', ?, ?, ?)`,
      [
        result.insertId,
        JSON.stringify({ username, role: OWNER_ROLE }),
        ip || null,
      ]
    );

    await conn.commit();
    return { id: result.insertId, full_name: fullName, username, role: OWNER_ROLE };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { setupRequired, createFirstOwner };
