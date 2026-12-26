const notificationService = require('../services/notificationService');
const { asyncHandler } = require('../utils/async');

const list = asyncHandler(async (req, res) => {
  res.json(await notificationService.all());
});

/* The top bar asks for the count only. */
const count = asyncHandler(async (req, res) => {
  const data = await notificationService.all();
  res.json({ counts: data.counts, generated_at: data.generated_at });
});

module.exports = { list, count };
