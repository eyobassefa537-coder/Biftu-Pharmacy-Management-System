const authService = require('../services/authService');
const loginActivity = require('../services/loginActivityService');
const permissionService = require('../services/permissionService');
const sessionService = require('../services/sessionService');
const { createLoginLimiter } = require('../middleware/loginRateLimit');
const { asyncHandler, toInt } = require('../utils/async');
const { ApiError } = require('../utils/errors');
const { regenerate, save, destroy } = require('../utils/session');

const limiter = createLoginLimiter({ max: 8, windowMs: 15 * 60 * 1000 });
/* Wrong 2FA codes are counted per IP, so a stolen password cannot be used to
   guess a code without a limit. */
const twoFactorLimiter = createLoginLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

/* A half-done 2FA sign-in may be finished for five minutes. */
const PENDING_2FA_MS = 5 * 60 * 1000;

function loginKey(req, username) {
  return `${req.ip}|${String(username || '').toLowerCase()}`;
}

function staffSessionData(user, req) {
  return {
    id: user.id,
    ip: req.ip,
    userAgent: String(req.get('user-agent') || '').slice(0, 255),
    createdAt: Date.now(),
    lastActivity: Date.now(),
  };
}

const login = asyncHandler(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const key = loginKey(req, username);

  if (limiter.isBlocked(key)) {
    const minutes = Math.round(limiter.windowMs / 60000);
    return res.status(429).json({ message: `Too many failed attempts. Try again in ${minutes} minutes.` });
  }

  try {
    const result = await authService.login({
      username,
      password: req.body.password,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    limiter.success(key);

    /* 2FA account: a correct password alone opens no staff session. */
    if (result.twoFactorRequired) {
      await regenerate(req);
      req.session.pending2fa = {
        userId: result.userId,
        username: result.username,
        createdAt: Date.now(),
      };
      await save(req);
      return res.json({
        twoFactorRequired: true,
        username: result.username,
        message: 'Enter the 6-digit code from your authenticator app.',
      });
    }

    await regenerate(req);
    /* The session keeps the user id only. The first-login flag is read from
       the users table on every request, so it is always current. */
    req.session.staff = staffSessionData(result.user, req);
    await save(req);

    return res.json({ user: result.user, dashboard: result.dashboard });
  } catch (err) {
    if (err.status === 401) limiter.failure(key);
    throw err;
  }
});

async function finishSecondFactor(req, res, { code, recoveryCode }) {
  const key = `${req.ip}|2fa`;
  if (twoFactorLimiter.isBlocked(key)) {
    await destroy(req);
    throw new ApiError(429, 'Too many wrong codes. Sign in again in 15 minutes.', 'too_many_attempts');
  }

  try {
    const result = await completeSecondFactorLogin(req, res, { code, recoveryCode });
    twoFactorLimiter.success(key);
    return result;
  } catch (err) {
    /* A wrong code, a missing sign-in and an expired sign-in all count, so
       the counter cannot be avoided by clearing the session. */
    if (err.status === 401) twoFactorLimiter.failure(key);
    throw err;
  }
}

async function completeSecondFactorLogin(req, res, { code, recoveryCode }) {
  const pending = req.session && req.session.pending2fa;
  if (!pending) {
    await destroy(req);
    throw new ApiError(401, 'Start the sign-in again.', 'no_pending_login');
  }
  if (Date.now() - Number(pending.createdAt) > PENDING_2FA_MS) {
    await destroy(req);
    throw new ApiError(401, 'The sign-in took too long. Start again.', 'pending_expired');
  }

  const result = await authService.completeSecondFactor({
    userId: pending.userId,
    code,
    recoveryCode,
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });

  await regenerate(req);
  req.session.staff = staffSessionData(result.user, req);
  await save(req);

  return result;
}

const verifyTwoFactor = asyncHandler(async (req, res) => {
  const result = await finishSecondFactor(req, res, {
    code: req.body.code,
    recoveryCode: null,
  });
  res.json({ user: result.user, dashboard: result.dashboard });
});

const recoverTwoFactor = asyncHandler(async (req, res) => {
  const result = await finishSecondFactor(req, res, {
    code: null,
    recoveryCode: req.body.recovery_code,
  });
  res.json({ user: result.user, dashboard: result.dashboard });
});

const me = asyncHandler(async (req, res) => {
  const user = authService.publicUser(req.staff);
  const permissions = await permissionService.codesForRole(req.staff.role_id);
  res.json({ user, permissions });
});

const logout = asyncHandler(async (req, res) => {
  await destroy(req);
  res.clearCookie('biftu.sid');
  res.status(204).end();
});

const changePassword = asyncHandler(async (req, res) => {
  await authService.changePassword(req.staff.id, req.body.currentPassword, req.body.newPassword);

  /* A new password signs every other browser out of this account. */
  const store = req.app.locals.sessionStores.staff;
  await sessionService.revokeOthers(store, req.staff.id, req.sessionID);

  const user = await authService.profile(req.staff.id);

  res.json({ message: 'Password changed.', user, dashboard: authService.dashboardForRole(user.role) });
});

const activity = asyncHandler(async (req, res) => {
  const limit = toInt(req.query.limit, 50, 1, 200);
  res.json({ data: await loginActivity.recent(limit) });
});

function resetLimiter() {
  limiter.reset();
  twoFactorLimiter.reset();
}

module.exports = {
  login,
  verifyTwoFactor,
  recoverTwoFactor,
  me,
  logout,
  changePassword,
  activity,
  resetLimiter,
};
