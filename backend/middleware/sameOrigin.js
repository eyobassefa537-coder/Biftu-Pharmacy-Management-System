/*
 * CSRF guard for a JSON API.
 * A state-changing request must come from this site:
 *  - the Origin header must match this host, or
 *  - the browser must mark the request as same-origin or user-typed.
 * Any other case is refused. The session cookie is also SameSite=Lax.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const TRUSTED_FETCH_SITES = new Set(['same-origin', 'none']);
const BLOCKED = { message: 'This request came from another site and was blocked.' };

function sameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin) {
    const expected = `${req.protocol}://${req.get('host')}`;
    if (origin === expected) return next();
    return res.status(403).json(BLOCKED);
  }

  const site = req.get('sec-fetch-site');
  if (site && !TRUSTED_FETCH_SITES.has(site)) {
    return res.status(403).json(BLOCKED);
  }

  return res.status(403).json({ message: 'This request needs an Origin header.' });
}

module.exports = { sameOrigin };
