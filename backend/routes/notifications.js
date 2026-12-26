const express = require('express');
const { requirePermission } = require('../middleware/permissions');
const controller = require('../controllers/notificationController');
const inventoryController = require('../controllers/inventoryController');

const router = express.Router();

/* Staff alerts are built from the current stock rows, not from stored
   messages, so they are never out of date. */
/* The stock-only shape stays for the dashboard warning card. */
router.get('/alerts', requirePermission('notifications.view'), inventoryController.alerts);
router.get('/', requirePermission('notifications.view'), controller.list);
router.get('/count', requirePermission('notifications.view'), controller.count);

module.exports = router;
