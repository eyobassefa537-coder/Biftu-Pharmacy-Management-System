/*
 * Account lockout.
 *
 * Five wrong passwords lock the account for 15 minutes. A second lock lasts
 * 30 minutes, a third and later locks last 60 minutes. The counter lives in
 * the database, so a server restart does not clear it and a second IP does
 * not get a fresh set of tries.
 *
 * The lock is temporary and clears itself. It never disables the account.
 */
const { withTransaction } = require('../utils/query');

const MAX_FAILURES = 5;
const BASE_MINUTES = 15;
const MAX_MINUTES = 60;

function lockMinutes(level) {
  return Math.min(MAX_MINUTES, BASE_MINUTES * 2 ** Math.max(0, level - 1));
}

function minutesLeft(until) {
  if (!until) return 0;
  const diff = new Date(until).getTime() - Date.now();
  return diff > 0 ? Math.ceil(diff / 60000) : 0;
}

async function isLocked(user) {
  if (!user || !user.locked_until) return { locked: false, minutes: 0 };
  const minutes = minutesLeft(user.locked_until);
  return { locked: minutes > 0, minutes };
}

async function registerFailure(userId) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT failed_login_count, lock_level, locked_until FROM users WHERE id = ? FOR UPDATE',
      [userId]
    );
    const row = rows[0];
    if (!row) return { locked: false, remaining: 0 };

    let failed = Number(row.failed_login_count) || 0;
    let level = Number(row.lock_level) || 0;

    /* A finished lock starts a clean count, but the lock level stays high. */
    if (row.locked_until && minutesLeft(row.locked_until) === 0) failed = 0;

    const next = failed + 1;

    if (next > MAX_FAILURES) {
      level = Math.min(level + 1, 6);
      const minutes = lockMinutes(level);
      const until = new Date(Date.now() + minutes * 60000);
      await conn.query(
        'UPDATE users SET failed_login_count = 0, lock_level = ?, locked_until = ? WHERE id = ?',
        [level, until, userId]
      );
      return { locked: true, minutes, until };
    }

    await conn.query('UPDATE users SET failed_login_count = ?, lock_level = ? WHERE id = ?', [
      next,
      level,
      userId,
    ]);
    return { locked: false, remaining: MAX_FAILURES - next };
  });
}

async function clearFailures(userId) {
  const { pool } = require('../config/db');
  await pool.query(
    'UPDATE users SET failed_login_count = 0, lock_level = 0, locked_until = NULL WHERE id = ?',
    [userId]
  );
}

/* Lock the account now if the failed count has reached the limit. Used before a
   new attempt so that five failures block the next try, even a correct one. */
async function lockIfOverLimit(userId) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT failed_login_count, lock_level, locked_until FROM users WHERE id = ? FOR UPDATE',
      [userId]
    );
    const row = rows[0];
    if (!row) return { locked: false, minutes: 0 };

    if (row.locked_until) {
      const minutes = minutesLeft(row.locked_until);
      if (minutes > 0) return { locked: true, minutes };
    }

    const failed = Number(row.failed_login_count) || 0;
    if (failed < MAX_FAILURES) return { locked: false, minutes: 0 };

    const level = Math.min((Number(row.lock_level) || 0) + 1, 6);
    const minutes = lockMinutes(level);
    const until = new Date(Date.now() + minutes * 60000);
    await conn.query(
      'UPDATE users SET failed_login_count = 0, lock_level = ?, locked_until = ? WHERE id = ?',
      [level, until, userId]
    );
    return { locked: true, minutes, until };
  });
}

module.exports = { MAX_FAILURES, isLocked, registerFailure, clearFailures, minutesLeft, lockIfOverLimit };
