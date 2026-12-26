const { pool } = require('../config/db');
const { asyncHandler } = require('../utils/async');
const { ApiError } = require('../utils/errors');
const { withTransaction, audit } = require('../utils/query');
const sessionService = require('../services/sessionService');
const loginActivity = require('../services/loginActivityService');
const totpService = require('../services/totpService');
const { STAFF_MIN_LENGTH } = require('../utils/passwords');

const MIN_TIMEOUT = 5;
const MAX_TIMEOUT = 480;

async function accountRow(userId) {
  const [rows] = await pool.query(
    `SELECT id, full_name, username, session_timeout_minutes, password_changed_at, totp_enabled
       FROM users WHERE id = ?`,
    [userId]
  );
  if (rows.length === 0) throw new ApiError(404, 'Staff account not found.', 'not_found');
  return rows[0];
}

const updateProfile = asyncHandler(async (req, res) => {
  const { full_name, username } = req.body;
  const before = await accountRow(req.staff.id);

  const [dup] = await pool.query(
    'SELECT id FROM users WHERE username = ? AND id <> ?',
    [username, req.staff.id]
  );
  if (dup.length > 0) throw new ApiError(409, 'That username is already in use.', 'duplicate_username');

  await withTransaction(async (conn) => {
    await conn.query(
      'UPDATE users SET full_name = ?, username = ? WHERE id = ?',
      [full_name, username, req.staff.id]
    );
    await audit(conn, {
      userId: req.staff.id,
      action: 'security.profile.update',
      entity: 'users',
      entityId: req.staff.id,
      oldValues: { full_name: before.full_name, username: before.username },
      newValues: { full_name, username },
      ip: req.ip,
    });
  });

  res.json({ message: 'Account details saved.', full_name, username });
});

const status = asyncHandler(async (req, res) => {
  const account = await accountRow(req.staff.id);
  console.error('STATUS account done');
  const twoFactor = await totpService.status(req.staff.id);

  res.json({
    two_factor: twoFactor,
    session_timeout_minutes: Number(account.session_timeout_minutes) || 30,
    password_changed_at: account.password_changed_at,
    password_policy: {
      min_length: STAFF_MIN_LENGTH,
      needs_uppercase: true,
      needs_lowercase: true,
      needs_number: true,
      needs_symbol: true,
    },
  });
});

const sessions = asyncHandler(async (req, res) => {
  const store = req.app.locals.sessionStores.staff;
  const list = await sessionService.listForUser(store, req.staff.id, req.sessionID);
  res.json({ data: list });
});

const revokeSession = asyncHandler(async (req, res) => {
  const store = req.app.locals.sessionStores.staff;
  const result = await sessionService.revoke(store, req.staff.id, String(req.params.id), req.sessionID);

  if (!result.revoked) throw new ApiError(404, 'That session is not active.', 'not_found');

  await withTransaction((conn) =>
    audit(conn, {
      userId: req.staff.id,
      action: 'security.session.revoke',
      entity: 'users',
      entityId: req.staff.id,
      newValues: { session: String(req.params.id), current: result.current },
      ip: req.ip,
    })
  );

  if (result.current) {
    res.clearCookie('biftu.sid');
    return res.status(204).end();
  }
  return res.json({ message: 'Session signed out.' });
});

const revokeOtherSessions = asyncHandler(async (req, res) => {
  const store = req.app.locals.sessionStores.staff;
  const count = await sessionService.revokeOthers(store, req.staff.id, req.sessionID);

  await withTransaction((conn) =>
    audit(conn, {
      userId: req.staff.id,
      action: 'security.session.revoke_others',
      entity: 'users',
      entityId: req.staff.id,
      newValues: { revoked: count },
      ip: req.ip,
    })
  );

  res.json({ message: count === 0 ? 'No other session was active.' : `${count} session(s) signed out.`, revoked: count });
});

const setSessionTimeout = asyncHandler(async (req, res) => {
  const minutes = Number(req.body.minutes);
  if (!Number.isInteger(minutes) || minutes < MIN_TIMEOUT || minutes > MAX_TIMEOUT) {
    throw new ApiError(400, `Choose a timeout from ${MIN_TIMEOUT} to ${MAX_TIMEOUT} minutes.`, 'bad_request');
  }

  const before = await accountRow(req.staff.id);
  await pool.query('UPDATE users SET session_timeout_minutes = ? WHERE id = ?', [minutes, req.staff.id]);

  await withTransaction((conn) =>
    audit(conn, {
      userId: req.staff.id,
      action: 'security.timeout.change',
      entity: 'users',
      entityId: req.staff.id,
      oldValues: { session_timeout_minutes: Number(before.session_timeout_minutes) },
      newValues: { session_timeout_minutes: minutes },
      ip: req.ip,
    })
  );

  res.json({ message: 'Session timeout saved.', session_timeout_minutes: minutes });
});

const loginHistory = asyncHandler(async (req, res) => {
  res.json({ data: await loginActivity.recentForUser(req.staff.id, req.staff.username, 30) });
});

const setupTwoFactor = asyncHandler(async (req, res) => {
  const setup = await totpService.startSetup(req.staff.id);
  res.json(setup);
});

const enableTwoFactor = asyncHandler(async (req, res) => {
  const codes = await totpService.enable(req.staff.id, req.body.code);
  res.json({
    message: 'Two-factor authentication is on. Keep the recovery codes in a safe place.',
    recovery_codes: codes,
  });
});

const disableTwoFactor = asyncHandler(async (req, res) => {
  const ok = await totpService.verifyForUser(req.staff.id, req.body.code);
  if (!ok) throw new ApiError(400, 'The code is not correct.', 'bad_code');

  await totpService.disable(req.staff.id);
  res.json({ message: 'Two-factor authentication is off.' });
});

const regenerateRecoveryCodes = asyncHandler(async (req, res) => {
  const account = await accountRow(req.staff.id);
  if (!account.totp_enabled) {
    throw new ApiError(400, 'Turn on two-factor authentication first.', '2fa_off');
  }

  const codes = await totpService.issueRecoveryCodes(req.staff.id);
  await withTransaction((conn) =>
    audit(conn, {
      userId: req.staff.id,
      action: 'security.recovery_codes.create',
      entity: 'users',
      entityId: req.staff.id,
      newValues: { count: codes.length },
      ip: req.ip,
    })
  );

  res.json({ message: 'New recovery codes made. The old codes no longer work.', recovery_codes: codes });
});

module.exports = {
  updateProfile,
  status,
  sessions,
  revokeSession,
  revokeOtherSessions,
  setSessionTimeout,
  loginHistory,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  regenerateRecoveryCodes,
};
