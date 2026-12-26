const { pool } = require('../config/db');
const permissionService = require('../services/permissionService');
const { ApiError, unauthorized, forbidden } = require('../utils/errors');
const { destroy } = require('../utils/session');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/*
 * The role, the active flag and the idle timeout are read from the database
 * on every request, so a change in the database takes effect at once.
 *
 * The session also keeps the time of the last request. When more than the
 * account timeout has passed, the session ends and the request is refused.
 */
async function currentStaff(req) {
  if (!req.session || !req.session.staff) return null;

  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.is_active, u.must_change_password,
            u.role_id, u.totp_enabled, u.session_timeout_minutes, r.name AS role
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = ?`,
    [req.session.staff.id]
  );

  const staff = rows[0];
  if (!staff || !staff.is_active) return null;

  const timeoutMinutes = Math.min(480, Math.max(1, Number(staff.session_timeout_minutes) || 30));
  const lastActive = Number(req.session.staff.lastActivity) || 0;

  if (lastActive > 0 && Date.now() - lastActive > timeoutMinutes * 60000) {
    await destroy(req);
    return null;
  }

  req.session.staff.lastActivity = Date.now();
  return staff;
}

function passwordNotChanged(staff) {
  return staff.must_change_password;
}

const requireStaff = (options = {}) =>
  wrap(async (req, res, next) => {
    const staff = await currentStaff(req);
    if (!staff) throw unauthorized('Your session has ended. Sign in again.');

    if (passwordNotChanged(staff) && !options.allowDuringPasswordChange) {
      throw new ApiError(403, 'Change your password before you continue.', 'password_change_required');
    }

    req.staff = staff;
    next();
  });

const requirePermission = (code) =>
  wrap(async (req, res, next) => {
    const staff = await currentStaff(req);
    if (!staff) throw unauthorized('Your session has ended. Sign in again.');

    if (passwordNotChanged(staff)) {
      throw new ApiError(403, 'Change your password before you continue.', 'password_change_required');
    }

    const codes = await permissionService.codesForRole(staff.role_id);
    if (!codes.includes(code)) throw forbidden();

    req.staff = staff;
    req.permissions = codes;
    next();
  });

/* Allows a route when the role has at least one of the codes. The route
   reads req.permissions to send only what the role may see. */
const requireAnyPermission = (codes) =>
  wrap(async (req, res, next) => {
    const staff = await currentStaff(req);
    if (!staff) throw unauthorized('Your session has ended. Sign in again.');

    if (passwordNotChanged(staff)) {
      throw new ApiError(403, 'Change your password before you continue.', 'password_change_required');
    }

    const granted = await permissionService.codesForRole(staff.role_id);
    if (!codes.some((code) => granted.includes(code))) throw forbidden();

    req.staff = staff;
    req.permissions = granted;
    next();
  });

const requireCustomer = wrap(async (req, res, next) => {
  if (!req.session || !req.session.customer) throw unauthorized('Sign in to continue.');

  const [rows] = await pool.query(
    'SELECT id, full_name, phone, email, address, is_active FROM customers WHERE id = ?',
    [req.session.customer.id]
  );

  const customer = rows[0];
  if (!customer || !customer.is_active) {
    throw unauthorized('Your session has ended. Sign in again.');
  }

  req.customer = customer;
  next();
});

module.exports = {
  currentStaff,
  requireStaff,
  requirePermission,
  requireAnyPermission,
  requireCustomer,
};
