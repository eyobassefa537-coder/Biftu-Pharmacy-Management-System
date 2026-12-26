const express = require('express');
const { body, param } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const { requirePermission } = require('../middleware/permissions');
const { requirePasswordConfirm } = require('../middleware/confirmPassword');
const controller = require('../controllers/userController');

const router = express.Router();

const idRule = param('id').isInt({ min: 1 }).withMessage('The staff id is not valid.');

const createRules = [
  body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('The full name is required.'),
  body('username').trim().isLength({ min: 3, max: 60 }).withMessage('The username is required.')
    .matches(/^[A-Za-z0-9._-]+$/).withMessage('The username has a character that is not allowed.'),
  body('password').isString().isLength({ min: 12, max: 100 }).withMessage('The password must have 12 to 100 characters.'),
  body('role').isIn(['owner', 'pharmacist', 'cashier', 'inventory_manager']).withMessage('The role is not valid.'),
  body('is_active').optional().isBoolean(),
];

const updateRules = [
  body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('The full name is required.'),
  body('username').trim().isLength({ min: 3, max: 60 }).withMessage('The username is required.')
    .matches(/^[A-Za-z0-9._-]+$/).withMessage('The username has a character that is not allowed.'),
  body('role').isIn(['owner', 'pharmacist', 'cashier', 'inventory_manager']).withMessage('The role is not valid.'),
  body('is_active').optional().isBoolean(),
];

router.get('/roles', requirePermission('users.manage'), controller.roles);
router.get('/', requirePermission('users.manage'), controller.list);
router.get('/:id', requirePermission('users.manage'), idRule, handleValidation, controller.get);
router.post('/', requirePermission('users.manage'), createRules, handleValidation, controller.create);
router.put(
  '/:id',
  requirePermission('users.manage'),
  requirePasswordConfirm,
  idRule,
  updateRules,
  handleValidation,
  controller.update
);
router.patch('/:id/status', requirePermission('users.manage'), idRule, body('is_active').isBoolean(), handleValidation, controller.setStatus);
router.post(
  '/:id/reset-password',
  requirePermission('users.manage'),
  requirePasswordConfirm,
  idRule,
  body('newPassword').isString().isLength({ min: 12, max: 100 }).withMessage('The password must have 12 to 100 characters.'),
  handleValidation,
  controller.resetPassword
);

module.exports = router;