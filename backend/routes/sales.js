const express = require('express');
const { body, param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/saleController');

const router = express.Router();

router.get('/', requirePermission('sales.view'), controller.list);

router.post(
  '/',
  requirePermission('sales.create'),
  body('items').isArray({ min: 1 }).withMessage('Add at least one medicine to the sale.'),
  body('items.*.medicine_id').isInt({ min: 1 }).withMessage('A medicine is not valid.'),
  body('items.*.quantity').isInt({ min: 1, max: 100000 }).withMessage('The quantity must be 1 or more.'),
  body('discount').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('The discount must be 0 or more.'),
  body('note')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage('The sale note can have at most 500 characters.'),
  body('payment_method')
    .optional({ values: 'falsy' })
    .isIn(['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card']),
  /* One reference per checkout. It is required, so a second submit of the
     same checkout can never deduct stock again. */
  body('client_reference')
    .notEmpty()
    .withMessage('The sale reference is missing. Reload the sale screen and try again.')
    .trim()
    .isLength({ min: 8, max: 64 })
    .withMessage('The sale reference must be 8 to 64 characters.'),
  handleValidation,
  controller.create
);

router.get('/:id', requirePermission('sales.view'), param('id').isInt({ min: 1 }), handleValidation, controller.get);

router.post(
  '/:id/cancel',
  requirePermission('sales.cancel'),
  param('id').isInt({ min: 1 }),
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 255 }),
  handleValidation,
  controller.cancel
);

module.exports = router;
