/* Stock movements: every change, with the reason and the staff member. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var TYPES = {
    purchase: ['ok', 'Stock in'],
    sale: ['info', 'Sale'],
    return: ['ok', 'Return'],
    adjustment: ['warn', 'Adjustment'],
    disposal: ['danger', 'Stock out'],
  };

  function typeBadge(type) {
    var item = TYPES[type] || ['', type];
    return '<span class="badge ' + item[0] + '">' + UI.esc(item[1]) + '</span>';
  }

  window.BiftuViews.stock = async function (container) {
    var state = { q: '', type: '', from: '', to: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="mv-q" type="search" placeholder="Search medicine name or code">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="mv-type">' +
      '<option value="">All types</option><option value="purchase">Stock in</option><option value="sale">Sale</option>' +
      '<option value="return">Return</option><option value="adjustment">Adjustment</option><option value="disposal">Stock out</option>' +
      '</select>' +
      '<input class="input" id="mv-from" type="date" title="From date">' +
      '<input class="input" id="mv-to" type="date" title="To date">' +
      '<div class="btn-row">' +
      (UI.can('inventory.adjust') ? '<button class="btn primary" type="button" id="mv-in">Receive stock</button>' : '') +
      '</div></div>' +
      '<div class="card"><div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Date</th><th>Medicine</th><th>Type</th><th class="text-right">Change</th>' +
      '<th class="text-right">Before</th><th class="text-right">After</th>' +
      '<th>Reason</th><th>Staff</th><th>Reference</th>' +
      '</tr></thead><tbody id="mv-body"><tr><td colspan="9" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="mv-pager"></div></div>';

    var body = container.querySelector('#mv-body');
    var pagerBox = container.querySelector('#mv-pager');

    if (container.querySelector('#mv-in')) {
      container.querySelector('#mv-in').addEventListener('click', function () {
        window.BiftuStock.openStockIn();
      });
    }

    var search = container.querySelector('#mv-q');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });
    container.querySelector('#mv-type').addEventListener('change', function (event) {
      state.type = event.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#mv-from').addEventListener('change', function (event) {
      state.from = event.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#mv-to').addEventListener('change', function (event) {
      state.to = event.target.value;
      state.page = 1;
      load();
    });

    async function load() {
      var params = new URLSearchParams({ page: state.page, limit: 25 });
      if (state.q) params.set('q', state.q);
      if (state.type) params.set('type', state.type);
      if (state.from) params.set('from', state.from);
      if (state.to) params.set('to', state.to);

      try {
        var result = await UI.api('/api/inventory/movements?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="9" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      if (result.data.length === 0) {
        body.innerHTML = '<tr><td colspan="9" class="empty">No stock movement for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (row) {
          var change = Number(row.quantity_change);
          return (
            '<tr><td class="nowrap">' + UI.formatDate(row.created_at, true) + '</td>' +
            '<td><div class="name">' + UI.esc(row.medicine_name) + '</div><div class="sub">' + UI.esc(row.medicine_code) + '</div></td>' +
            '<td>' + typeBadge(row.type) + '</td>' +
            '<td class="text-right nowrap"><strong>' + (change > 0 ? '+' + change : change) + '</strong></td>' +
            '<td class="text-right">' + row.quantity_before + '</td>' +
            '<td class="text-right"><strong>' + row.quantity_after + '</strong></td>' +
            '<td>' + UI.esc(row.reason || '—') + '</td>' +
            '<td class="nowrap">' + UI.esc(row.staff_name || '—') + '</td>' +
            '<td class="nowrap">' + UI.esc(row.reference_no || (row.reference_type ? row.reference_type + ' #' + row.reference_id : '—')) + '</td></tr>'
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
    }

    load();
  };
})();
