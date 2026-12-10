function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function toInt(value, fallback, min, max) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  if (typeof min === 'number' && n < min) return min;
  if (typeof max === 'number' && n > max) return max;
  return n;
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pagination(query) {
  const page = toInt(query.page, 1, 1, 100000);
  const limit = toInt(query.limit, 20, 1, 200);
  return { page, limit, offset: (page - 1) * limit };
}

module.exports = { asyncHandler, toInt, toNumber, pagination };
