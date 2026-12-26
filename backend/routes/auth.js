const express = require('express');
const { body } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const { requireStaff, requirePermission } = require('../middleware/permissions');
const controller = require('../controllers/authController');

const router = express.Router();

const loginRules = [
  body('username')
    .trim()
    .isLength({ min: 3, max: 60 })
    .withMessage('Enter your username.')
    .matches(/^[A-Za-z0-9._-]+$/)
    .withMessage('Username has a character that is not allowed.'),
  body('password')
    .isString()
    .isLength({ min: 1, max: 100 })
    .withMessage('Enter your password.'),
];

const codeRules = [
  body('code')
    .isString()
    .trim()
    .matches(/^\d{6}$/)
    .withMessage('Enter the 6-digit code from your authenticator app.'),
];

router.post('/login', loginRules, handleValidation, controller.login);
router.post('/2fa/verify', codeRules, handleValidation, controller.verifyTwoFactor);
router.post(
  '/2fa/recover',
  body('recovery_code')
    .isString()
    .trim()
    .isLength({ min: 6, max: 40 })
    .withMessage('Enter a recovery code.'),
  handleValidation,
  controller.recoverTwoFactor
);
router.post('/logout', controller.logout);

router.get('/me', requireStaff({ allowDuringPasswordChange: true }), controller.me);

router.put(
  '/password',
  requireStaff({ allowDuringPasswordChange: true }),
  body('currentPassword').isString().isLength({ min: 1, max: 100 }).withMessage('Enter your current password.'),
  body('newPassword')
    .isString()
    .isLength({ min: 12, max: 100 })
    .withMessage('The new password must have 12 to 100 characters.'),
  handleValidation,
  controller.changePassword
);

router.get('/activity', requirePermission('audit.view'), controller.activity);

module.exports = router;
