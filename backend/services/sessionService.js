/*
 * Active sessions of one staff account.
 *
 * The session store already keeps every session row. This service reads that
 * store, so no extra table is needed. The browser never sees a session id:
 * it sees a short hash, and the hash is matched again on revoke.
 */
const crypto = require('crypto');

function publicId(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 16);
}

function all(store) {
  return new Promise((resolve, reject) => {
    store.all((err, sessions) => (err ? reject(err) : resolve(sessions || {})));
  });
}

function destroy(store, sessionId) {
  return new Promise((resolve) => {
    store.destroy(sessionId, () => resolve());
  });
}

function expiresAt(data) {
  const cookie = data && data.cookie;
  return cookie && cookie.expires ? new Date(cookie.expires).toISOString() : null;
}

async function listForUser(store, userId, currentSessionId) {
  const sessions = await all(store);
  const list = [];

  for (const [sessionId, data] of Object.entries(sessions)) {
    const staff = data && data.staff;
    if (!staff || Number(staff.id) !== Number(userId)) continue;

    list.push({
      id: publicId(sessionId),
      current: sessionId === currentSessionId,
      ip: staff.ip || null,
      user_agent: staff.userAgent || null,
      created_at: staff.createdAt ? new Date(staff.createdAt).toISOString() : null,
      last_active: staff.lastActivity ? new Date(staff.lastActivity).toISOString() : null,
      expires_at: expiresAt(data),
    });
  }

  list.sort((a, b) => new Date(b.last_active || 0) - new Date(a.last_active || 0));
  return list;
}

/* Revoke one session of this user. "current" may be revoked too, which signs
   the browser out. A session of another user is never touched. */
async function revoke(store, userId, wantedId, currentSessionId) {
  const sessions = await all(store);
  for (const [sessionId, data] of Object.entries(sessions)) {
    if (!data || !data.staff || Number(data.staff.id) !== Number(userId)) continue;
    if (publicId(sessionId) !== wantedId) continue;

    await destroy(store, sessionId);
    return { revoked: true, current: sessionId === currentSessionId };
  }
  return { revoked: false, current: false };
}

/* Sign out every other session of this user and keep the current one. */
async function revokeOthers(store, userId, currentSessionId) {
  const sessions = await all(store);
  let count = 0;

  for (const [sessionId, data] of Object.entries(sessions)) {
    if (!data || !data.staff || Number(data.staff.id) !== Number(userId)) continue;
    if (sessionId === currentSessionId) continue;
    await destroy(store, sessionId);
    count += 1;
  }

  return count;
}

module.exports = { publicId, listForUser, revoke, revokeOthers };
