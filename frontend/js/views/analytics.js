/* Medicine sales analytics: graphs, ranking, growth, VAT and profit. */
(function () {
  var UI = window.BiftuUI;
  var Charts = window.BiftuCharts;
  window.BiftuViews = window.BiftuViews || {};

  var PAYMENTS = ['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card'];

  function paymentLabel(code) {
    return (
      {
        cash: 'Cash',
        telebirr: 'TeleBirr',
        cbe_birr: 'CBE Birr',
        bank_transfer: 'Bank transfer',
        card: 'Card',
      }[code] || code
    );
  }

  window.BiftuViews.analytics = async function (container) {
    var state = {
      period: 'month',
      from: '',
      to: '',
      group: 'day',
      category_id: '',
      staff_id: '',
      payment_method: '',
      q: '',
      limit: 10,
      page: 1,
      tab: 'best',
      sort: 'revenue',
    };
    var data = null;
    var profitData = null;
    var slowData = null;
    var noSalesData = null;
    var allPage = 1;

    container.innerHTML =
      '<div class="toolbar report-toolbar">' +
      '<select class="input" id="an-period" title="Period">' +
      '<option value="today">Today</option><option value="week">This week</option>' +
      '<option value="month" selected>This month</option><option value="year">This year</option>' +
      '<option value="custom">Custom range</option></select>' +
      '<input class="input" id="an-from" type="date" title="From date" hidden>' +
      '<input class="input" id="an-to" type="date" title="To date" hidden>' +
      '<select class="input" id="an-category" title="Category"><option value="">All categories</option></select>' +
      '<select class="input" id="an-payment" title="Payment method"><option value="">All payments</option>' +
      PAYMENTS.map(function (p) { return '<option value="' + p + '">' + paymentLabel(p) + '</option>'; }).join('') +
      '</select>' +
      '<select class="input" id="an-staff" title="Staff member" hidden><option value="">All staff</option></select>' +
      '<div class="search"><input class="input" id="an-q" type="search" placeholder="Search medicine, generic or code">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="an-limit" title="How many medicines">' +
      '<option value="10">Top 10</option><option value="20">Top 20</option><option value="50">Top 50</option>' +
      '<option value="all">All medicines</option></select>' +
      '<div class="btn-row no-print">' +
      '<button class="btn secondary" type="button" id="an-csv">Export CSV</button>' +
      '<button class="btn secondary" type="button" id="an-print">Print</button>' +
      '</div></div>' +
      '<div id="an-summary"></div>' +
      '<div class="tabs no-print" id="an-tabs">' +
      '<button class="tab active" type="button" data-tab="best">Best sellers</button>' +
      '<button class="tab" type="button" data-tab="all">All medicines</button>' +
      '<button class="tab" type="button" data-tab="growth">Growth</button>' +
      '<button class="tab" type="button" data-tab="slow">Slow and no sales</button>' +
      '<button class="tab" type="button" data-tab="vat">VAT and profit</button>' +
      '</div>' +
      '<div id="an-body"></div>';

    var body = container.querySelector('#an-body');
    var summaryBox = container.querySelector('#an-summary');
    var fromInput = container.querySelector('#an-from');
    var toInput = container.querySelector('#an-to');
    var staffSelect = container.querySelector('#an-staff');
    staffSelect.hidden = !UI.can('reports.finance');

    function params(extra) {
      var p = new URLSearchParams();
      p.set('period', state.period);
      if (state.from) p.set('from', state.from);
      if (state.to) p.set('to', state.to);
      if (state.category_id) p.set('category_id', state.category_id);
      if (state.staff_id) p.set('staff_id', state.staff_id);
      if (state.payment_method) p.set('payment_method', state.payment_method);
      if (state.q) p.set('q', state.q);
      if (state.group) p.set('group', state.group);
      Object.keys(extra || {}).forEach(function (key) {
        p.set(key, extra[key]);
      });
      return p.toString();
    }

    function rangeText() {
      if (!data) return '';
      return data.range.from + ' to ' + data.range.to + ' · compared with ' + data.range.previous_from + ' to ' + data.range.previous_to;
    }

    function card(label, value, sub) {
      return (
        '<div class="kpi"><div class="kpi-label">' + UI.esc(label) + '</div>' +
        '<div class="kpi-value">' + value + '</div>' +
        (sub ? '<div class="kpi-sub">' + sub + '</div>' : '') +
        '</div>'
      );
    }

    function renderSummary() {
      var t = data.totals;
      var growth = t.revenue_growth_percent;
      summaryBox.innerHTML =
        '<div class="kpi-grid">' +
        card('Net revenue', UI.money(t.revenue) + ' ETB', 'Refunds: ' + UI.money(t.refunds) + ' ETB') +
        card('Profit', UI.money(t.profit) + ' ETB', 'Margin ' + t.profit_margin + '% · VAT is not profit') +
        card('VAT in sales', UI.money(t.vat) + ' ETB', 'Taken out of the price') +
        card('Cost of goods', UI.money(t.cost) + ' ETB') +
        card('Transactions', t.transactions, t.items_sold + ' item(s) sold') +
        card(
          'Growth',
          (growth > 0 ? '+' : '') + growth + '%',
          'Previous period: ' + UI.money(t.previous_revenue) + ' ETB'
        ) +
        '</div>' +
        '<p class="muted small" style="margin:6px 2px 12px">Period ' + UI.esc(rangeText()) +
        '. VAT is inside the selling price and is never counted as profit.</p>';
    }

    function openDetail(item) {
      UI.api('/api/reports/analytics/medicines/' + item.id + '?' + params()).then(function (res) {
        var detail = res.item;
        var batchRows = res.batches.length
          ? res.batches
              .map(function (batch) {
                return (
                  '<tr><td>' + UI.esc(batch.batch_number) + '</td>' +
                  '<td class="nowrap">' + UI.formatDate(batch.expiry_date) + '</td>' +
                  '<td class="text-right">' + batch.quantity_available + '</td>' +
                  '<td>' + UI.esc(batch.status) + '</td></tr>'
                );
              })
              .join('')
          : '<tr><td colspan="4" class="empty">No batch in stock.</td></tr>';

        var recentRows = res.recent.length
          ? res.recent
              .map(function (row) {
                return (
                  '<tr><td class="nowrap">' + UI.esc(row.receipt_no) + '</td>' +
                  '<td class="nowrap">' + UI.formatDate(row.created_at, true) + '</td>' +
                  '<td class="text-right">' + row.quantity + '</td>' +
                  '<td class="text-right">' + UI.money(row.subtotal) + '</td>' +
                  '<td>' + UI.esc(row.status) + '</td></tr>'
                );
              })
              .join('')
          : '<tr><td colspan="5" class="empty">No sale in this period.</td></tr>';

        var modal = UI.openModal({
          title: detail.name,
          className: 'wide',
          body:
            '<div class="detail-head">' +
            UI.medicineImage(detail, 'lg') +
            '<div>' +
            '<div class="stat-line"><span>Generic name</span><strong>' + UI.esc(detail.generic_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span>Brand</span><strong>' + UI.esc(detail.brand_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span>Category</span><strong>' + UI.esc(detail.category) + '</strong></div>' +
            '<div class="stat-line"><span>Strength / form</span><strong>' + UI.esc(detail.strength || '—') + ' · ' + UI.esc(detail.dosage_form || '—') + '</strong></div>' +
            '<div class="stat-line"><span>Code</span><strong>' + UI.esc(detail.code || '—') + '</strong></div>' +
            '</div></div>' +
            '<div class="kpi-grid" style="margin-top:14px">' +
            card('Quantity sold', detail.quantity) +
            card('Revenue', UI.money(detail.revenue) + ' ETB') +
            card('Sales', detail.transactions) +
            card('Profit', UI.money(detail.profit) + ' ETB') +
            card('VAT', UI.money(detail.vat) + ' ETB') +
            card('Growth', (detail.growth_percent > 0 ? '+' : '') + detail.growth_percent + '%', 'Previous: ' + UI.money(detail.previous_revenue) + ' ETB') +
            card('Stock now', detail.current_stock + ' ' + (detail.out_of_stock ? '(out of stock)' : detail.low_stock ? '(low)' : '')) +
            card('Next expiry', detail.next_expiry ? UI.formatDate(detail.next_expiry) : '—') +
            '</div>' +
            '<div class="section-title"><h2>Batches</h2></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr><th>Batch</th><th>Expiry</th>' +
            '<th class="text-right">Quantity</th><th>Status</th></tr></thead><tbody>' + batchRows + '</tbody></table></div>' +
            '<div class="section-title"><h2>Recent sales</h2></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr><th>Receipt</th><th>Date</th>' +
            '<th class="text-right">Quantity</th><th class="text-right">Value</th><th>Status</th></tr></thead>' +
            '<tbody>' + recentRows + '</tbody></table></div>',
          footer: '<button class="btn secondary" type="button" data-act="close">Close</button>',
        });
        modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);
      });
    }

    function itemsTable(items) {
      if (!items.length) return '<div class="empty">No medicine has a sale in this period.</div>';
      return (
        '<div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>#</th><th>Medicine</th><th>Generic</th><th>Category</th>' +
        '<th class="text-right">Qty</th><th class="text-right">Sales</th>' +
        '<th class="text-right">Revenue</th><th class="text-right">Share</th>' +
        '<th class="text-right">Growth</th><th class="text-right">Stock</th></tr></thead><tbody>' +
        items
          .map(function (item) {
            return (
              '<tr class="clickable" data-item="' + item.id + '">' +
              '<td>' + (item.rank || '') + '</td>' +
              '<td class="name"><div class="med-cell">' + UI.medicineImage(item, 'sm') +
              '<div><strong>' + UI.esc(item.name) + '</strong><div class="sub">' + UI.esc(item.code || '') + '</div></div></div></td>' +
              '<td>' + UI.esc(item.generic_name || '—') + '</td>' +
              '<td>' + UI.esc(item.category) + '</td>' +
              '<td class="text-right">' + item.quantity + '</td>' +
              '<td class="text-right">' + item.transactions + '</td>' +
              '<td class="text-right"><strong>' + UI.money(item.revenue) + '</strong></td>' +
              '<td class="text-right">' + item.percent_of_revenue + '%</td>' +
              '<td class="text-right">' + (item.growth_percent > 0 ? '+' : '') + item.growth_percent + '%</td>' +
              '<td class="text-right">' + item.current_stock + (item.low_stock ? ' ⚠' : '') + '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table></div>'
      );
    }

    function growthTable(title, rows, tone) {
      if (!rows || rows.length === 0) {
        return '<div class="card"><div class="card-head"><h3>' + title + '</h3></div><div class="card-body empty">No medicine in this group.</div></div>';
      }
      return (
        '<div class="card"><div class="card-head"><h3>' + title + '</h3></div>' +
        '<div class="table-wrap"><table class="data compact"><thead><tr>' +
        '<th>Medicine</th><th class="text-right">Revenue now</th><th class="text-right">Revenue before</th><th class="text-right">Change</th>' +
        '</tr></thead><tbody>' +
        rows
          .map(function (row) {
            return (
              '<tr class="clickable" data-item="' + row.id + '">' +
              '<td class="name">' + UI.esc(row.name) + '</td>' +
              '<td class="text-right">' + UI.money(row.revenue) + '</td>' +
              '<td class="text-right">' + UI.money(row.previous_revenue) + '</td>' +
              '<td class="text-right ' + tone + '">' + (row.growth_percent > 0 ? '+' : '') + row.growth_percent + '%</td></tr>'
            );
          })
          .join('') +
        '</tbody></table></div></div>'
      );
    }

    function bindRows() {
      body.querySelectorAll('[data-item]').forEach(function (row) {
        row.addEventListener('click', function () {
          openDetail({ id: Number(row.getAttribute('data-item')) });
        });
      });
    }

    function renderBest() {
      body.innerHTML =
        '<div class="card"><div class="card-head"><h3>Best-selling medicines by revenue</h3>' +
        '<div class="spacer"></div><span class="muted small">' + (state.limit === 'all' ? 'All medicines' : 'Top ' + state.limit) + '</span></div>' +
        '<div class="card-body"><div id="an-chart"></div>' +
        '<p class="muted small">Click a bar for the medicine detail. The list follows the medicine search and filters.</p>' +
        '</div></div>' +
        '<div class="card"><div class="card-head"><h3>Sales trend</h3><div class="spacer"></div>' +
        '<select class="input" id="an-group" style="max-width:140px">' +
        '<option value="day">Daily</option><option value="week">Weekly</option>' +
        '<option value="month">Monthly</option><option value="year">Yearly</option></select></div>' +
        '<div class="card-body"><div id="an-trend"></div></div></div>';
      body.querySelector('#an-group').value = state.group;
      body.querySelector('#an-group').addEventListener('change', function (e) {
        state.group = e.target.value;
        load();
      });
      Charts.renderBars(body.querySelector('#an-chart'), {
        items: data.items,
        valueKey: 'revenue',
        onSelect: openDetail,
      });
      Charts.renderLine(body.querySelector('#an-trend'), { points: data.trend });
    }

    function renderAll() {
      var items = data.items;
      if (state.limit === 'all' && data.total > items.length) {
        /* The server pages "all" with the same limit; ask for every row. */
        UI.api('/api/reports/analytics?' + params({ limit: 'all' })).then(function (res) {
          data = res;
          renderAll();
        });
        return;
      }
      var pageSize = 25;
      var pages = Math.max(1, Math.ceil(items.length / pageSize));
      allPage = Math.min(allPage, pages);
      var slice = items.slice((allPage - 1) * pageSize, allPage * pageSize);
      body.innerHTML =
        '<div class="card"><div class="card-head"><h3>All medicines with sales</h3><div class="spacer"></div>' +
        '<span class="muted small">' + data.total + ' medicine(s) · sort ' +
        '<select class="input" id="an-sort" style="max-width:150px;display:inline-block">' +
        '<option value="revenue">Revenue</option><option value="quantity">Quantity</option>' +
        '<option value="transactions">Sales</option><option value="growth">Growth</option>' +
        '<option value="name">Name</option></select></span></div>' +
        '<div class="card-body">' + itemsTable(slice) + '</div>' +
        '<div id="an-all-pager"></div></div>';
      body.querySelector('#an-sort').value = state.sort;
      body.querySelector('#an-sort').addEventListener('change', function (e) {
        state.sort = e.target.value;
        load();
      });
      if (pages > 1) {
        body.querySelector('#an-all-pager').appendChild(
          UI.pager({ page: allPage, pages: pages, total: items.length }, function (page) {
            allPage = page;
            renderAll();
          })
        );
      }
      bindRows();
    }

    function renderSlow() {
      body.innerHTML = '<div class="card"><div class="empty">Loading…</div></div>';
      Promise.all([
        UI.api('/api/reports/slow-moving?' + params()),
        UI.api('/api/reports/no-sales?' + params()),
      ])
        .then(function (res) {
          slowData = res[0];
          noSalesData = res[1];
          function simple(rows, note) {
            if (!rows.length) return '<div class="empty">No medicine in this group.</div>';
            return (
              '<div class="table-wrap"><table class="data compact"><thead><tr>' +
              '<th>Medicine</th><th>Category</th><th class="text-right">Qty sold</th>' +
              '<th class="text-right">Stock now</th><th>Next expiry</th></tr></thead><tbody>' +
              rows
                .map(function (row) {
                  return (
                    '<tr class="clickable" data-item="' + row.id + '">' +
                    '<td class="name">' + UI.esc(row.name) + '<div class="sub">' + UI.esc(row.code || '') + '</div></td>' +
                    '<td>' + UI.esc(row.category) + '</td>' +
                    '<td class="text-right">' + row.quantity + '</td>' +
                    '<td class="text-right">' + row.current_stock + (row.low_stock ? ' ⚠' : '') + '</td>' +
                    '<td class="nowrap">' + (row.next_expiry ? UI.formatDate(row.next_expiry) : '—') + '</td></tr>'
                  );
                })
                .join('') +
              '</tbody></table></div><p class="muted small">' + note + '</p>'
            );
          }
          body.innerHTML =
            '<div class="card"><div class="card-head"><h3>Slow-moving medicines</h3><div class="spacer"></div>' +
            '<span class="muted small">' + slowData.total + ' · 5 or fewer sold in the period</span></div>' +
            '<div class="card-body">' + simple(slowData.rows, 'These medicines sell, but slowly. Think about a smaller order or a price review.') + '</div></div>' +
            '<div class="card"><div class="card-head"><h3>No sales in this period</h3><div class="spacer"></div>' +
            '<span class="muted small">' + noSalesData.total + '</span></div>' +
            '<div class="card-body">' + simple(noSalesData.rows, 'These medicines had no sale in the selected period, but stock may still be on the shelf.') + '</div></div>';
          bindRows();
        })
        .catch(function (err) {
          body.innerHTML = '<div class="card"><div class="empty">' + UI.esc(err.message) + '</div></div>';
        });
    }

    function renderVat() {
      if (!UI.can('reports.finance')) {
        body.innerHTML = '<div class="card"><div class="empty">Your role cannot read profit and VAT details.</div></div>';
        return;
      }
      body.innerHTML = '<div class="card"><div class="empty">Loading…</div></div>';
      UI.api('/api/reports/profit?' + params())
        .then(function (res) {
          profitData = res;
          var rows = res.rows.length
            ? res.rows
                .map(function (row) {
                  return (
                    '<tr><td class="nowrap">' + UI.esc(row.label) + '</td>' +
                    '<td class="text-right">' + UI.money(row.revenue) + '</td>' +
                    '<td class="text-right">' + UI.money(row.vat) + '</td>' +
                    '<td class="text-right">' + UI.money(row.cost) + '</td>' +
                    '<td class="text-right"><strong>' + UI.money(row.profit) + '</strong></td></tr>'
                  );
                })
                .join('')
            : '<tr><td colspan="5" class="empty">No sale in this period.</td></tr>';
          var vatRows = res.vat_rates.length
            ? res.vat_rates
                .map(function (row) {
                  return (
                    '<tr><td>' + (row.vat_rate > 0 ? row.vat_rate + '%' : 'No VAT') + '</td>' +
                    '<td class="text-right">' + row.transactions + '</td>' +
                    '<td class="text-right">' + UI.money(row.revenue) + '</td>' +
                    '<td class="text-right">' + UI.money(row.vat) + '</td></tr>'
                  );
                })
                .join('')
            : '<tr><td colspan="4" class="empty">No sale in this period.</td></tr>';

          body.innerHTML =
            '<div class="card"><div class="card-head"><h3>Revenue, VAT and profit</h3></div>' +
            '<div class="table-wrap"><table class="data"><thead><tr><th>Period</th>' +
            '<th class="text-right">Revenue</th><th class="text-right">VAT</th>' +
            '<th class="text-right">Cost</th><th class="text-right">Profit</th></tr></thead><tbody>' +
            rows +
            '<tr class="total-row"><td><strong>Total</strong></td>' +
            '<td class="text-right"><strong>' + UI.money(res.totals.revenue) + '</strong></td>' +
            '<td class="text-right"><strong>' + UI.money(res.totals.vat) + '</strong></td>' +
            '<td class="text-right"><strong>' + UI.money(res.totals.cost) + '</strong></td>' +
            '<td class="text-right"><strong>' + UI.money(res.totals.profit) + '</strong></td></tr>' +
            '</tbody></table></div></div>' +
            '<div class="card"><div class="card-head"><h3>VAT by rate</h3><div class="spacer"></div>' +
            '<span class="muted small">VAT collected is money for the tax office, not profit.</span></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr><th>Rate</th>' +
            '<th class="text-right">Sales</th><th class="text-right">Revenue</th><th class="text-right">VAT</th>' +
            '</tr></thead><tbody>' + vatRows + '</tbody></table></div></div>';
        })
        .catch(function (err) {
          body.innerHTML = '<div class="card"><div class="empty">' + UI.esc(err.message) + '</div></div>';
        });
    }

    function renderBody() {
      if (state.tab === 'best') renderBest();
      else if (state.tab === 'all') renderAll();
      else if (state.tab === 'growth') {
        body.innerHTML =
          growthTable('Growing medicines', data.growing, 'pos') +
          growthTable('Declining medicines', data.declining, 'neg') +
          growthTable('New sellers (no sale before)', data.new_sellers, 'pos');
        bindRows();
      } else if (state.tab === 'slow') renderSlow();
      else renderVat();
    }

    function exportCsv() {
      if (!data || !data.items.length) {
        UI.toast('There is no row to export.', 'error');
        return;
      }
      var head = ['Rank', 'Medicine', 'Generic', 'Brand', 'Category', 'Quantity', 'Sales', 'Revenue', 'VAT', 'Profit', 'Share %', 'Growth %', 'Stock'];
      var lines = [head.join(',')];
      data.items.forEach(function (item) {
        lines.push(
          [
            item.rank,
            item.name,
            item.generic_name || '',
            item.brand_name || '',
            item.category,
            item.quantity,
            item.transactions,
            item.revenue,
            item.vat,
            item.profit,
            item.percent_of_revenue,
            item.growth_percent,
            item.current_stock,
          ]
            .map(function (value) {
              var text = String(value === null || value === undefined ? '' : value);
              return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
            })
            .join(',')
        );
      });
      var blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'medicine-sales-' + data.range.from + '-to-' + data.range.to + '.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(link.href);
    }

    async function load() {
      Charts.hideTip();
      body.innerHTML = '<div class="card"><div class="empty">Loading…</div></div>';
      try {
        var res = await UI.api('/api/reports/analytics?' + params({ limit: state.limit }));
        data = res;
        var catBox = container.querySelector('#an-category');
        if (catBox.options.length === 1) {
          res.filters.categories.forEach(function (cat) {
            var option = document.createElement('option');
            option.value = cat.id;
            option.textContent = cat.name;
            catBox.appendChild(option);
          });
          res.filters.staff.forEach(function (person) {
            var option = document.createElement('option');
            option.value = person.id;
            option.textContent = person.full_name;
            staffSelect.appendChild(option);
          });
        }
        renderSummary();
        renderBody();
      } catch (err) {
        summaryBox.innerHTML = '';
        body.innerHTML = '<div class="card"><div class="empty">' + UI.esc(err.message) + '</div></div>';
      }
    }

    container.querySelector('#an-period').addEventListener('change', function (e) {
      state.period = e.target.value;
      var custom = state.period === 'custom';
      fromInput.hidden = !custom;
      toInput.hidden = !custom;
      if (!custom) {
        state.from = '';
        state.to = '';
      }
      state.page = 1;
      allPage = 1;
      load();
    });
    fromInput.addEventListener('change', function (e) {
      state.from = e.target.value;
      load();
    });
    toInput.addEventListener('change', function (e) {
      state.to = e.target.value;
      load();
    });
    container.querySelector('#an-category').addEventListener('change', function (e) {
      state.category_id = e.target.value;
      load();
    });
    container.querySelector('#an-payment').addEventListener('change', function (e) {
      state.payment_method = e.target.value;
      load();
    });
    staffSelect.addEventListener('change', function (e) {
      state.staff_id = e.target.value;
      load();
    });
    container.querySelector('#an-limit').addEventListener('change', function (e) {
      state.limit = e.target.value === 'all' ? 'all' : Number(e.target.value);
      allPage = 1;
      load();
    });
    var search = container.querySelector('#an-q');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        load();
      }, 300);
    });
    container.querySelectorAll('[data-tab]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        state.tab = tab.getAttribute('data-tab');
        container.querySelectorAll('[data-tab]').forEach(function (other) {
          other.classList.toggle('active', other === tab);
        });
        renderBody();
      });
    });
    container.querySelector('#an-csv').addEventListener('click', exportCsv);
    container.querySelector('#an-print').addEventListener('click', function () {
      window.print();
    });

    await load();
  };
})();
