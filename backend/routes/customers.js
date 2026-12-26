const express = require('express');
const { param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/customerController');

const router = express.Router();

router.get('/', requirePermission('customers.view'), controller.list);
router.get(
  '/:id',
  requirePermission('customers.view'),
  param('id').isInt({ min: 1 }),
  handleValidation,
  controller.get
);

module.exports = router;
