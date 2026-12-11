const { pool } = require('../config/db');

const CACHE_TTL_MS = 60 * 1000;
const cache = new Map();

/* Permission codes for one role. Cached for a short time, so an admin
   change takes effect within a minute without a query per request. */
async function codesForRole(roleId) {
  const now = Date.now();
  const hit = cache.get(roleId);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.codes;

  const [rows] = await pool.query(
    `SELECT p.code
     FROM role_permissions rp
     JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role_id = ?`,
    [roleId]
  );
  const codes = rows.map((row) => row.code);
  cache.set(roleId, { codes, at: now });
  return codes;
}

module.exports = { codesForRole };
