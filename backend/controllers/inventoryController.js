const inventoryService = require('../services/inventoryService');
const { asyncHandler } = require('../utils/async');

const movements = asyncHandler(async (req, res) => {
  res.json(await inventoryService.movements(req.query));
});

const stockIn = asyncHandler(async (req, res) => {
  const data = await inventoryService.stockIn(req.body, req.staff, req.ip);
  res.status(201).json({ data, message: 'Stock added.' });
});

const adjust = asyncHandler(async (req, res) => {
  const data = await inventoryService.adjust(req.body, req.staff, req.ip);
  res.json({ data, message: 'Stock adjusted.' });
});

const alerts = asyncHandler(async (req, res) => {
  res.json(await inventoryService.alerts());
});

const valuation = asyncHandler(async (req, res) => {
  res.json(await inventoryService.valuation());
});

module.exports = { movements, stockIn, adjust, alerts, valuation };
