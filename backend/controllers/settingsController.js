const settingsService = require('../services/settingsService');
const { asyncHandler } = require('../utils/async');

const get = asyncHandler(async (req, res) => {
  res.json({ data: await settingsService.get() });
});

const receipt = asyncHandler(async (req, res) => {
  res.json({ data: await settingsService.receiptSettings() });
});

const update = asyncHandler(async (req, res) => {
  const data = await settingsService.update(req.body, req.staff, req.ip);
  res.json({ data, message: 'Settings saved.' });
});

module.exports = { get, receipt, update };
