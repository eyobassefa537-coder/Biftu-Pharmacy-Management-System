const { pool } = require('../config/db');
const permissionService = require('../services/permissionService');
const { ApiError, unauthorized, forbidden } = require('../utils/errors');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* The role and the active flag are read from the database on every request,
   so a deactivated account or a role change takes effect at once. */
async function currentStaff(req) {
  if (!req.session || !req.session.staff) return null;

  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.is_active, u.must_change_password,
            u.role_id, r.name AS role
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = ?`,
    [req.session.staff.id]
  );

  const staff = rows[0];
  return staff && staff.is_active ? staff : null;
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
