const express = require('express');
const express_raw = require('express').raw;
const { body, param, query } = require('express-validator');
const { requireCustomer } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/orderController');

const router = express.Router();

const idRule = param('id').isInt({ min: 1 }).withMessage('Order not found.');

router.use(requireCustomer);

router.get('/payment-config', controller.paymentConfig);
router.get('/', controller.mine);

router.post(
  '/',
  body('items').isArray({ min: 1, max: 100 }).withMessage('Add at least one medicine to the order.'),
  body('items.*.medicine_id').isInt({ min: 1 }).withMessage('A medicine is not valid.'),
  body('items.*.quantity').isInt({ min: 1, max: 1000 }).withMessage('The quantity must be 1 or more.'),
  body('payment_method')
    .optional({ values: 'falsy' })
    .isIn(['online', 'pickup', 'bank_transfer'])
    .withMessage('Choose a valid payment method.'),
  body('fulfillment')
    .optional({ values: 'falsy' })
    .isIn(['delivery', 'pickup'])
    .withMessage('Choose delivery or pickup.'),
  body('delivery_name').trim().isLength({ min: 2, max: 120 }).withMessage('Enter the receiver name.'),
  body('delivery_phone').trim().isLength({ min: 7, max: 40 }).withMessage('Enter a valid delivery phone number.'),
  /* A pickup order needs no address. */
  body('delivery_city')
    .if(body('fulfillment').not().equals('pickup'))
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Enter the city or town.'),
  body('delivery_area')
    .if(body('fulfillment').not().equals('pickup'))
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Enter the area or woreda.'),
  body('delivery_address')
    .if(body('fulfillment').not().equals('pickup'))
    .trim()
    .isLength({ min: 5, max: 255 })
    .withMessage('Enter the address detail.'),
  body('delivery_note').optional({ values: 'falsy' }).trim().isLength({ max: 255 }),
  body('client_reference')
    .notEmpty()
    .withMessage('The order reference is missing. Reload the cart and try again.')
    .trim()
    .isLength({ min: 8, max: 64 })
    .withMessage('The order reference must be 8 to 64 characters.'),
  /* Optional bank transfer proof sent with the order from checkout. */
  body('bank_reference')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ min: 3, max: 100 })
    .withMessage('Enter the bank reference from your transfer.'),
  body('proof_amount')
    .optional({ values: 'falsy' })
    .isFloat({ min: 0 })
    .withMessage('The transferred amount must be 0 or more.'),
  body('proof_filename')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 200 })
    .withMessage('The file name is too long.'),
  body('proof_file')
    .optional({ values: 'falsy' })
    .isString()
    .withMessage('The receipt file is not valid.')
    .isLength({ max: 7500000 })
    .withMessage('The proof file must be 5 MB or smaller.'),
  body('proof_description')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 500 })
    .withMessage('The payment description is too long.'),
  handleValidation,
  controller.create
);

router.get('/:id', idRule, handleValidation, controller.getMine);
router.post('/:id/cancel', idRule, handleValidation, controller.cancelMine);
router.post('/:id/pay', idRule, handleValidation, controller.pay);
router.post('/:id/verify-payment', idRule, handleValidation, controller.verifyPayment);
/* The receipt file is the raw request body. The bank facts travel in the
   query string and the file type is checked from the file bytes on the server. */
router.post(
  '/:id/payment-proof',
  idRule,
  query('bank_reference').trim().isLength({ min: 3, max: 100 }).withMessage('Enter the bank reference.'),
  query('amount').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('The amount must be 0 or more.'),
  query('filename').optional({ values: 'falsy' }).trim().isLength({ max: 200 }).withMessage('The file name is too long.'),
  query('description').optional({ values: 'falsy' }).trim().isLength({ max: 500 }).withMessage('The payment description is too long.'),
  express_raw({ type: () => true, limit: '5mb' }),
  handleValidation,
  controller.submitPaymentProof
);
router.get(
  '/:id/payment-proofs/:proofId/file',
  idRule,
  param('proofId').isInt({ min: 1 }).withMessage('Proof not found.'),
  handleValidation,
  controller.getMinePaymentProofFile
);

module.exports = router;
