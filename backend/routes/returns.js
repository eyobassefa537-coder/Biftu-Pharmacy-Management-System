const express = require('express');
const { body, param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/returnController');

const router = express.Router();

router.get('/', requirePermission('returns.view'), controller.list);

router.get(
  '/sale/:saleId',
  requirePermission('returns.view'),
  param('saleId').isInt({ min: 1 }).withMessage('The sale id is not valid.'),
  handleValidation,
  controller.sale
);

router.get('/:id', requirePermission('returns.view'), param('id').isInt({ min: 1 }), handleValidation, controller.get);

router.post(
  '/',
  requirePermission('returns.manage'),
  body('sale_id').isInt({ min: 1 }).withMessage('Choose the sale to return.'),
  body('items').isArray({ min: 1 }).withMessage('Choose at least one item to return.'),
  body('items.*.sale_item_id').isInt({ min: 1 }).withMessage('A return line is not valid.'),
  body('items.*.quantity').isInt({ min: 1, max: 100000 }).withMessage('The quantity must be 1 or more.'),
  body('items.*.condition').optional({ values: 'falsy' }).isIn(['sellable', 'quarantine', 'damaged']),
  body('reason').trim().isLength({ min: 5, max: 255 }).withMessage('Give the reason for the return.'),
  body('refund_method')
    .optional({ values: 'falsy' })
    .isIn(['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card', 'none']),
  body('refund_reference').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  /* One reference per return form. A second submit must not refund twice. */
  body('client_reference')
    .notEmpty()
    .withMessage('The return reference is missing. Reload the returns screen and try again.')
    .trim()
    .isLength({ min: 8, max: 64 })
    .withMessage('The return reference must be 8 to 64 characters.'),
  handleValidation,
  controller.create
);

module.exports = router;
