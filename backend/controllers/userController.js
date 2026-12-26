const userService = require('../services/userService');
const { asyncHandler, toInt } = require('../utils/async');

const list = asyncHandler(async (req, res) => {
  res.json({ data: await userService.list() });
});

const roles = asyncHandler(async (req, res) => {
  res.json({ data: await userService.roles() });
});

const get = asyncHandler(async (req, res) => {
  res.json({ data: await userService.get(req.params.id) });
});

const create = asyncHandler(async (req, res) => {
  const data = await userService.create(req.body, req.staff, req.ip);
  res.status(201).json({ data, message: 'Staff account created.' });
});

const update = asyncHandler(async (req, res) => {
  const data = await userService.update(req.params.id, req.body, req.staff, req.ip);
  res.json({ data, message: 'Staff account updated.' });
});

const setStatus = asyncHandler(async (req, res) => {
  const data = await userService.setStatus(req.params.id, Boolean(req.body.is_active), req.staff, req.ip);
  res.json({ data, message: req.body.is_active ? 'Staff account enabled.' : 'Staff account disabled.' });
});

const resetPassword = asyncHandler(async (req, res) => {
  await userService.resetPassword(req.params.id, req.body.newPassword, req.staff, req.ip);
  res.json({ message: 'Password reset. The user must change it at next sign in.' });
});

module.exports = { list, roles, get, create, update, setStatus, resetPassword };