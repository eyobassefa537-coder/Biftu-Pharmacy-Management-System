const express = require('express');
const { body, param } = require('express-validator');
const { requirePermission } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/orderController');

const router = express.Router();

router.use(requirePermission('orders.review'));

router.get('/', controller.list);
router.get('/payment-proofs', controller.listAllPaymentProofs);
router.get('/:id', param('id').isInt({ min: 1 }), handleValidation, controller.get);
router.patch(
  '/:id/status',
  param('id').isInt({ min: 1 }).withMessage('Order not found.'),
  body('action')
    .isIn(['approve', 'reject', 'prepare', 'ready', 'dispatch', 'deliver', 'cancel'])
    .withMessage('Choose a valid order action.'),
  body('note').optional({ values: 'falsy' }).trim().isLength({ max: 500 }),
  handleValidation,
  controller.updateStatus
);

router.get(
  '/:id/payment-proofs',
  param('id').isInt({ min: 1 }).withMessage('Order not found.'),
  handleValidation,
  controller.listPaymentProofs
);
router.get(
  '/:id/payment-proofs/:proofId/file',
  param('id').isInt({ min: 1 }),
  param('proofId').isInt({ min: 1 }),
  handleValidation,
  controller.getPaymentProofFile
);
router.post(
  '/:id/payment-proofs/:proofId/verify',
  param('id').isInt({ min: 1 }),
  param('proofId').isInt({ min: 1 }),
  handleValidation,
  controller.verifyPaymentProof
);
router.post(
  '/:id/payment-proofs/:proofId/reject',
  param('id').isInt({ min: 1 }),
  param('proofId').isInt({ min: 1 }),
  body('note').optional({ values: 'falsy' }).trim().isLength({ max: 500 }),
  handleValidation,
  controller.rejectPaymentProof
);
router.patch(
  '/:id/delivery',
  param('id').isInt({ min: 1 }).withMessage('Order not found.'),
  body('courier_name').optional({ values: 'falsy' }).trim().isLength({ max: 120 }),
  body('courier_phone').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  handleValidation,
  controller.updateDelivery
);

module.exports = router;
