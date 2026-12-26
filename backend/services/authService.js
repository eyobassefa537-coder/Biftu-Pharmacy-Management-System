const { pool } = require('../config/db');
const { ApiError } = require('../utils/errors');
const {
  hashPassword,
  verifyPassword,
  burnTime,
  passwordProblem,
  STAFF_MIN_LENGTH,
} = require('../utils/passwords');
const loginActivity = require('./loginActivityService');
const accountLock = require('./accountLockService');
const totp = require('./totpService');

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

const USER_COLUMNS = `u.id, u.full_name, u.username, u.password_hash, u.is_active,
            u.must_change_password, u.role_id, u.locked_until, u.totp_enabled,
            u.session_timeout_minutes, r.name AS role`;

async function userById(id) {
  const [rows] = await pool.query(
    `SELECT ${USER_COLUMNS}
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.id = ?`,
    [id]
  );
  return rows[0] || null;
}

/*
 * Step one: username and password.
 *
 * A correct password on a 2FA account does not open a staff session yet.
 * The caller gets twoFactorRequired and must send a code to complete it.
 */
async function login({ username, password, ip, userAgent }) {
  const [rows] = await pool.query(
    `SELECT ${USER_COLUMNS}
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.username = ?`,
    [username]
  );
  const user = rows[0];

  if (!user) {
    await burnTime(password);
    await loginActivity.record({
      actorType: 'user',
      username,
      success: false,
      ip,
      userAgent,
      reason: 'unknown_user',
    });
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  const lock = await accountLock.isLocked(user);
  if (lock.locked) {
    await loginActivity.record({
      actorType: 'user',
      username: user.username,
      success: false,
      ip,
      userAgent,
      reason: 'locked',
    });
    throw new ApiError(
      429,
      `This account is locked. Try again in ${lock.minutes} minutes.`,
      'account_locked'
    );
  }

  const overLimit = await accountLock.lockIfOverLimit(user.id);
  if (overLimit.locked) {
    await loginActivity.record({
      actorType: 'user',
      username: user.username,
      success: false,
      ip,
      userAgent,
      reason: 'lock_triggered',
    });
    throw new ApiError(
      429,
      `This account is locked. Try again in ${overLimit.minutes} minutes.`,
      'account_locked'
    );
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    const state = await accountLock.registerFailure(user.id);
    await loginActivity.record({
      actorType: 'user',
      username: user.username,
      success: false,
      ip,
      userAgent,
      reason: state.locked ? 'lock_triggered' : 'bad_password',
    });
    if (state.locked) {
      throw new ApiError(
        429,
        `Too many failed attempts. This account is locked for ${state.minutes} minutes.`,
        'account_locked'
      );
    }
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  if (!user.is_active) {
    await loginActivity.record({
      actorType: 'user',
      username: user.username,
      success: false,
      ip,
      userAgent,
      reason: 'inactive',
    });
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  if (user.totp_enabled) {
    return {
      twoFactorRequired: true,
      userId: user.id,
      username: user.username,
    };
  }

  await finishLogin(user, { ip, userAgent });
  return { twoFactorRequired: false, user: publicUser(user), dashboard: dashboardForRole(user.role) };
}

/* Step two: the authenticator code, or one recovery code. */
async function completeSecondFactor({ userId, code, recoveryCode, ip, userAgent }) {
  const user = await userById(userId);
  if (!user || !user.is_active) {
    throw new ApiError(401, 'Your sign-in has ended. Start again.', 'no_pending_login');
  }

  const ok = recoveryCode
    ? await totp.useRecoveryCode(user.id, recoveryCode)
    : await totp.verifyForUser(user.id, code);

  if (!ok) {
    const state = await accountLock.registerFailure(user.id);
    await loginActivity.record({
      actorType: 'user',
      username: user.username,
      success: false,
      ip,
      userAgent,
      reason: recoveryCode ? 'bad_recovery_code' : 'bad_2fa_code',
    });
    if (state.locked) {
      throw new ApiError(
        429,
        `Too many failed attempts. This account is locked for ${state.minutes} minutes.`,
        'account_locked'
      );
    }
    throw new ApiError(
      401,
      recoveryCode ? 'The recovery code is not correct.' : 'The code is not correct.',
      'bad_code'
    );
  }

  await finishLogin(user, { ip, userAgent });
  return { user: publicUser(user), dashboard: dashboardForRole(user.role) };
}

async function finishLogin(user, { ip, userAgent }) {
  await accountLock.clearFailures(user.id);
  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  await loginActivity.record({
    actorType: 'user',
    actorId: user.id,
    username: user.username,
    success: true,
    ip,
    userAgent,
    reason: 'ok',
  });
}

async function changePassword(userId, currentPassword, newPassword) {
  const [rows] = await pool.query(
    'SELECT password_hash, username, full_name FROM users WHERE id = ?',
    [userId]
  );
  if (rows.length === 0) throw new ApiError(404, 'User not found.', 'not_found');
  const user = rows[0];

  const ok = await verifyPassword(currentPassword, user.password_hash);
  if (!ok) throw new ApiError(400, 'The current password is not correct.', 'wrong_password');

  const problem = passwordProblem(newPassword, {
    minLength: STAFF_MIN_LENGTH,
    username: user.username,
    fullName: user.full_name,
  });
  if (problem) throw new ApiError(400, problem, 'weak_password');
  if (currentPassword === newPassword) {
    throw new ApiError(400, 'The new password must be different.', 'same_password');
  }

  const hash = await hashPassword(newPassword);
  await pool.query(
    `UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = NOW()
      WHERE id = ?`,
    [hash, userId]
  );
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

module.exports = {
  login,
  completeSecondFactor,
  changePassword,
  profile,
  publicUser,
  dashboardForRole,
  userById,
};
