/*
 * Login throttle: N failures inside a window, then a block.
 * The counter is per key (IP + login name), so one user cannot lock out
 * another, and one IP cannot hammer many names quickly.
 *
 * Memory storage is correct for one server process. See docs/install.md
 * before you run more than one instance.
 */
function createLoginLimiter(options = {}) {
  const max = options.max || 8;
  const windowMs = options.windowMs || 15 * 60 * 1000;
  const attempts = new Map();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of attempts) {
      if (now - entry.first > windowMs) attempts.delete(key);
    }
  }, windowMs);
  if (typeof timer.unref === 'function') timer.unref();

  function entry(key) {
    const now = Date.now();
    const current = attempts.get(key);
    if (current && now - current.first > windowMs) {
      attempts.delete(key);
      return null;
    }
    return current || null;
  }

  return {
    isBlocked(key) {
      const current = entry(key);
      return Boolean(current && current.count >= max);
    },
    failure(key) {
      const current = entry(key);
      if (current) current.count += 1;
      else attempts.set(key, { count: 1, first: Date.now() });
    },
    success(key) {
      attempts.delete(key);
    },
    reset() {
      attempts.clear();
    },
    windowMs,
    max,
  };
}

module.exports = { createLoginLimiter };
