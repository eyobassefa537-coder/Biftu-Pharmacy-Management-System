const returnService = require('../services/returnService');
const { asyncHandler } = require('../utils/async');

const list = asyncHandler(async (req, res) => {
  res.json(await returnService.listReturns(req.query));
});

const sale = asyncHandler(async (req, res) => {
  res.json({ data: await returnService.saleForReturn(Number(req.params.saleId)) });
});

const get = asyncHandler(async (req, res) => {
  res.json({ data: await returnService.getReturn(Number(req.params.id)) });
});

const create = asyncHandler(async (req, res) => {
  const result = await returnService.createReturn(req.body, req.staff, req.ip);
  res.status(result.duplicate ? 200 : 201).json({
    data: result.return,
    duplicate: result.duplicate,
    sale_fully_returned: Boolean(result.sale_fully_returned),
    message: result.duplicate ? 'This return was already saved.' : 'Return completed. Refund recorded.',
  });
});

module.exports = { list, sale, get, create };
