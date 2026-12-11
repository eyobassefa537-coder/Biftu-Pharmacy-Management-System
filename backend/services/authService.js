const { pool } = require('../config/db');
const { ApiError } = require('../utils/errors');
const { hashPassword, verifyPassword, burnTime, passwordProblem } = require('../utils/passwords');
const loginActivity = require('./loginActivityService');

const BAD_LOGIN = 'The username or password is not correct.';

/* One dashboard serves every role today. Add role pages here when they exist. */
const ROLE_DASHBOARD = {
  owner: '/dashboard.html',
  admin: '/dashboard.html',
  pharmacist: '/dashboard.html',
  cashier: '/dashboard.html',
  inventory_manager: '/dashboard.html',
};

function dashboardForRole(role) {
  return ROLE_DASHBOARD[role] || '/dashboard.html';
}

function publicUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    username: user.username,
    role: user.role,
    role_id: user.role_id,
    must_change_password: Boolean(user.must_change_password),
  };
}

async function login({ username, password, ip, userAgent }) {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.password_hash, u.is_active,
            u.must_change_password, u.role_id, r.name AS role
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.username = ?`,
    [username]
  );
  const user = rows[0];

  if (!user) {
    await burnTime(password);
    await loginActivity.record({ actorType: 'user', username, success: false, ip, userAgent });
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok || !user.is_active) {
    await loginActivity.record({ actorType: 'user', username, success: false, ip, userAgent });
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  await loginActivity.record({
    actorType: 'user',
    actorId: user.id,
    username: user.username,
    success: true,
    ip,
    userAgent,
  });

  return publicUser(user);
}

async function changePassword(userId, currentPassword, newPassword) {
  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [userId]);
  if (rows.length === 0) throw new ApiError(404, 'User not found.', 'not_found');

  const ok = await verifyPassword(currentPassword, rows[0].password_hash);
  if (!ok) throw new ApiError(400, 'The current password is not correct.', 'wrong_password');

  const problem = passwordProblem(newPassword);
  if (problem) throw new ApiError(400, problem, 'weak_password');
  if (currentPassword === newPassword) {
    throw new ApiError(400, 'The new password must be different.', 'same_password');
  }

  const hash = await hashPassword(newPassword);
  await pool.query('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [
    hash,
    userId,
  ]);
  await pool.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id)
     VALUES ('user', ?, 'password.change', 'users', ?)`,
    [userId, userId]
  );

  return true;
}

async function profile(userId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.must_change_password, u.role_id, r.name AS role
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = ?`,
    [userId]
  );
  if (rows.length === 0) throw new ApiError(404, 'User not found.', 'not_found');
  return publicUser(rows[0]);
}

module.exports = { login, changePassword, profile, publicUser, dashboardForRole };
