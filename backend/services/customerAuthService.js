const { pool } = require('../config/db');
const { ApiError } = require('../utils/errors');
const {
  hashPassword,
  verifyPassword,
  burnTime,
  passwordProblem,
  CUSTOMER_MIN_LENGTH,
} = require('../utils/passwords');
const loginActivity = require('./loginActivityService');

const BAD_LOGIN = 'The phone number or password is not correct.';

/* Accepts 09xxxxxxxx, 07xxxxxxxx, 2519xxxxxxxx, +2519xxxxxxxx
   and returns +2519xxxxxxxx. */
function normalizePhone(input) {
  const raw = String(input || '').replace(/[^\d+]/g, '');
  let digits = raw.startsWith('+') ? raw.slice(1) : raw;

  if (digits.startsWith('251')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);

  if (!/^[79]\d{8}$/.test(digits)) return null;
  return `+251${digits}`;
}

function publicCustomer(customer) {
  return {
    id: customer.id,
    full_name: customer.full_name,
    phone: customer.phone,
    email: customer.email,
    address: customer.address,
  };
}

async function register({ fullName, phone, password }) {
  const normalized = normalizePhone(phone);
  if (!normalized) throw new ApiError(422, 'Enter a valid Ethiopian phone number.', 'invalid_phone');

  const problem = passwordProblem(password, {
    minLength: CUSTOMER_MIN_LENGTH,
    requireComplexity: false,
    mixLettersDigits: true,
    fullName,
  });
  if (problem) throw new ApiError(422, problem, 'weak_password');

  const [existing] = await pool.query('SELECT id FROM customers WHERE phone = ?', [normalized]);
  if (existing.length > 0) {
    throw new ApiError(409, 'An account with this phone number already exists.', 'phone_taken');
  }

  const hash = await hashPassword(password);
  const [result] = await pool.query(
    'INSERT INTO customers (full_name, phone, password_hash) VALUES (?, ?, ?)',
    [fullName, normalized, hash]
  );

  return { id: result.insertId, full_name: fullName, phone: normalized, email: null, address: null };
}

async function login({ phone, password, ip, userAgent }) {
  const normalized = normalizePhone(phone) || String(phone || '').slice(0, 40);

  const [rows] = await pool.query(
    `SELECT id, full_name, phone, email, address, password_hash, is_active
     FROM customers WHERE phone = ?`,
    [normalized]
  );
  const customer = rows[0];

  if (!customer) {
    await burnTime(password);
    await loginActivity.record({
      actorType: 'customer',
      username: normalized,
      success: false,
      ip,
      userAgent,
    });
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  const ok = await verifyPassword(password, customer.password_hash);
  if (!ok || !customer.is_active) {
    await loginActivity.record({
      actorType: 'customer',
      username: normalized,
      success: false,
      ip,
      userAgent,
    });
    throw new ApiError(401, BAD_LOGIN, 'invalid_credentials');
  }

  await pool.query('UPDATE customers SET last_login_at = NOW() WHERE id = ?', [customer.id]);
  await loginActivity.record({
    actorType: 'customer',
    actorId: customer.id,
    username: normalized,
    success: true,
    ip,
    userAgent,
  });

  return publicCustomer(customer);
}

async function profile(customerId) {
  const [rows] = await pool.query(
    'SELECT id, full_name, phone, email, address FROM customers WHERE id = ?',
    [customerId]
  );
  if (rows.length === 0) throw new ApiError(404, 'Customer not found.', 'not_found');
  return rows[0];
}

module.exports = { register, login, profile, normalizePhone, publicCustomer };
