/* Reports: inventory, expiry, movement, sales and purchases, with printing. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var REPORTS = {
    inventory: 'Current inventory',
    'low-stock': 'Low stock',
    'out-of-stock': 'Out of stock',
    expired: 'Expired medicine',
    expiring: 'Near expiry',
    'stock-movements': 'Stock movements',
    sales: 'Sales',
    purchases: 'Purchases',
    valuation: 'Inventory value',
  };

  function table(head, rows) {
    return (
      '<div class="table-wrap"><table class="data"><thead><tr>' + head + '</tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>'
    );
  }

  function build(type, data) {
    var rows = data.rows || data.categories || [];

    if (type === 'inventory' || type === 'valuation') {
      var list = type === 'valuation' ? data.categories : data.rows;
      var head =
        '<th>Code</th><th>Medicine</th><th>Category</th><th class="text-right">Quantity</th>' +
        '<th class="text-right">Cost value</th><th class="text-right">Retail value</th>';
      var body = list.length
        ? list
            .map(function (row) {
              return (
                '<tr><td>' + UI.esc(row.code || '—') + '</td>' +
                '<td class="name">' + UI.esc(row.name || row.category) + '</td>' +
                '<td>' + UI.esc(row.category || '') + '</td>' +
                '<td class="text-right">' + (row.quantity || 0) + '</td>' +
                '<td class="text-right">' + UI.money(row.cost_value) + '</td>' +
                '<td class="text-right">' + UI.money(row.retail_value) + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="6" class="empty">No record.</td></tr>';
      return (
        table(head, body) +
        '<div class="card-body"><div class="totals">' +
        '<div class="row"><span>Total quantity</span><strong>' + (data.totals.quantity || 0) + '</strong></div>' +
        '<div class="row"><span>Total cost value</span><strong>' + UI.money(data.totals.cost_value) + ' ETB</strong></div>' +
        '<div class="row"><span>Total retail value</span><strong>' + UI.money(data.totals.retail_value) + ' ETB</strong></div>' +
        '</div></div>'
      );
    }

    if (type === 'low-stock' || type === 'out-of-stock') {
      var stockRows = data.rows.length
        ? data.rows
            .map(function (row) {
              return (
                '<tr><td>' + UI.esc(row.code) + '</td><td class="name">' + UI.esc(row.name) + '</td>' +
                '<td class="text-right">' + row.quantity + '</td>' +
                '<td class="text-right">' + row.min_stock_level + '</td>' +
                '<td>' + (row.quantity <= 0 ? 'Order at once' : 'Reorder') + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="5" class="empty">No record.</td></tr>';
      return table(
        '<th>Code</th><th>Medicine</th><th class="text-right">Remaining</th><th class="text-right">Minimum</th><th>Action</th>',
        stockRows
      );
    }

    if (type === 'expired' || type === 'expiring') {
      var batchRows = data.rows.length
        ? data.rows
            .map(function (row) {
              return (
                '<tr><td>' + UI.esc(row.code) + '</td><td class="name">' + UI.esc(row.name) + '</td>' +
                '<td>' + UI.esc(row.batch_number) + '</td>' +
                '<td class="nowrap">' + UI.formatDate(row.expiry_date) + '</td>' +
                '<td class="text-right">' + row.days_to_expiry + '</td>' +
                '<td class="text-right">' + row.quantity_available + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="6" class="empty">No record.</td></tr>';
      return table(
        '<th>Code</th><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="text-right">Days</th><th class="text-right">Quantity</th>',
        batchRows
      );
    }

    if (type === 'stock-movements') {
      var mvRows = data.rows.length
        ? data.rows
            .map(function (row) {
              return (
                '<tr><td class="nowrap">' + UI.formatDate(row.created_at, true) + '</td>' +
                '<td>' + UI.esc(row.code) + '</td><td class="name">' + UI.esc(row.medicine_name) + '</td>' +
                '<td>' + UI.esc(row.type) + '</td>' +
                '<td class="text-right">' + (Number(row.quantity_change) > 0 ? '+' : '') + row.quantity_change + '</td>' +
                '<td class="text-right">' + row.quantity_after + '</td>' +
                '<td>' + UI.esc(row.reason || '') + '</td>' +
                '<td>' + UI.esc(row.staff_name || '') + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="8" class="empty">No record.</td></tr>';
      return (
        table(
          '<th>Date</th><th>Code</th><th>Medicine</th><th>Type</th><th class="text-right">Change</th>' +
            '<th class="text-right">After</th><th>Reason</th><th>Staff</th>',
          mvRows
        ) +
        '<div class="card-body"><div class="totals">' +
        '<div class="row"><span>Total in</span><strong>' + data.totals.in + '</strong></div>' +
        '<div class="row"><span>Total out</span><strong>' + data.totals.out + '</strong></div>' +
        '</div></div>'
      );
    }

    if (type === 'sales') {
      var saleRows = data.rows.length
        ? data.rows
            .map(function (row) {
              return (
                '<tr><td class="nowrap">' + UI.esc(row.receipt_no) + '</td>' +
                '<td class="nowrap">' + UI.formatDate(row.created_at, true) + '</td>' +
                '<td>' + UI.esc(row.staff_name || '') + '</td>' +
                '<td class="text-right">' + row.line_count + '</td>' +
                '<td class="text-right">' + UI.money(row.subtotal) + '</td>' +
                '<td class="text-right">' + UI.money(row.discount) + '</td>' +
                '<td class="text-right">' + UI.money(row.gross_total) + '</td>' +
                '<td class="text-right">' + UI.money(row.refund_total) + '</td>' +
                '<td class="text-right">' + UI.money(row.net_total) + '</td>' +
                '<td>' + UI.esc(row.status) + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="10" class="empty">No record.</td></tr>';

      function periodTable(title, rows, label) {
        if (!rows || rows.length === 0) return '';
        var head =
          '<th>' + title + '</th><th class="text-right">Sales</th>' +
          '<th class="text-right">Gross</th><th class="text-right">Refunds</th>' +
          '<th class="text-right">Net</th>';
        var body = rows
          .map(function (row) {
            return (
              '<tr><td class="nowrap">' + UI.esc(label(row)) + '</td>' +
              '<td class="text-right">' + row.sale_count + '</td>' +
              '<td class="text-right">' + UI.money(row.gross_total) + '</td>' +
              '<td class="text-right">' + UI.money(row.refund_total) + '</td>' +
              '<td class="text-right"><strong>' + UI.money(row.net_total) + '</strong></td></tr>'
            );
          })
          .join('');
        return '<div class="section-title"><h2>' + title + '</h2></div>' + table(head, body);
      }

      return (
        table(
          '<th>Receipt</th><th>Date</th><th>Staff</th><th class="text-right">Lines</th>' +
            '<th class="text-right">Subtotal</th><th class="text-right">Discount</th>' +
            '<th class="text-right">Gross</th><th class="text-right">Refund</th>' +
            '<th class="text-right">Net</th><th>Status</th>',
          saleRows
        ) +
        '<div class="card-body"><div class="totals">' +
        '<div class="row"><span>Completed sales</span><strong>' + data.totals.sale_count + '</strong></div>' +
        '<div class="row"><span>Cancelled</span><strong>' + data.totals.cancelled_count + '</strong></div>' +
        '<div class="row"><span>Discount given</span><strong>' + UI.money(data.totals.discount) + ' ETB</strong></div>' +
        '<div class="row"><span>Gross sales</span><strong>' + UI.money(data.totals.gross_total) + ' ETB</strong></div>' +
        '<div class="row"><span>Refunds</span><strong>-' + UI.money(data.totals.refund_total) + ' ETB</strong></div>' +
        '<div class="row grand"><span>Net sales</span><strong>' + UI.money(data.totals.net_total) + ' ETB</strong></div>' +
        '</div></div>' +
        periodTable('Daily sales', data.daily, function (row) {
          return row.day;
        }) +
        periodTable('Weekly sales', data.weekly, function (row) {
          return 'Week ' + row.week_no + ' (' + row.week_start + ' to ' + row.week_end + ')';
        }) +
        periodTable('Monthly sales', data.monthly, function (row) {
          return row.month;
        })
      );
    }

    if (type === 'purchases') {
      var purchaseRows = data.rows.length
        ? data.rows
            .map(function (row) {
              return (
                '<tr><td class="nowrap">' + UI.esc(row.po_number) + '</td>' +
                '<td>' + UI.esc(row.supplier_name) + '</td>' +
                '<td>' + UI.esc(row.supplier_invoice_no || '') + '</td>' +
                '<td class="nowrap">' + UI.formatDate(row.order_date) + '</td>' +
                '<td class="text-right">' + UI.money(row.total) + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="5" class="empty">No record.</td></tr>';
      return (
        table('<th>PO number</th><th>Supplier</th><th>Invoice</th><th>Date</th><th class="text-right">Total</th>', purchaseRows) +
        '<div class="card-body"><div class="totals">' +
        '<div class="row"><span>Purchases</span><strong>' + data.totals.count + '</strong></div>' +
        '<div class="row grand"><span>Total cost</span><strong>' + UI.money(data.totals.total) + ' ETB</strong></div>' +
        '</div></div>'
      );
    }

    return '<div class="empty">Choose a report.</div>';
  }

  window.BiftuViews.reports = async function (container) {
    var state = { type: 'inventory', from: '', to: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar report-toolbar">' +
      '<select class="input" id="rp-type">' +
      Object.keys(REPORTS)
        .map(function (key) {
          return '<option value="' + key + '">' + REPORTS[key] + '</option>';
        })
        .join('') +
      '</select>' +
      '<input class="input" id="rp-from" type="date" title="From date">' +
      '<input class="input" id="rp-to" type="date" title="To date">' +
      '<div class="btn-row"><a class="btn secondary" href="#analytics">Sales analytics</a>' +
      '<button class="btn primary" type="button" id="rp-print">Print report</button></div>' +
      '</div>' +
      '<div id="rp-area"></div>';

    var area = container.querySelector('#rp-area');

    container.querySelector('#rp-type').addEventListener('change', function (e) {
      state.type = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#rp-from').addEventListener('change', function (e) {
      state.from = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#rp-to').addEventListener('change', function (e) {
      state.to = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#rp-print').addEventListener('click', function () {
      window.print();
    });

    async function load() {
      area.innerHTML = '<div class="card"><div class="empty">Loading…</div></div>';
      var params = new URLSearchParams();
      if (state.from) params.set('from', state.from);
      if (state.to) params.set('to', state.to);
      params.set('page', state.page);
      params.set('limit', 50);

      try {
        var data = await UI.api('/api/reports/' + state.type + '?' + params.toString());
      } catch (err) {
        area.innerHTML = '<div class="card"><div class="empty">' + UI.esc(err.message) + '</div></div>';
        return;
      }

      var range = state.from || state.to
          ? 'Period: ' + (state.from || 'start') + ' to ' + (state.to || 'today')
          : 'Generated ' + new Date().toLocaleString('en-GB');

      area.innerHTML =
        '<div class="card">' +
        '<div class="print-head"><h2>Biftu Pharmacy — ' + REPORTS[state.type] + '</h2>' +
        '<div class="sub">Jimma, Ethiopia · ' + UI.esc(range) + '</div></div>' +
        '<div class="card-head no-print"><h3>' + REPORTS[state.type] + '</h3><div class="spacer"></div>' +
        '<span class="muted small">' + UI.esc(range) + '</span></div>' +
        build(state.type, data) +
        '<div id="rp-pager"></div>' +
        '</div>';

      if (data && data.pages > 1) {
        var pagerBox = area.querySelector('#rp-pager');
        if (pagerBox) pagerBox.appendChild(UI.pager(data, function (page) {
          state.page = page;
          load();
        }));
      }
    }

    load();
  };
})();
