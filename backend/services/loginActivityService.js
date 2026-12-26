const { pool } = require('../config/db');

const clip = (value, max) =>
  value === null || value === undefined ? null : String(value).slice(0, max);

/* Every sign-in try is recorded, success or failure. A failed row keeps
   only the name that was tried, never a user id. reason says why. */
async function record({ actorType, actorId = null, username = null, success, ip, userAgent, reason = null }) {
  await pool.query(
    `INSERT INTO login_activity (actor_type, actor_id, username_tried, success, ip, user_agent, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actorType,
      actorId,
      clip(username, 120),
      success ? 1 : 0,
      clip(ip, 45),
      clip(userAgent, 255),
      clip(reason, 40),
    ]
  );
}

async function recent(limit = 100) {
  const [rows] = await pool.query(
    `SELECT id, actor_type, actor_id, username_tried, success, ip, user_agent, reason, created_at
     FROM login_activity
     ORDER BY id DESC
     LIMIT ?`,
    [Number(limit)]
  );
  return rows;
}

/* One staff account: its own rows plus tries that used its username. */
async function recentForUser(userId, username, limit = 30) {
  const [rows] = await pool.query(
    `SELECT id, actor_type, actor_id, username_tried, success, ip, user_agent, reason, created_at
     FROM login_activity
      WHERE (actor_type = 'user' AND actor_id = ?)
         OR (actor_type = 'user' AND actor_id IS NULL AND username_tried = ?)
      ORDER BY id DESC
      LIMIT ?`,
    [userId, username, Number(limit)]
  );
  return rows;
}

module.exports = { record, recent, recentForUser };
