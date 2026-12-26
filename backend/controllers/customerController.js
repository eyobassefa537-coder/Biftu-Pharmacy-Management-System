const customerService = require('../services/customerService');
const { asyncHandler } = require('../utils/async');

const list = asyncHandler(async (req, res) => {
  res.json(await customerService.list(req.query));
});

const get = asyncHandler(async (req, res) => {
  res.json({ data: await customerService.getById(req.params.id, req.staff, req.ip) });
});

module.exports = { list, get };
