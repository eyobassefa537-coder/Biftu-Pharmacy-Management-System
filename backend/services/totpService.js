/*
 * Two-factor authentication with an authenticator app (TOTP, RFC 6238).
 *
 * The shared secret is encrypted at rest (utils/secretBox). Recovery codes
 * are stored as bcrypt hashes with a fast lookup value, so a sign-in check
 * does one bcrypt compare and not ten.
 *
 * A code is accepted once. totp_last_step remembers the last accepted time
 * step, so the same six digits cannot be used twice.
 */
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { authenticator } = require('otplib');

const { pool } = require('../config/db');
const { encrypt, decrypt } = require('../utils/secretBox');
const { ApiError } = require('../utils/errors');

authenticator.options = { window: 1, step: 30 };

const ISSUER = 'Biftu Pharmacy';
const RECOVERY_COUNT = 10;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STEP_SECONDS = 30;

function stepNow() {
  return Math.floor(Date.now() / 1000 / STEP_SECONDS);
}

function clipCodeToken(code) {
  return String(code || '').replace(/[\s-]/g, '').toUpperCase();
}

function recoveryLookup(code) {
  return crypto.createHash('sha256').update(clipCodeToken(code)).digest('hex').slice(0, 32);
}

function newRecoveryCode() {
  let text = '';
  for (let i = 0; i < 8; i += 1) {
    text += RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)];
    if (i === 3) text += '-';
  }
  return text;
}

async function userRow(userId) {
  const [rows] = await pool.query(
    'SELECT id, username, totp_secret, totp_enabled, totp_last_step FROM users WHERE id = ?',
    [userId]
  );
  if (rows.length === 0) throw new ApiError(404, 'Staff account not found.', 'not_found');
  return rows[0];
}

function checkToken(secret, code) {
  const token = String(code || '').replace(/\D/g, '');
  if (token.length !== 6) return false;
  try {
    return authenticator.check(token, secret);
  } catch {
    return false;
  }
}

async function markStep(userId) {
  const step = stepNow();
  const [result] = await pool.query(
    'UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)',
    [step, userId, step]
  );
  return result.affectedRows === 1;
}

async function status(userId) {
  const [rows] = await pool.query(
    `SELECT u.totp_enabled,
            (SELECT COUNT(*) FROM user_recovery_codes c
              WHERE c.user_id = u.id AND c.used_at IS NULL) AS codes_left
       FROM users u WHERE u.id = ?`,
    [userId]
  );
  if (rows.length === 0) throw new ApiError(404, 'Staff account not found.', 'not_found');
  const row = rows[0];
  return {
    enabled: Boolean(row.totp_enabled),
    recovery_codes_left: Number(row.codes_left) || 0,
  };
}

/* New secret for this account. 2FA stays off until a code proves the app. */
async function startSetup(userId) {
  const user = await userRow(userId);
  if (user.totp_enabled) {
    throw new ApiError(409, 'Two-factor authentication is already on.', 'already_enabled');
  }

  const secret = authenticator.generateSecret();
  await pool.query('UPDATE users SET totp_secret = ?, totp_enabled = 0, totp_last_step = NULL WHERE id = ?', [
    encrypt(secret),
    userId,
  ]);

  const uri = authenticator.keyuri(user.username, ISSUER, secret);
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 240 });

  return { secret, uri, qr };
}

/* Verify a code during setup and switch 2FA on. Returns the recovery codes. */
async function enable(userId, code) {
  const user = await userRow(userId);
  if (user.totp_enabled) {
    throw new ApiError(409, 'Two-factor authentication is already on.', 'already_enabled');
  }
  if (!user.totp_secret) {
    throw new ApiError(400, 'Start the two-factor setup again.', 'setup_missing');
  }

  const secret = decrypt(user.totp_secret);
  if (!checkToken(secret, code)) {
    throw new ApiError(400, 'The code is not correct. Check the time on your device.', 'bad_code');
  }

  await pool.query(
    'UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?',
    [stepNow(), userId]
  );
  await pool.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id)
     VALUES ('user', ?, 'security.2fa.enable', 'users', ?)`,
    [userId, userId]
  );

  return issueRecoveryCodes(userId);
}

/* A code during sign-in. It must be correct and not used before. */
async function verifyForUser(userId, code) {
  const user = await userRow(userId);
  if (!user.totp_enabled || !user.totp_secret) return false;

  const secret = decrypt(user.totp_secret);
  if (!secret || !checkToken(secret, code)) return false;
  if (Number(user.totp_last_step) === stepNow()) return false;

  return markStep(userId);
}

async function disable(userId) {
  await pool.query(
    `UPDATE users SET totp_secret = NULL, totp_enabled = 0,
            totp_last_step = NULL WHERE id = ?`,
    [userId]
  );
  await pool.query('DELETE FROM user_recovery_codes WHERE user_id = ?', [userId]);
  await pool.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, entity_id)
     VALUES ('user', ?, 'security.2fa.disable', 'users', ?)`,
    [userId, userId]
  );
}

async function issueRecoveryCodes(userId) {
  await pool.query('DELETE FROM user_recovery_codes WHERE user_id = ?', [userId]);

  const codes = [];
  for (let i = 0; i < RECOVERY_COUNT; i += 1) {
    const code = newRecoveryCode();
    const hash = await bcrypt.hash(clipCodeToken(code), 10);
    await pool.query(
      'INSERT INTO user_recovery_codes (user_id, code_lookup, code_hash) VALUES (?, ?, ?)',
      [userId, recoveryLookup(code), hash]
    );
    codes.push(code);
  }

  return codes;
}

async function recoveryCodesLeft(userId) {
  const [rows] = await pool.query(
    'SELECT COUNT(*) AS total FROM user_recovery_codes WHERE user_id = ? AND used_at IS NULL',
    [userId]
  );
  return Number(rows[0].total) || 0;
}

/* Use one recovery code. The code is single use. */
async function useRecoveryCode(userId, code) {
  const raw = clipCodeToken(code);
  if (raw.length < 6) return false;

  const [rows] = await pool.query(
    `SELECT id, code_hash FROM user_recovery_codes
      WHERE user_id = ? AND code_lookup = ? AND used_at IS NULL`,
    [userId, recoveryLookup(code)]
  );
  if (rows.length === 0) return false;

  const ok = await bcrypt.compare(raw, rows[0].code_hash);
  if (!ok) return false;

  const [result] = await pool.query(
    'UPDATE user_recovery_codes SET used_at = NOW() WHERE id = ? AND used_at IS NULL',
    [rows[0].id]
  );
  return result.affectedRows === 1;
}

module.exports = {
  status,
  startSetup,
  enable,
  disable,
  verifyForUser,
  issueRecoveryCodes,
  recoveryCodesLeft,
  useRecoveryCode,
};
