const customerAuthService = require('../services/customerAuthService');
const { createLoginLimiter } = require('../middleware/loginRateLimit');
const { asyncHandler } = require('../utils/async');
const { regenerate, save, destroy } = require('../utils/session');

const limiter = createLoginLimiter({ max: 8, windowMs: 15 * 60 * 1000 });
const registrationLimiter = createLoginLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

function loginKey(req, phone) {
  return `${req.ip}|${String(phone || '').toLowerCase()}`;
}

const register = asyncHandler(async (req, res) => {
  const customer = await customerAuthService.register({
    fullName: String(req.body.full_name || '').trim(),
    phone: req.body.phone,
    password: req.body.password,
  });
  res.status(201).json({ customer });
});

const login = asyncHandler(async (req, res) => {
  const phone = String(req.body.phone || '').trim();
  const key = loginKey(req, phone);

  if (limiter.isBlocked(key)) {
    const minutes = Math.round(limiter.windowMs / 60000);
    return res.status(429).json({ message: `Too many failed attempts. Try again in ${minutes} minutes.` });
  }

  try {
    const customer = await customerAuthService.login({
      phone,
      password: req.body.password,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    limiter.success(key);
    await regenerate(req);
    req.session.customer = { id: customer.id };
    await save(req);

    return res.json({ customer });
  } catch (err) {
    if (err.status === 401) limiter.failure(key);
    throw err;
  }
});

const me = asyncHandler(async (req, res) => {
  res.json({ customer: await customerAuthService.profile(req.customer.id) });
});

const logout = asyncHandler(async (req, res) => {
  await destroy(req);
  res.clearCookie('biftu.cust.sid');
  res.status(204).end();
});

function registrationRateLimit(req, res, next) {
  const key = `register:${req.ip}`;

  if (registrationLimiter.isBlocked(key)) {
    const minutes = Math.round(registrationLimiter.windowMs / 60000);
    return res.status(429).json({
      message: `Too many registration attempts. Try again in ${minutes} minutes.`,
    });
  }

  registrationLimiter.failure(key);
  return next();
}

function resetLimiter() {
  limiter.reset();
  registrationLimiter.reset();
}

module.exports = { register, login, me, logout, resetLimiter, registrationRateLimit };
