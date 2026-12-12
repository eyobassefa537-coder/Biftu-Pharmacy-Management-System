/* Dashboard: today's numbers, stock warnings and recent sales. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  /* Cashier first screen. The server sends today's receipts, today's takings
     and stock availability only. It sends no report, cost or profit numbers. */
  function renderCashier(container, d) {
    var counts = d.alerts.counts;

    var warnings = d.alerts.out_of_stock
      .concat(d.alerts.low_stock)
      .map(function (m) {
        var out = Number(m.quantity) <= 0;
        return (
          '<div class="alert-box' + (out ? ' danger' : '') + '">' +
          '<div><div class="alert-name">' + UI.esc(m.name) + '</div>' +
          '<div class="alert-meta">' + UI.esc(m.code) + ' · ' +
          (out ? 'no stock left' : m.quantity + ' left · minimum ' + m.min_stock_level) +
          '</div></div>' +
          '<div class="spacer"></div>' +
          '<span class="badge ' + (out ? 'danger' : 'warn') + '">' +
          (out ? 'Out of stock' : 'Low stock') + '</span>' +
          '</div>'
        );
      });

    var saleRows = d.recent_sales
      .map(function (sale) {
        return (
          '<tr><td class="nowrap">' + UI.esc(sale.receipt_no) + '</td>' +
          '<td>' + UI.esc(sale.staff_name || '—') + '</td>' +
          '<td class="nowrap">' + UI.formatDate(sale.created_at, true) + '</td>' +
          '<td class="text-right nowrap">' + UI.money(sale.total) + ' ETB</td>' +
          '<td>' + UI.badge(sale.status) + '</td></tr>'
        );
      })
      .join('');

    container.innerHTML =
      '<div class="grid kpi-grid">' +
      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Sales today</span>' +
      '<span class="kpi-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></span></div>' +
      '<div class="kpi-value">' + UI.money(d.today.total) + ' <span class="small muted">ETB</span></div>' +
      '<div class="kpi-note">Today\'s takings · refunded ' + UI.money(d.today.refund_total) + '</div></div>' +

      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Receipts today</span>' +
      '<span class="kpi-icon blue"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 3h6l1 3H8z"/><path d="M6 6h12v15H6z"/><path d="M9 11h6M9 15h4"/></svg></span></div>' +
      '<div class="kpi-value">' + d.today.sale_count + '</div>' +
      '<div class="kpi-note">Completed sales</div></div>' +

      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Medicines in stock</span>' +
      '<span class="kpi-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="M8.5 8.5 15.5 15.5"/></svg></span></div>' +
      '<div class="kpi-value">' + d.available_medicines + '</div>' +
      '<div class="kpi-note">Ready to sell</div></div>' +

      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Cannot sell now</span>' +
      '<span class="kpi-icon ' + (counts.out_of_stock > 0 ? 'red' : '') + '">' +
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></span></div>' +
      '<div class="kpi-value">' + counts.out_of_stock + '</div>' +
      '<div class="kpi-note"><strong>' + counts.low_stock + '</strong> near the minimum</div></div>' +
      '</div>' +

      '<div class="grid two-col" style="margin-top:18px">' +
      '<div class="card"><div class="card-head"><h3>Today\'s sales</h3><div class="spacer"></div>' +
      (UI.can('sales.view') ? '<a class="btn secondary small" href="#sales">Sales history</a>' : '') +
      '</div>' +
      '<div class="table-wrap"><table class="data compact"><thead><tr>' +
      '<th>Receipt</th><th>Staff</th><th>Time</th><th class="text-right">Total</th><th>Status</th>' +
      '</tr></thead><tbody>' +
      (saleRows || '<tr><td colspan="5" class="empty">No sale yet today.</td></tr>') +
      '</tbody></table></div></div>' +

      '<div class="card"><div class="card-head"><h3>Medicine availability</h3></div>' +
      '<div class="card-body">' +
      (warnings.length === 0
        ? '<div class="empty">Every medicine is above its minimum.</div>'
        : warnings.join('')) +
      '</div></div>' +
      '</div>' +

      '<div class="section-title"><h2>Quick actions</h2></div>' +
      '<div class="btn-row">' +
      (UI.can('sales.create') ? '<a class="btn primary" href="#pos">New sale</a>' : '') +
      (UI.can('sales.view') ? '<a class="btn secondary" href="#sales">Sales history</a>' : '') +
      (UI.can('medicines.view') ? '<a class="btn secondary" href="#medicines">Medicines</a>' : '') +
      '</div>';
  }

  window.BiftuViews.dashboard = async function (container) {
    var d = await UI.api('/api/reports/dashboard');
    if (d.scope === 'cashier') {
      renderCashier(container, d);
      return;
    }
    var counts = d.alerts.counts;

    var lowRows = d.alerts.low_stock.map(function (m) {
      return (
        '<div class="alert-box">' +
        '<div><div class="alert-name">' + UI.esc(m.name) + '</div>' +
        '<div class="alert-meta">' + UI.esc(m.code) + ' · remaining ' + m.quantity +
        ' · minimum ' + m.min_stock_level + '</div></div>' +
        '<div class="spacer"></div>' +
        '<a class="btn secondary small" href="#inventory">Reorder</a>' +
        '</div>'
      );
    });

    var outRows = d.alerts.out_of_stock.map(function (m) {
      return (
        '<div class="alert-box danger">' +
        '<div><div class="alert-name">' + UI.esc(m.name) + '</div>' +
        '<div class="alert-meta">' + UI.esc(m.code) + ' · no stock left</div></div>' +
        '<div class="spacer"></div>' +
        '<span class="badge danger">Out of stock</span>' +
        '</div>'
      );
    });

    var expiringRows = d.alerts.expiring.map(function (b) {
      return (
        '<div class="alert-box">' +
        '<div><div class="alert-name">' + UI.esc(b.name) + '</div>' +
        '<div class="alert-meta">Batch ' + UI.esc(b.batch_number) + ' · ' + b.quantity_available +
        ' left · expires in ' + b.days_to_expiry + ' day(s)</div></div>' +
        '<div class="spacer"></div>' +
        '<span class="badge warn">' + UI.formatDate(b.expiry_date) + '</span>' +
        '</div>'
      );
    });

    var recentRows = d.recent_sales
      .map(function (sale) {
        return (
          '<tr><td class="nowrap">' + UI.esc(sale.receipt_no) + '</td>' +
          '<td>' + UI.esc(sale.staff_name || '—') + '</td>' +
          '<td class="nowrap">' + UI.formatDate(sale.created_at, true) + '</td>' +
          '<td class="text-right nowrap">' + UI.money(sale.total) + ' ETB</td>' +
          '<td>' + UI.badge(sale.status) + '</td></tr>'
        );
      })
      .join('');

    container.innerHTML =
      '<div class="grid kpi-grid">' +
      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Sales today</span>' +
      '<span class="kpi-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></span></div>' +
      '<div class="kpi-value">' + UI.money(d.today.total) + ' <span class="small muted">ETB</span></div>' +
      '<div class="kpi-note"><strong>' + d.today.sale_count + '</strong> sale(s) today · gross ' +
      UI.money(d.today.gross_total) + ' · refunded ' + UI.money(d.today.refund_total) + '</div></div>' +

      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">This month</span>' +
      '<span class="kpi-icon blue"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 9h18"/></svg></span></div>' +
      '<div class="kpi-value">' + UI.money(d.month.total) + ' <span class="small muted">ETB</span></div>' +
      '<div class="kpi-note"><strong>' + d.month.sale_count + '</strong> sale(s) · refunded ' +
      UI.money(d.month.refund_total) + '</div></div>' +

      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Medicines</span>' +
      '<span class="kpi-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="M8.5 8.5 15.5 15.5"/></svg></span></div>' +
      '<div class="kpi-value">' + (d.medicines.active || 0) + '</div>' +
      '<div class="kpi-note"><strong>' + d.medicines.total + '</strong> in the catalog</div></div>' +

      '<div class="card kpi"><div class="kpi-top"><span class="kpi-label">Needs attention</span>' +
      '<span class="kpi-icon ' + (counts.low_stock + counts.out_of_stock > 0 ? 'red' : '') + '">' +
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></span></div>' +
      '<div class="kpi-value">' + (counts.low_stock + counts.out_of_stock) + '</div>' +
      '<div class="kpi-note"><strong>' + counts.out_of_stock + '</strong> out · <strong>' +
      counts.low_stock + '</strong> low stock</div></div>' +
      '</div>' +

      '<div class="grid two-col" style="margin-top:18px">' +
      '<div class="card"><div class="card-head"><h3>Stock warnings</h3><div class="spacer"></div>' +
      '<a class="btn secondary small" href="#inventory">Open inventory</a></div>' +
      '<div class="card-body">' +
      (outRows.length + lowRows.length + expiringRows.length === 0
        ? '<div class="empty">No stock warning now. Every medicine is above its minimum.</div>'
        : outRows.join('') + lowRows.join('') + expiringRows.join('')) +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>Recent sales</h3><div class="spacer"></div>' +
      '<a class="btn secondary small" href="#sales">All sales</a></div>' +
      '<div class="table-wrap"><table class="data compact"><thead><tr>' +
      '<th>Receipt</th><th>Staff</th><th>Time</th><th class="text-right">Total</th><th>Status</th>' +
      '</tr></thead><tbody>' +
      (recentRows || '<tr><td colspan="5" class="empty">No sale yet.</td></tr>') +
      '</tbody></table></div></div>' +
      '</div>' +

      '<div class="section-title"><h2>Quick actions</h2></div>' +
      '<div class="btn-row">' +
      (UI.can('sales.create') ? '<a class="btn primary" href="#pos">New sale</a>' : '') +
      (UI.can('medicines.manage') ? '<a class="btn secondary" href="#medicines">Add a medicine</a>' : '') +
      (UI.can('purchases.manage') ? '<a class="btn secondary" href="#purchases">Receive a purchase</a>' : '') +
      (UI.can('reports.view') ? '<a class="btn secondary" href="#reports">Open reports</a>' : '') +
      '</div>';
  };
})();
