/*
 * Local owner recovery.
 *
 * This service is used only by the terminal script
 * backend/database/reset-owner-password.js. It is not mounted on any route,
 * so the web application has no recovery endpoint that an attacker could
 * call. A person who can run this code already owns the computer and the
 * database.
 *
 * Rules:
 *  - an existing owner account is changed in place; no account is created,
 *  - the new password is checked with the same policy as a normal change,
 *  - only a bcrypt hash is stored,
 *  - the username can change, but it must be free and valid,
 *  - every change is written to the audit log,
 *  - the account is unlocked and its old sessions are removed.
 */
const { pool } = require('../config/db');
const { hashPassword, passwordProblem } = require('../utils/passwords');
const { ApiError } = require('../utils/errors');
const { audit } = require('../utils/query');

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,60}$/;

/* Owner accounts, with no hash and no secret. */
async function listOwners() {
  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.full_name, u.is_active, u.must_change_password,
            u.totp_enabled, u.locked_until, u.last_login_at, u.created_at
       FROM users u
       JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'owner'
      ORDER BY u.id ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    is_active: Boolean(row.is_active),
    must_change_password: Boolean(row.must_change_password),
    totp_enabled: Boolean(row.totp_enabled),
    locked: Boolean(row.locked_until && new Date(row.locked_until) > new Date()),
    locked_until: row.locked_until,
    last_login_at: row.last_login_at,
    created_at: row.created_at,
  }));
}

function cleanUsername(value) {
  return String(value || '').trim();
}

function checkUsername(value) {
  if (!USERNAME_PATTERN.test(value)) {
    throw new ApiError(
      400,
      'The username must have 3 to 60 characters: letters, numbers, dot, dash or underscore.',
      'invalid_username'
    );
  }
}

async function recover({ username, newUsername, newPassword, disableTwoFactor }) {
  const currentName = cleanUsername(username);
  if (!currentName) throw new ApiError(400, 'Give the owner username to recover.', 'bad_request');

  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.full_name, u.is_active, u.role_id,
            u.totp_enabled, r.name AS role
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.username = ?`,
    [currentName]
  );
  if (rows.length === 0) {
    throw new ApiError(404, `No account has the username "${currentName}".`, 'not_found');
  }

  const user = rows[0];
  if (user.role !== 'owner') {
    throw new ApiError(400, 'That account is not an owner. Recovery works on owner accounts only.', 'not_owner');
  }

  const wantedName = cleanUsername(newUsername) || user.username;
  checkUsername(wantedName);

  if (wantedName.toLowerCase() !== user.username.toLowerCase()) {
    const [taken] = await pool.query('SELECT id FROM users WHERE username = ? AND id <> ?', [
      wantedName,
      user.id,
    ]);
    if (taken.length > 0) {
      throw new ApiError(409, 'That username is already used by another account.', 'username_taken');
    }
  }

  const problem = passwordProblem(newPassword, {
    username: wantedName,
    fullName: user.full_name,
  });
  if (problem) throw new ApiError(400, problem, 'weak_password');

  /* The last active owner must stay an owner. If every owner is disabled,
     activating this one is the recovery: it keeps the system usable. */
  const [activeOwners] = await pool.query(
    `SELECT COUNT(*) AS total FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'owner' AND u.is_active = 1`
  );
  const keepActive = Number(activeOwners[0].total) === 0;

  const hash = await hashPassword(newPassword);
  const turnOff2fa = disableTwoFactor === true;
  const usernameChanged = wantedName !== user.username;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `UPDATE users
          SET username = ?, password_hash = ?, must_change_password = 0,
              is_active = 1, failed_login_count = 0, locked_until = NULL, lock_level = 0,
              totp_enabled = CASE WHEN ? THEN 0 ELSE totp_enabled END,
              totp_secret = CASE WHEN ? THEN NULL ELSE totp_secret END,
              totp_last_step = CASE WHEN ? THEN NULL ELSE totp_last_step END,
              password_changed_at = NOW()
        WHERE id = ?`,
      [wantedName, hash, turnOff2fa ? 1 : 0, turnOff2fa ? 1 : 0, turnOff2fa ? 1 : 0, user.id]
    );

    if (turnOff2fa) {
      await conn.query('DELETE FROM user_recovery_codes WHERE user_id = ?', [user.id]);
    }

    /* Old browsers must not keep a session for this account. All local staff
       sessions are cleared: a recovery is a security event. */
    await conn.query('DELETE FROM sessions');

    await audit(conn, {
      userId: null,
      action: 'owner.recover',
      entity: 'users',
      entityId: user.id,
      oldValues: {
        username: user.username,
        active: Boolean(user.is_active),
        two_factor: Boolean(user.totp_enabled),
      },
      newValues: {
        username: wantedName,
        two_factor: turnOff2fa ? false : Boolean(user.totp_enabled),
        sessions_cleared: true,
        local_console: true,
        kept_active_for_recovery: keepActive,
      },
    });

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return {
    id: user.id,
    username: wantedName,
    username_changed: usernameChanged,
    two_factor_disabled: turnOff2fa,
    sessions_cleared: true,
  };
}

module.exports = { listOwners, recover, USERNAME_PATTERN };
