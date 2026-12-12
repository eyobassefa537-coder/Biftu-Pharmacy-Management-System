/* Purchases: received stock from a supplier, with the invoice number. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  window.BiftuViews.purchases = async function (container) {
    var state = { q: '', from: '', to: '', page: 1 };
    var medicines = [];
    var suppliers = [];

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="pu-q" type="search" placeholder="Search PO number, invoice or supplier">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<input class="input" id="pu-from" type="date" title="From date">' +
      '<input class="input" id="pu-to" type="date" title="To date">' +
      '<div class="btn-row">' +
      (UI.can('purchases.manage') ? '<button class="btn primary" type="button" id="pu-add">New purchase</button>' : '') +
      (UI.can('suppliers.manage') ? '<a class="btn secondary" href="#suppliers">Suppliers</a>' : '') +
      '</div></div>' +
      '<div class="card"><div class="card-head"><h3>Purchases</h3><div class="spacer"></div>' +
      '<span class="muted small" id="pu-summary"></span></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>PO number</th><th>Supplier</th><th>Invoice</th><th>Date</th>' +
      '<th class="text-right">Items</th><th class="text-right">Total</th><th>Status</th><th></th>' +
      '</tr></thead><tbody id="pu-body"><tr><td colspan="8" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="pu-pager"></div></div>';

    var body = container.querySelector('#pu-body');
    var pagerBox = container.querySelector('#pu-pager');
    var summary = container.querySelector('#pu-summary');

    var search = container.querySelector('#pu-q');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });
    container.querySelector('#pu-from').addEventListener('change', function (e) {
      state.from = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#pu-to').addEventListener('change', function (e) {
      state.to = e.target.value;
      state.page = 1;
      load();
    });

    if (container.querySelector('#pu-add')) {
      container.querySelector('#pu-add').addEventListener('click', openForm);
    }

    async function loadOptions() {
      var results = await Promise.all([
        UI.api('/api/medicines?limit=100&active=1&sort=name'),
        UI.api('/api/suppliers?limit=100&active=1'),
      ]);
      medicines = results[0].data;
      suppliers = results[1].data;
    }

    async function load() {
      var params = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.q) params.set('q', state.q);
      if (state.from) params.set('from', state.from);
      if (state.to) params.set('to', state.to);

      try {
        var result = await UI.api('/api/purchases?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="8" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      summary.textContent =
        result.summary.purchase_count + ' purchase(s) · ' + UI.money(result.summary.total_cost) + ' ETB';

      if (result.data.length === 0) {
        body.innerHTML = '<tr><td colspan="8" class="empty">No purchase for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (p) {
          return (
            '<tr><td class="nowrap"><strong>' + UI.esc(p.po_number) + '</strong></td>' +
            '<td>' + UI.esc(p.supplier_name) + '</td>' +
            '<td>' + UI.esc(p.supplier_invoice_no || '—') + '</td>' +
            '<td class="nowrap">' + UI.formatDate(p.order_date) + '</td>' +
            '<td class="text-right">' + p.item_count + '</td>' +
            '<td class="text-right"><strong>' + UI.money(p.total) + '</strong></td>' +
            '<td>' + UI.badge(p.status) + '</td>' +
            '<td><div class="tbl-actions"><button class="btn secondary small" type="button" data-view="' + p.id + '">View</button></div></td></tr>'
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
            var res = await UI.api('/api/purchases/' + btn.getAttribute('data-view'));
            showDetail(res.data);
          } catch (err) {
            UI.toast(err.message, 'error');
          }
        });
      });
    }

    function showDetail(p) {
      var rows = p.items
        .map(function (item) {
          return (
            '<tr><td><div class="name">' + UI.esc(item.medicine_name) + '</div>' +
            '<div class="sub">' + UI.esc(item.medicine_code) + '</div></td>' +
            '<td>' + UI.esc(item.batch_number) + '</td>' +
            '<td class="nowrap">' + UI.formatDate(item.expiry_date) + '</td>' +
            '<td class="text-right">' + item.quantity_received + '</td>' +
            '<td class="text-right">' + UI.money(item.purchase_price) + '</td>' +
            '<td class="text-right">' + UI.money(item.selling_price) + '</td></tr>'
          );
        })
        .join('');

      var modal = UI.openModal({
        title: 'Purchase ' + p.po_number,
        className: 'wide',
        body:
          '<div class="form-grid">' +
          '<div class="stat-line"><span class="muted">Supplier</span><strong>' + UI.esc(p.supplier_name) + '</strong></div>' +
          '<div class="stat-line"><span class="muted">Supplier invoice</span><strong>' + UI.esc(p.supplier_invoice_no || '—') + '</strong></div>' +
          '<div class="stat-line"><span class="muted">Received</span><strong>' + UI.formatDate(p.received_date) + '</strong></div>' +
          '<div class="stat-line"><span class="muted">Recorded by</span><strong>' + UI.esc(p.created_by_name || '—') + '</strong></div>' +
          '</div>' +
          '<div class="section-title"><h2>Items</h2></div>' +
          '<div class="table-wrap"><table class="data compact"><thead><tr>' +
          '<th>Medicine</th><th>Batch</th><th>Expiry</th><th class="text-right">Received</th>' +
          '<th class="text-right">Cost</th><th class="text-right">Price</th>' +
          '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
          '<div class="totals"><div class="row"><span>Subtotal</span><strong>' + UI.money(p.subtotal) + ' ETB</strong></div>' +
          '<div class="row"><span>Discount</span><strong>' + UI.money(p.discount) + ' ETB</strong></div>' +
          '<div class="row grand"><span>Total</span><strong>' + UI.money(p.total) + ' ETB</strong></div></div>',
        footer: '<button class="btn secondary" type="button" data-act="close">Close</button>',
      });
      modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);
    }

    function lineRowHtml() {
      var options = medicines
        .map(function (m) {
          return '<option value="' + m.id + '">' + UI.esc(m.name) + ' · ' + UI.esc(m.code) + '</option>';
        })
        .join('');
      return (
        '<div class="line-row">' +
        '<div class="field span-wide"><label>Medicine</label><select class="input" data-f="medicine_id">' + options + '</select></div>' +
        '<div class="field"><label>Batch</label><input class="input" data-f="batch_number" maxlength="60"></div>' +
        '<div class="field"><label>Quantity</label><input class="input" data-f="quantity" type="number" min="1" step="1" value="1"></div>' +
        '<div class="field"><label>Expiry</label><input class="input" data-f="expiry_date" type="date"></div>' +
        '<div class="field"><label>Cost</label><input class="input" data-f="purchase_price" type="number" min="0" step="0.01" value="0"></div>' +
        '<div class="field"><label>Price</label><input class="input" data-f="selling_price" type="number" min="0" step="0.01" value="0"></div>' +
        '<button class="btn ghost small" type="button" data-remove-line>Remove</button>' +
        '</div>'
      );
    }

    function openForm() {
      Promise.all([loadOptions()])
        .then(function () {
          if (suppliers.length === 0) {
            UI.toast('Add a supplier first.', 'error');
            return;
          }
          if (medicines.length === 0) {
            UI.toast('Add a medicine first.', 'error');
            return;
          }

          var supplierOptions = suppliers
            .map(function (s) {
              return '<option value="' + s.id + '">' + UI.esc(s.name) + '</option>';
            })
            .join('');

          var modal = UI.openModal({
            title: 'New purchase',
            className: 'wide',
            body:
              '<div class="form-error hidden" id="pu-error"></div>' +
              '<div class="form-grid">' +
              '<div class="field"><label for="p-supplier">Supplier *</label><select class="input" id="p-supplier">' + supplierOptions + '</select></div>' +
              '<div class="field"><label for="p-invoice">Supplier invoice no.</label><input class="input" id="p-invoice" maxlength="80"></div>' +
              '<div class="field"><label for="p-date">Purchase date</label><input class="input" id="p-date" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></div>' +
              '<div class="field"><label for="p-discount">Discount (ETB)</label><input class="input" id="p-discount" type="number" min="0" step="0.01" value="0"></div>' +
              '<div class="field span-2"><label for="p-notes">Notes</label><input class="input" id="p-notes" maxlength="500"></div>' +
              '</div>' +
              '<div class="section-title"><h2>Items</h2><div class="spacer"></div>' +
              '<button class="btn secondary small" type="button" id="p-add-line">Add item</button></div>' +
              '<div id="p-lines">' + lineRowHtml() + '</div>' +
              '<div class="stat-line"><span>Subtotal</span><strong id="p-sub">0.00 ETB</strong></div>',
            footer:
              '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
              '<button class="btn primary" type="button" data-act="save">Save purchase</button>',
          });

          var linesBox = modal.querySelector('#p-lines');
          var errorBox = modal.querySelector('#pu-error');
          /* One reference per purchase form. A retry of the same form keeps it. */
          var reference =
            window.crypto && window.crypto.randomUUID
              ? window.crypto.randomUUID()
              : 'po-' + Date.now() + '-' + Math.random().toString(16).slice(2);

          function recount() {
            var sum = 0;
            linesBox.querySelectorAll('.line-row').forEach(function (row) {
              var qty = Number(row.querySelector('[data-f="quantity"]').value) || 0;
              var cost = Number(row.querySelector('[data-f="purchase_price"]').value) || 0;
              sum += qty * cost;
            });
            modal.querySelector('#p-sub').textContent = UI.money(sum) + ' ETB';
          }

          linesBox.addEventListener('input', recount);
          linesBox.addEventListener('click', function (event) {
            if (event.target.closest('[data-remove-line]')) {
              var row = event.target.closest('.line-row');
              if (linesBox.querySelectorAll('.line-row').length > 1) row.remove();
              else UI.toast('A purchase needs at least one item.', 'error');
              recount();
            }
          });
          modal.querySelector('#p-add-line').addEventListener('click', function () {
            linesBox.insertAdjacentHTML('beforeend', lineRowHtml());
            recount();
          });
          modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);

          modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
            var items = [];
            linesBox.querySelectorAll('.line-row').forEach(function (row) {
              items.push({
                medicine_id: Number(row.querySelector('[data-f="medicine_id"]').value),
                batch_number: row.querySelector('[data-f="batch_number"]').value,
                quantity: Number(row.querySelector('[data-f="quantity"]').value),
                expiry_date: row.querySelector('[data-f="expiry_date"]').value,
                purchase_price: Number(row.querySelector('[data-f="purchase_price"]').value) || 0,
                selling_price: Number(row.querySelector('[data-f="selling_price"]').value) || 0,
              });
            });

            if (items.some(function (item) { return !item.expiry_date; })) {
              errorBox.textContent = 'Give the expiry date for every item.';
              errorBox.classList.remove('hidden');
              return;
            }

            var btn = modal.querySelector('[data-act="save"]');
            btn.disabled = true;
            try {
              await UI.api('/api/purchases', {
                method: 'POST',
                body: {
                  client_reference: reference,
                  supplier_id: Number(modal.querySelector('#p-supplier').value),
                  supplier_invoice_no: modal.querySelector('#p-invoice').value,
                  order_date: modal.querySelector('#p-date').value,
                  discount: Number(modal.querySelector('#p-discount').value) || 0,
                  notes: modal.querySelector('#p-notes').value,
                  items: items,
                },
              });
              UI.closeModal();
              UI.toast('Purchase saved. Stock is updated.');
              load();
            } catch (err) {
              btn.disabled = false;
              errorBox.textContent = (err.data.errors && err.data.errors[0] && err.data.errors[0].message) || err.message;
              errorBox.classList.remove('hidden');
            }
          });
        })
        .catch(function (err) {
          UI.toast(err.message, 'error');
        });
    }

    await load();
  };
})();
