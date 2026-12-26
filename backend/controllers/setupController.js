const setupService = require('../services/setupService');
const authService = require('../services/authService');
const { createLoginLimiter } = require('../middleware/loginRateLimit');
const { asyncHandler } = require('../utils/async');
const { tooMany } = require('../utils/errors');
const { regenerate, save } = require('../utils/session');

const limiter = createLoginLimiter({ max: 10, windowMs: 60 * 60 * 1000 });

const status = asyncHandler(async (req, res) => {
  res.json({ setupRequired: await setupService.setupRequired() });
});

const createOwner = asyncHandler(async (req, res) => {
  const key = String(req.ip);

  if (limiter.isBlocked(key)) {
    throw tooMany('Too many setup attempts. Try again in one hour.');
  }

  if (req.body.confirm_password !== undefined && req.body.confirm_password !== req.body.password) {
    return res.status(422).json({
      message: 'Please check the information you entered.',
      errors: [{ field: 'confirm_password', message: 'The two passwords are not the same.' }],
    });
  }

  try {
    const user = await setupService.createFirstOwner({
      fullName: String(req.body.full_name || '').trim(),
      username: String(req.body.username || '').trim(),
      password: req.body.password,
      ip: req.ip,
    });
    limiter.success(key);

    /* Sign the new owner in at once, so the browser goes straight to the
       dashboard. The session holds the user id only. */
    await regenerate(req);
    req.session.staff = { id: user.id };
    await save(req);

    return res.status(201).json({
      message: 'Administrator account created. You are signed in.',
      user: {
        id: user.id,
        full_name: user.full_name,
        username: user.username,
        role: user.role,
        must_change_password: false,
      },
      dashboard: authService.dashboardForRole(user.role),
    });
  } catch (err) {
    if (err.status === 409) limiter.failure(key);
    throw err;
  }
});

function resetLimiter() {
  limiter.reset();
}

module.exports = { status, createOwner, resetLimiter };
