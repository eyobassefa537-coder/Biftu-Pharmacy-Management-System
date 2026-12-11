const authService = require('../services/authService');
const loginActivity = require('../services/loginActivityService');
const permissionService = require('../services/permissionService');
const { createLoginLimiter } = require('../middleware/loginRateLimit');
const { asyncHandler, toInt } = require('../utils/async');
const { regenerate, save, destroy } = require('../utils/session');

const limiter = createLoginLimiter({ max: 8, windowMs: 15 * 60 * 1000 });

function loginKey(req, username) {
  return `${req.ip}|${String(username || '').toLowerCase()}`;
}

const login = asyncHandler(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const key = loginKey(req, username);

  if (limiter.isBlocked(key)) {
    const minutes = Math.round(limiter.windowMs / 60000);
    return res.status(429).json({ message: `Too many failed attempts. Try again in ${minutes} minutes.` });
  }

  try {
    const user = await authService.login({
      username,
      password: req.body.password,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    limiter.success(key);
    await regenerate(req);
    /* The session keeps the user id only. The first-login flag is read from
       the users table on every request, so it is always current. */
    req.session.staff = { id: user.id };
    await save(req);

    return res.json({ user, dashboard: authService.dashboardForRole(user.role) });
  } catch (err) {
    if (err.status === 401) limiter.failure(key);
    throw err;
  }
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

  const user = await authService.profile(req.staff.id);

  res.json({ message: 'Password changed.', user, dashboard: authService.dashboardForRole(user.role) });
});

const activity = asyncHandler(async (req, res) => {
  const limit = toInt(req.query.limit, 50, 1, 200);
  res.json({ data: await loginActivity.recent(limit) });
});

function resetLimiter() {
  limiter.reset();
}

module.exports = { login, me, logout, changePassword, activity, resetLimiter };
