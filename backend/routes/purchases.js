const express = require('express');
const { body, param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/purchaseController');

const router = express.Router();

router.get('/', requirePermission('purchases.view'), controller.listPurchases);
router.get('/:id', requirePermission('purchases.view'), param('id').isInt({ min: 1 }), handleValidation, controller.getPurchase);

router.post(
  '/',
  requirePermission('purchases.manage'),
  body('supplier_id').isInt({ min: 1 }).withMessage('Choose a supplier.'),
  body('supplier_invoice_no').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  body('order_date').optional({ values: 'falsy' }).isISO8601(),
  body('items').isArray({ min: 1 }).withMessage('Add at least one item.'),
  body('items.*.medicine_id').isInt({ min: 1 }).withMessage('A medicine is not valid.'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('The quantity must be 1 or more.'),
  body('status').optional({ values: 'falsy' }).isIn(['draft', 'received']),
  body('items.*.expiry_date')
    .optional({ values: 'falsy' })
    .isISO8601()
    .withMessage('Give a valid expiry date for each item.'),
  body('items.*.batch_number').optional({ values: 'falsy' }).trim().isLength({ max: 60 }),
  body('items.*.purchase_price').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('items.*.selling_price').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('paid_amount').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('payment_method').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
  /* One reference per purchase form. A second submit must not add stock twice. */
  body('client_reference')
    .notEmpty()
    .withMessage('The purchase reference is missing. Reload the purchase screen and try again.')
    .trim()
    .isLength({ min: 8, max: 64 })
    .withMessage('The purchase reference must be 8 to 64 characters.'),
  handleValidation,
  controller.createPurchase
);

router.post(
  '/:id/receive',
  requirePermission('purchases.manage'),
  param('id').isInt({ min: 1 }),
  body('items').optional().isArray(),
  handleValidation,
  controller.receivePurchase
);

router.put(
  '/:id/payment',
  requirePermission('purchases.manage'),
  param('id').isInt({ min: 1 }),
  body('paid_amount').isFloat({ min: 0 }).withMessage('Enter the amount paid.'),
  body('payment_method').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
  handleValidation,
  controller.updatePayment
);

module.exports = router;
