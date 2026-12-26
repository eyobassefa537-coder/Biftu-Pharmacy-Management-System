const reportService = require('../services/reportService');
const analyticsService = require('../services/analyticsService');
const dashboardService = require('../services/dashboardService');
const { asyncHandler } = require('../utils/async');

const report = (fn) => asyncHandler(async (req, res) => res.json(await fn(req.query)));

module.exports = {
  /* The full summary needs reports.view. A role with sales.view only gets
     the cashier summary, so no cost, profit or month figure leaves the server. */
  dashboard: asyncHandler(async (req, res) => {
    const canReadReports = (req.permissions || []).includes('reports.view');
    res.json(canReadReports ? await dashboardService.summary() : await dashboardService.cashierSummary());
  }),
  inventory: report(reportService.inventory),
  lowStock: report(reportService.lowStock),
  outOfStock: report(reportService.outOfStock),
  expired: report(reportService.expired),
  expiring: report(reportService.expiring),
  movements: report(reportService.movements),
  sales: report(reportService.sales),
  purchases: report(reportService.purchases),
  valuation: report(reportService.valuation),
  analytics: report(analyticsService.summary),
  medicineAnalytics: asyncHandler(async (req, res) =>
    res.json(await analyticsService.medicineDetail(req.params.id, req.query))
  ),
  slowMoving: report(analyticsService.slowMoving),
  noSales: report(analyticsService.noSales),
  profit: report(analyticsService.profit),
};
