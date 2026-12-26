/* Customers registered in the pharmacy portal. Staff with customers.view. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  window.BiftuViews.customers = async function (container) {
    var state = { q: '', active: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="cu-q" type="search" placeholder="Search name, phone or email">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="cu-active"><option value="">All accounts</option>' +
      '<option value="1">Active</option><option value="0">Disabled</option></select>' +
      '<span class="muted small" id="cu-summary"></span></div>' +
      '<div class="card"><div class="card-head"><h3>Registered customers</h3><div class="spacer"></div>' +
      '<span class="muted small">Personal data is visible to authorised staff only and each view is logged.</span></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Name</th><th>Phone</th><th>Email</th><th class="text-right">Purchases</th>' +
      '<th class="text-right">Spent</th><th>Last purchase</th><th>Status</th><th></th>' +
      '</tr></thead><tbody id="cu-body"><tr><td colspan="8" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="cu-pager"></div></div>';

    var body = container.querySelector('#cu-body');
    var pagerBox = container.querySelector('#cu-pager');
    var summary = container.querySelector('#cu-summary');
    var search = container.querySelector('#cu-q');
    var timer = null;

    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });
    container.querySelector('#cu-active').addEventListener('change', function (e) {
      state.active = e.target.value;
      state.page = 1;
      load();
    });

    function showCustomer(customer) {
      var saleRows = customer.sales.length
        ? customer.sales
            .map(function (sale) {
              return (
                '<tr><td class="nowrap">' + UI.esc(sale.receipt_no) + '</td>' +
                '<td class="nowrap">' + UI.formatDate(sale.created_at, true) + '</td>' +
                '<td class="text-right">' + sale.line_count + '</td>' +
                '<td class="text-right">' + UI.money(sale.total) + '</td>' +
                '<td class="text-right">' + UI.money(sale.refund_total) + '</td>' +
                '<td>' + UI.badge(sale.status) + '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="6" class="empty">This customer has no sale recorded.</td></tr>';

      var modal = UI.openModal({
        title: customer.full_name,
        className: 'wide',
        body:
          '<div class="form-grid">' +
          '<div class="stat-line"><span>Phone</span><strong>' + UI.esc(customer.phone) + '</strong></div>' +
          '<div class="stat-line"><span>Email</span><strong>' + UI.esc(customer.email || '—') + '</strong></div>' +
          '<div class="stat-line"><span>Address</span><strong>' + UI.esc(customer.address || '—') + '</strong></div>' +
          '<div class="stat-line"><span>Registered</span><strong>' + UI.formatDate(customer.created_at, true) + '</strong></div>' +
          '<div class="stat-line"><span>Last sign-in</span><strong>' + (customer.last_login_at ? UI.formatDate(customer.last_login_at, true) : '—') + '</strong></div>' +
          '<div class="stat-line"><span>Account</span><strong>' + (customer.is_active ? 'Active' : 'Disabled') + '</strong></div>' +
          '<div class="stat-line"><span>Purchases</span><strong>' + customer.summary.sale_count + '</strong></div>' +
          '<div class="stat-line"><span>Total spent</span><strong>' + UI.money(customer.summary.total_spent) + ' ETB</strong></div>' +
          '</div>' +
          '<div class="section-title"><h2>Purchase history</h2></div>' +
          '<div class="table-wrap"><table class="data compact"><thead><tr>' +
          '<th>Receipt</th><th>Date</th><th class="text-right">Lines</th>' +
          '<th class="text-right">Total</th><th class="text-right">Refund</th><th>Status</th>' +
          '</tr></thead><tbody>' + saleRows + '</tbody></table></div>' +
          '<p class="muted small">Only this customer\'s own sales are shown. The password is never readable.</p>',
        footer: '<button class="btn secondary" type="button" data-act="close">Close</button>',
      });
      modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);
    }

    async function load() {
      var params = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.q) params.set('q', state.q);
      if (state.active) params.set('active', state.active);

      try {
        var result = await UI.api('/api/customers?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="8" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      summary.textContent = result.summary.total + ' registered · ' + result.summary.active + ' active';

      if (result.data.length === 0) {
        body.innerHTML = '<tr><td colspan="8" class="empty">No customer for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (customer) {
          return (
            '<tr><td class="name">' + UI.esc(customer.full_name) + '</td>' +
            '<td class="nowrap">' + UI.esc(customer.phone) + '</td>' +
            '<td>' + UI.esc(customer.email || '—') + '</td>' +
            '<td class="text-right">' + customer.sale_count + '</td>' +
            '<td class="text-right">' + UI.money(customer.total_spent) + '</td>' +
            '<td class="nowrap">' + (customer.last_purchase ? UI.formatDate(customer.last_purchase) : '—') + '</td>' +
            '<td>' + UI.badge(customer.is_active ? 'active' : 'inactive') + '</td>' +
            '<td><button class="btn secondary small" type="button" data-view="' + customer.id + '">View</button></td></tr>'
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
            var res = await UI.api('/api/customers/' + btn.getAttribute('data-view'));
            showCustomer(res.data);
          } catch (err) {
            UI.toast(err.message, 'error');
          }
        });
      });
    }

    await load();
  };
})();
