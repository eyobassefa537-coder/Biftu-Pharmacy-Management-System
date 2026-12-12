const express = require('express');
const { body, param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/purchaseController');

const router = express.Router();

const rules = [
  body('name').trim().isLength({ min: 2, max: 150 }).withMessage('The supplier name is required.'),
  body('phone').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('The email is not valid.'),
  body('address').optional({ values: 'falsy' }).trim().isLength({ max: 255 }),
  body('contact_person').optional({ values: 'falsy' }).trim().isLength({ max: 120 }),
];

router.get('/', requirePermission('suppliers.view'), controller.listSuppliers);
router.get('/:id', requirePermission('suppliers.view'), param('id').isInt({ min: 1 }), handleValidation, controller.getSupplier);
router.post('/', requirePermission('suppliers.manage'), rules, handleValidation, controller.createSupplier);
router.put('/:id', requirePermission('suppliers.manage'), param('id').isInt({ min: 1 }), rules, handleValidation, controller.updateSupplier);

module.exports = router;
