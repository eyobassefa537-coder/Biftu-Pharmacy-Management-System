const express = require('express');
const { requirePermission } = require('../middleware/permissions');
const controller = require('../controllers/inventoryController');

const router = express.Router();

/* Staff alerts are built from the current stock rows, not from stored
   messages, so they are never out of date. */
router.get('/alerts', requirePermission('notifications.view'), controller.alerts);

module.exports = router;
