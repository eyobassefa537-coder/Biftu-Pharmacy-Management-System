const purchaseService = require('../services/purchaseService');
const supplierService = require('../services/supplierService');
const { asyncHandler } = require('../utils/async');

const listPurchases = asyncHandler(async (req, res) => {
  res.json(await purchaseService.listPurchases(req.query));
});

const getPurchase = asyncHandler(async (req, res) => {
  res.json({ data: await purchaseService.getPurchase(req.params.id) });
});

const createPurchase = asyncHandler(async (req, res) => {
  const result = await purchaseService.createPurchase(req.body, req.staff, req.ip);
  res.status(result.duplicate ? 200 : 201).json({
    data: result.purchase,
    duplicate: result.duplicate,
    message: result.duplicate ? 'This purchase was already saved.' : 'Purchase saved. Stock is updated.',
  });
});

const listSuppliers = asyncHandler(async (req, res) => {
  res.json(await supplierService.list(req.query));
});

const getSupplier = asyncHandler(async (req, res) => {
  res.json({ data: await supplierService.getById(req.params.id) });
});

const createSupplier = asyncHandler(async (req, res) => {
  const data = await supplierService.create(req.body, req.staff, req.ip);
  res.status(201).json({ data, message: 'Supplier added.' });
});

const updateSupplier = asyncHandler(async (req, res) => {
  const data = await supplierService.update(req.params.id, req.body, req.staff, req.ip);
  res.json({ data, message: 'Supplier updated.' });
});

module.exports = {
  listPurchases,
  getPurchase,
  createPurchase,
  listSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
};
