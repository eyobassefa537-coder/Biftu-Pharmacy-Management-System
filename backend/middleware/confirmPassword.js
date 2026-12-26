/*
 * Password confirmation for sensitive actions.
 * The signed-in staff member types the current password again. A missing or
 * wrong password gives no change. The action is written to the audit log.
 */
const { pool } = require('../config/db');
const { currentStaff } = require('./permissions');
const { ApiError, unauthorized } = require('../utils/errors');
const { verifyPassword } = require('../utils/passwords');
const { audit, withTransaction } = require('../utils/query');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const requirePasswordConfirm = wrap(async (req, res, next) => {
  const staff = req.staff || (await currentStaff(req));
  if (!staff) throw unauthorized('Your session has ended. Sign in again.');

  const password = req.body && req.body.confirmPassword;
  if (typeof password !== 'string' || password.length === 0) {
    throw new ApiError(400, 'Enter your password to confirm this action.', 'password_required');
  }

  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [staff.id]);
  const ok = rows.length > 0 && (await verifyPassword(password, rows[0].password_hash));

  if (!ok) {
    await withTransaction((conn) =>
      audit(conn, {
        userId: staff.id,
        action: 'security.confirm_failed',
        entity: 'users',
        entityId: staff.id,
        ip: req.ip,
      })
    );
    throw new ApiError(403, 'The password is not correct.', 'wrong_password');
  }

  req.staff = staff;
  next();
});

module.exports = { requirePasswordConfirm };
