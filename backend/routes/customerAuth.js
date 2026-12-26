const express = require('express');
const { body } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const { requireCustomer } = require('../middleware/permissions');
const controller = require('../controllers/customerAuthController');
const { registrationRateLimit } = controller;

const router = express.Router();

router.post(
  '/register',
  registrationRateLimit,
  body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('Enter your full name.'),
  body('phone')
    .isString()
    .withMessage('Enter your phone number.')
    .customSanitizer((value) => String(value || '').trim()),
  body('password').isString().isLength({ min: 10, max: 100 }).withMessage('The password must have 10 to 100 characters.'),
  handleValidation,
  controller.register
);

router.post(
  '/login',
  body('phone').isString().isLength({ min: 9, max: 20 }).withMessage('Enter your phone number.'),
  body('password').isString().isLength({ min: 1, max: 100 }).withMessage('Enter your password.'),
  handleValidation,
  controller.login
);

router.post('/logout', controller.logout);
router.get('/me', requireCustomer, controller.me);
router.get('/medicines', requireCustomer, controller.medicines);

module.exports = router;
