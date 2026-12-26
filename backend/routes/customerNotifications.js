const express = require('express');
const { param } = require('express-validator');
const { requireCustomer } = require('../middleware/permissions');
const { handleValidation } = require('../middleware/validate');
const controller = require('../controllers/customerNotificationController');

const router = express.Router();

router.use(requireCustomer);

router.get('/', controller.list);
router.post('/', controller.markAllRead);
router.post('/:id/read', param('id').isInt({ min: 1 }), handleValidation, controller.markRead);

module.exports = router;
