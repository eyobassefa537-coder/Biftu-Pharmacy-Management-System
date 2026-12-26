const express = require('express');
const { requirePermission, requireAnyPermission } = require('../middleware/permissions');
const controller = require('../controllers/reportController');

const router = express.Router();

/* Every role has a first screen. A seller who cannot read reports gets the
   small cashier summary instead of the full report numbers. */
router.get('/dashboard', requireAnyPermission(['reports.view', 'sales.view']), controller.dashboard);

router.get('/inventory', requirePermission('reports.view'), controller.inventory);
router.get('/low-stock', requirePermission('reports.view'), controller.lowStock);
router.get('/out-of-stock', requirePermission('reports.view'), controller.outOfStock);
router.get('/expired', requirePermission('reports.view'), controller.expired);
router.get('/expiring', requirePermission('reports.view'), controller.expiring);
router.get('/stock-movements', requirePermission('reports.view'), controller.movements);
router.get('/sales', requirePermission('reports.view'), controller.sales);
router.get('/purchases', requirePermission('purchases.view'), controller.purchases);
router.get('/valuation', requirePermission('reports.finance'), controller.valuation);

/* Medicine sales analytics: the graphs, the ranking and the popup. */
router.get('/analytics/medicines/:id', requirePermission('reports.view'), controller.medicineAnalytics);
router.get('/analytics', requirePermission('reports.view'), controller.analytics);
router.get('/slow-moving', requirePermission('reports.view'), controller.slowMoving);
router.get('/no-sales', requirePermission('reports.view'), controller.noSales);
/* Money kept, VAT taken out, cost and profit. */
router.get('/profit', requirePermission('reports.finance'), controller.profit);

module.exports = router;
