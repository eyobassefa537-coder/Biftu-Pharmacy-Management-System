/*
 * Biftu Pharmacy Management System
 * Session cleanup.
 *
 * Usage: npm run db:sessions:clean
 *
 * It removes only these rows:
 *   - expired sessions (expires is in the past), and
 *   - sessions for a staff member or customer who is missing or not active,
 *   - sessions with unreadable data.
 *
 * A valid session of an active account is never removed, so a signed-in
 * user is not logged out by this command. It is safe to run at any time.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const TABLES = [
  { table: 'sessions', actor: 'staff', accountTable: 'users' },
  { table: 'customer_sessions', actor: 'customer', accountTable: 'customers' },
];

function parseData(raw) {
  try {
    return JSON.parse(raw || '');
  } catch {
    return null;
  }
}

async function activeIds(pool, table, ids) {
  if (ids.length === 0) return new Set();
  const placeholders = ids.map(() => '?').join(', ');
  const [rows] = await pool.query(
    `SELECT id FROM \`${table}\` WHERE is_active = 1 AND id IN (${placeholders})`,
    ids
  );
  return new Set(rows.map((row) => Number(row.id)));
}

async function cleanTable(pool, spec) {
  const now = Math.floor(Date.now() / 1000);
  let rows;
  try {
    [rows] = await pool.query(`SELECT session_id, expires, data FROM \`${spec.table}\``);
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') {
      return { table: spec.table, missing: true, total: 0, removedExpired: 0, removedOrphaned: 0, kept: 0 };
    }
    throw err;
  }

  const entries = rows.map((row) => ({
    id: row.session_id,
    expired: Number(row.expires) < now,
    data: parseData(row.data),
  }));

  const ids = [];
  for (const entry of entries) {
    if (!entry.expired && entry.data && entry.data[spec.actor] && entry.data[spec.actor].id) {
      ids.push(Number(entry.data[spec.actor].id));
    }
  }
  const active = await activeIds(pool, spec.accountTable, [...new Set(ids)]);

  const remove = [];
  let removedExpired = 0;
  let removedOrphaned = 0;

  for (const entry of entries) {
    if (entry.expired) {
      remove.push(entry.id);
      removedExpired += 1;
      continue;
    }
    const actor = entry.data && entry.data[spec.actor];
    if (!actor || !actor.id || !active.has(Number(actor.id))) {
      remove.push(entry.id);
      removedOrphaned += 1;
    }
  }

  if (remove.length > 0) {
    const placeholders = remove.map(() => '?').join(', ');
    await pool.query(`DELETE FROM \`${spec.table}\` WHERE session_id IN (${placeholders})`, remove);
  }

  return {
    table: spec.table,
    total: rows.length,
    removedExpired,
    removedOrphaned,
    kept: rows.length - remove.length,
  };
}

async function clean(pool) {
  const result = {};
  for (const spec of TABLES) result[spec.table] = await cleanTable(pool, spec);
  return result;
}

async function main() {
  const { pool } = require('../config/db');
  try {
    const result = await clean(pool);
    for (const [table, r] of Object.entries(result)) {
      if (r.missing) {
        console.log(`${table}: table not found (run the migrations first).`);
        continue;
      }
      console.log(
        `${table}: ${r.total} rows, removed ${r.removedExpired} expired and ` +
          `${r.removedOrphaned} without a valid account, ${r.kept} kept.`
      );
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Session cleanup failed.');
    console.error(err.message);
    process.exitCode = 1;
  });
}

module.exports = { clean };
