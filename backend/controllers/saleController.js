const saleService = require('../services/saleService');
const { asyncHandler } = require('../utils/async');

const create = asyncHandler(async (req, res) => {
  const result = await saleService.createSale(req.body, req.staff, req.ip);
  res.status(result.duplicate ? 200 : 201).json({
    data: result.sale,
    stock_updates: result.stock_updates,
    low_stock_alerts: result.low_stock_alerts,
    duplicate: result.duplicate,
    message: result.duplicate ? 'This sale was already saved.' : 'Sale completed.',
  });
});

const list = asyncHandler(async (req, res) => {
  res.json(await saleService.listSales(req.query));
});

const get = asyncHandler(async (req, res) => {
  res.json({ data: await saleService.getSale(req.params.id) });
});

const cancel = asyncHandler(async (req, res) => {
  const data = await saleService.cancelSale(req.params.id, req.body.reason, req.staff, req.ip);
  res.json({ data, message: 'Sale cancelled. Stock is back.' });
});

module.exports = { create, list, get, cancel };
