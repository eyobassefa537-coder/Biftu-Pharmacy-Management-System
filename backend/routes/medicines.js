const express = require('express');
const { body, param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/medicineController');

const router = express.Router();

/* Only a file in this project is accepted. A remote address is refused, so an
   image can never come from another site and the policy stays "self". */
const LOCAL_IMAGE_PATH = /^\/images\/medicines\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:svg|jpg|jpeg|png|webp)$/i;

const medicineRules = [
  body('name').trim().isLength({ min: 2, max: 150 }).withMessage('The medicine name is required.'),
  body('code').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  body('generic_name').optional({ values: 'falsy' }).trim().isLength({ max: 150 }),
  body('brand_name').optional({ values: 'falsy' }).trim().isLength({ max: 150 }),
  body('dosage_form').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  body('strength').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  body('unit').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
  body('barcode').optional({ values: 'falsy' }).trim().isLength({ max: 60 }),
  body('description').optional({ values: 'falsy' }).trim().isLength({ max: 500 }),
  body('image_url')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 500 })
    .matches(LOCAL_IMAGE_PATH)
    .withMessage('The image must be a local file that starts with /images/medicines/.'),
  body('selling_price').isFloat({ min: 0 }).withMessage('The selling price must be 0 or more.'),
  body('purchase_cost').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('min_stock_level').optional({ values: 'falsy' }).isInt({ min: 0 }),
  body('category_id').optional({ values: 'null' }).isInt({ min: 1 }),
  body('manufacturer_id').optional({ values: 'null' }).isInt({ min: 1 }),
  body('prescription_type').optional({ values: 'falsy' }).isIn(['otc', 'prescription', 'controlled']),
  body('opening_quantity').optional({ values: 'falsy' }).isInt({ min: 0 }),
  body('expiry_date').optional({ values: 'falsy' }).isISO8601().withMessage('The expiry date is not valid.'),
  body('manufacture_date').optional({ values: 'falsy' }).isISO8601(),
];

const idRule = param('id').isInt({ min: 1 }).withMessage('The medicine id is not valid.');

router.get('/', requirePermission('medicines.view'), controller.list);
router.get('/meta/categories', requirePermission('medicines.view'), controller.categories);
router.get('/meta/manufacturers', requirePermission('medicines.view'), controller.manufacturers);
router.post(
  '/meta/categories',
  requirePermission('categories.manage'),
  body('name').trim().isLength({ min: 2, max: 80 }).withMessage('The category name is required.'),
  handleValidation,
  controller.saveCategory
);
router.post(
  '/meta/manufacturers',
  requirePermission('manufacturers.manage'),
  body('name').trim().isLength({ min: 2, max: 150 }).withMessage('The manufacturer name is required.'),
  handleValidation,
  controller.saveManufacturer
);

router.post('/images/organize', requirePermission('medicines.manage'), controller.organizeImages);
router.get('/:id', requirePermission('medicines.view'), idRule, handleValidation, controller.get);
router.post('/', requirePermission('medicines.manage'), medicineRules, handleValidation, controller.create);
router.put('/:id', requirePermission('medicines.manage'), idRule, medicineRules, handleValidation, controller.update);
router.patch(
  '/:id/status',
  requirePermission('medicines.manage'),
  idRule,
  body('is_active').isBoolean().withMessage('The status must be true or false.'),
  handleValidation,
  controller.setStatus
);

module.exports = router;
