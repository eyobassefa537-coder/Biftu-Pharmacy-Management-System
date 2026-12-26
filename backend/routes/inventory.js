const express = require('express');
const { body } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/inventoryController');

const router = express.Router();

router.get('/movements', requirePermission('inventory.view'), controller.movements);
router.get('/alerts', requirePermission('inventory.view'), controller.alerts);
router.get('/valuation', requirePermission('reports.finance'), controller.valuation);

router.post(
  '/stock-in',
  requirePermission('inventory.adjust'),
  body('medicine_id').isInt({ min: 1 }).withMessage('Choose a medicine.'),
  body('quantity').isInt({ min: 1 }).withMessage('The quantity must be 1 or more.'),
  body('expiry_date').isISO8601().withMessage('Give a valid expiry date.'),
  body('batch_number').optional({ values: 'falsy' }).trim().isLength({ max: 60 }),
  body('purchase_price').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('selling_price').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('client_reference').optional({ values: 'falsy' }).trim().isLength({ min: 8, max: 64 }),
  handleValidation,
  controller.stockIn
);

router.post(
  '/adjust',
  requirePermission('inventory.adjust'),
  body('medicine_id').isInt({ min: 1 }).withMessage('Choose a medicine.'),
  body('quantity_change').isInt().withMessage('The quantity change must be a whole number.').custom((v) => Number(v) !== 0),
  body('reason').trim().isLength({ min: 5, max: 255 }).withMessage('Give a reason for the adjustment.'),
  body('client_reference').optional({ values: 'falsy' }).trim().isLength({ min: 8, max: 64 }),
  handleValidation,
  controller.adjust
);

module.exports = router;
