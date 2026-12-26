const express = require('express');
const { requirePermission, requireStaff } = require('../middleware/permissions');
const controller = require('../controllers/settingsController');

const router = express.Router();

/* Any signed-in staff member needs the shop facts for a receipt. */
router.get('/receipt', requireStaff(), controller.receipt);

router.get('/', requirePermission('settings.manage'), controller.get);
router.put('/', requirePermission('settings.manage'), controller.update);

module.exports = router;
