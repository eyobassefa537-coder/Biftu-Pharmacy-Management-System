const medicineService = require('../services/medicineService');
const { asyncHandler } = require('../utils/async');

const list = asyncHandler(async (req, res) => {
  res.json(await medicineService.list(req.query));
});

const get = asyncHandler(async (req, res) => {
  res.json({ data: await medicineService.getById(req.params.id) });
});

const create = asyncHandler(async (req, res) => {
  const data = await medicineService.create(req.body, req.staff, req.ip);
  res.status(201).json({ data, message: 'Medicine added.' });
});

const update = asyncHandler(async (req, res) => {
  const data = await medicineService.update(req.params.id, req.body, req.staff, req.ip);
  res.json({ data, message: 'Medicine updated.' });
});

const setStatus = asyncHandler(async (req, res) => {
  const active = Boolean(req.body.is_active);
  const data = await medicineService.setActive(req.params.id, active, req.staff, req.ip);
  res.json({ data, message: active ? 'Medicine enabled.' : 'Medicine disabled.' });
});

const organizeImages = asyncHandler(async (req, res) => {
  const result = await medicineService.organizeImages(req.staff, req.ip);
  res.json({ data: result, message: 'Medicine images organized.' });
});

const categories = asyncHandler(async (req, res) => {
  res.json({ data: await medicineService.categories() });
});

const saveCategory = asyncHandler(async (req, res) => {
  const data = await medicineService.saveCategory(req.body, req.staff, req.ip);
  res.status(req.body.id ? 200 : 201).json({ data, message: 'Category saved.' });
});

const manufacturers = asyncHandler(async (req, res) => {
  res.json({ data: await medicineService.manufacturers() });
});

const saveManufacturer = asyncHandler(async (req, res) => {
  const data = await medicineService.saveManufacturer(req.body, req.staff, req.ip);
  res.status(req.body.id ? 200 : 201).json({ data, message: 'Manufacturer saved.' });
});

module.exports = {
  list,
  organizeImages,
  get,
  create,
  update,
  setStatus,
  categories,
  saveCategory,
  manufacturers,
  saveManufacturer,
};
