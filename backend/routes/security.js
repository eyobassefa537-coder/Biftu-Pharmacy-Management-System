const express = require('express');
const { body, param } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const { requireStaff } = require('../middleware/permissions');
const { requirePasswordConfirm } = require('../middleware/confirmPassword');
const controller = require('../controllers/securityController');

const router = express.Router();

const codeRule = body('code')
  .isString()
  .trim()
  .matches(/^\\d{6}$/)
  .withMessage('Enter the 6-digit code from your authenticator app.');

const recoveryRule = body('recovery_code')
  .isString()
  .trim()
  .isLength({ min: 6, max: 40 })
  .withMessage('Enter a recovery code.');

router.put(
  '/profile',
  requireStaff(),
  requirePasswordConfirm,
  body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('The full name is required.'),
  body('username').trim().isLength({ min: 3, max: 60 }).withMessage('The username is required.')
    .matches(/^[A-Za-z0-9._-]+$/).withMessage('The username has a character that is not allowed.'),
  handleValidation,
  controller.updateProfile
);

router.get('/status', requireStaff(), controller.status);
router.get('/sessions', requireStaff(), controller.sessions);
router.get('/login-history', requireStaff(), controller.loginHistory);

router.delete('/', requireStaff(), requirePasswordConfirm, controller.revokeOtherSessions);
router.delete(
  '/sessions/:id',
  requireStaff(),
  param('id').isLength({ min: 8, max: 64 }).withMessage('The session id is not valid.'),
  handleValidation,
  controller.revokeSession
);

router.put(
  '/session-timeout',
  requireStaff(),
  body('minutes').isInt({ min: 5, max: 480 }).withMessage('Choose 5 to 480 minutes.'),
  handleValidation,
  controller.setSessionTimeout
);

router.post('/2fa/setup', requireStaff(), controller.setupTwoFactor);
router.post('/2fa/enable', requireStaff(), codeRule, handleValidation, controller.enableTwoFactor);
router.post(
  '/2fa/disable',
  requireStaff(),
  requirePasswordConfirm,
  codeRule,
  handleValidation,
  controller.disableTwoFactor
);
router.post('/recovery-codes', requireStaff(), requirePasswordConfirm, controller.regenerateRecoveryCodes);

module.exports = router;
module.exports.recoveryRule = recoveryRule;
