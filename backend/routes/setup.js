const express = require('express');
const { body } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/setupController');

const router = express.Router();

const createRules = [
  body('full_name')
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Enter your full name.'),
  body('username')
    .trim()
    .isLength({ min: 3, max: 60 })
    .withMessage('The username must have 3 to 60 characters.')
    .matches(/^[A-Za-z0-9._-]+$/)
    .withMessage('The username has a character that is not allowed.'),
  body('password')
    .isString()
    .isLength({ min: 12, max: 100 })
    .withMessage('The password must have 12 to 100 characters.'),
  body('confirm_password')
    .isString()
    .isLength({ min: 12, max: 100 })
    .withMessage('Repeat the password.'),
];

router.get('/status', controller.status);
router.post('/owner', createRules, handleValidation, controller.createOwner);

module.exports = router;
