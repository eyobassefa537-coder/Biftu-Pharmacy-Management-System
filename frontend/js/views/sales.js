/* Sales history: receipts, details and cancellation. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  window.BiftuViews.sales = async function (container) {
    var state = { q: '', status: '', from: '', to: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="sl-q" type="search" placeholder="Search receipt number or staff">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="sl-status"><option value="">All status</option>' +
      '<option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>' +
      '<input class="input" id="sl-from" type="date" title="From date">' +
      '<input class="input" id="sl-to" type="date" title="To date">' +
      '<a class="btn primary" href="#pos">New sale</a>' +
      '</div>' +
      '<div class="card"><div class="card-head"><h3>Sales</h3><div class="spacer"></div>' +
      '<span class="muted small" id="sl-summary"></span></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Receipt</th><th>Date</th><th>Staff</th><th class="text-right">Lines</th>' +
      '<th class="text-right">Total</th><th>Status</th><th></th>' +
      '</tr></thead><tbody id="sl-body"><tr><td colspan="7" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="sl-pager"></div></div>';

    var body = container.querySelector('#sl-body');
    var pagerBox = container.querySelector('#sl-pager');
    var summary = container.querySelector('#sl-summary');

    var search = container.querySelector('#sl-q');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });
    container.querySelector('#sl-status').addEventListener('change', function (e) {
      state.status = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#sl-from').addEventListener('change', function (e) {
      state.from = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#sl-to').addEventListener('change', function (e) {
      state.to = e.target.value;
      state.page = 1;
      load();
    });

    async function load() {
      var params = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.q) params.set('q', state.q);
      if (state.status) params.set('status', state.status);
      if (state.from) params.set('from', state.from);
      if (state.to) params.set('to', state.to);

      try {
        var result = await UI.api('/api/sales?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="7" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      summary.textContent =
        result.summary.sale_count + ' sale(s) · gross ' + UI.money(result.summary.gross_total) +
        ' · refunded ' + UI.money(result.summary.refund_total) +
        ' · net ' + UI.money(result.summary.total_sales) + ' ETB';

      if (result.data.length === 0) {
        body.innerHTML = '<tr><td colspan="7" class="empty">No sale for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (sale) {
          return (
            '<tr><td class="nowrap"><strong>' + UI.esc(sale.receipt_no) + '</strong></td>' +
            '<td class="nowrap">' + UI.formatDate(sale.created_at, true) + '</td>' +
            '<td>' + UI.esc(sale.staff_name || '—') + '</td>' +
            '<td class="text-right">' + sale.line_count + '</td>' +
            '<td class="text-right"><strong>' + UI.money(sale.total) + '</strong></td>' +
            '<td>' + UI.badge(sale.status) + '</td>' +
            '<td><div class="tbl-actions">' +
            '<button class="btn secondary small" type="button" data-view="' + sale.id + '">View</button>' +
            (UI.can('sales.cancel') && sale.status !== 'cancelled'
              ? '<button class="btn ghost small" type="button" data-cancel="' + sale.id + '">Cancel</button>'
              : '') +
            '</div></td></tr>'
          );
        })
        .join('');

      pagerBox.innerHTML = '';
      pagerBox.appendChild(
        UI.pager(result, function (page) {
          state.page = page;
          load();
        })
      );

      body.querySelectorAll('[data-view]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          try {
            var res = await UI.api('/api/sales/' + btn.getAttribute('data-view'));
            window.BiftuReceipt.show(res.data);
          } catch (err) {
            UI.toast(err.message, 'error');
          }
        });
      });

      body.querySelectorAll('[data-cancel]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var ok = await UI.confirm(
            'Cancel this sale? The medicines go back into stock. This cannot be undone.',
            'Cancel the sale'
          );
          if (!ok) return;
          try {
            await UI.api('/api/sales/' + btn.getAttribute('data-cancel') + '/cancel', {
              method: 'POST',
              body: { reason: 'Cancelled from the sales list' },
            });
            UI.toast('Sale cancelled. Stock restored.');
            load();
          } catch (err) {
            UI.toast(err.message, 'error');
          }
        });
      });
    }

    load();
  };
})();
