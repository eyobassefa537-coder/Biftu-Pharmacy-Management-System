/* Inventory: stock levels, low stock, out of stock, expiry warnings. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var cache = { medicines: [] };

  function newReference() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'ref-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  async function medicineOptions() {
    if (cache.medicines.length === 0) {
      var res = await UI.api('/api/medicines?limit=100&active=1&sort=name');
      cache.medicines = res.data;
    }
    return cache.medicines
      .map(function (m) {
        return '<option value="' + m.id + '">' + UI.esc(m.name) + ' · ' + UI.esc(m.code) +
          ' · ' + m.stock_quantity + ' left</option>';
      })
      .join('');
  }

  function openStockIn(medicineId) {
    medicineOptions()
      .then(function (options) {
        var modal = UI.openModal({
          title: 'Receive stock',
          body:
            '<div class="form-error hidden" id="si-error"></div>' +
            '<div class="field"><label for="si-med">Medicine *</label>' +
            '<select class="input" id="si-med">' + options + '</select></div>' +
            '<div class="form-grid">' +
            '<div class="field"><label for="si-qty">Quantity *</label><input class="input" id="si-qty" type="number" min="1" step="1" value="1"></div>' +
            '<div class="field"><label for="si-exp">Expiry date *</label><input class="input" id="si-exp" type="date"></div>' +
            '<div class="field"><label for="si-batch">Batch number</label><input class="input" id="si-batch" maxlength="60" placeholder="From the box"></div>' +
            '<div class="field"><label for="si-mfg">Manufacture date</label><input class="input" id="si-mfg" type="date"></div>' +
            '<div class="field"><label for="si-cost">Purchase price (ETB)</label><input class="input" id="si-cost" type="number" min="0" step="0.01"></div>' +
            '<div class="field"><label for="si-price">Selling price (ETB)</label><input class="input" id="si-price" type="number" min="0" step="0.01"></div>' +
            '<div class="field span-2"><label for="si-reason">Note</label><input class="input" id="si-reason" maxlength="255" placeholder="e.g. Transfer from the branch"></div>' +
            '</div>',
          footer:
            '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
            '<button class="btn primary" type="button" data-act="save">Add stock</button>',
        });

        if (medicineId) modal.querySelector('#si-med').value = String(medicineId);

        var reference = newReference();
        var errorBox = modal.querySelector('#si-error');
        modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
        modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
          var btn = modal.querySelector('[data-act="save"]');
          btn.disabled = true;
          try {
            await UI.api('/api/inventory/stock-in', {
              method: 'POST',
              body: {
                medicine_id: modal.querySelector('#si-med').value,
                quantity: modal.querySelector('#si-qty').value,
                expiry_date: modal.querySelector('#si-exp').value,
                batch_number: modal.querySelector('#si-batch').value,
                manufacture_date: modal.querySelector('#si-mfg').value || null,
                purchase_price: modal.querySelector('#si-cost').value || 0,
                selling_price: modal.querySelector('#si-price').value || 0,
                reason: modal.querySelector('#si-reason').value,
                client_reference: reference,
              },
            });
            cache.medicines = [];
            UI.closeModal();
            UI.toast('Stock added.');
            window.dispatchEvent(new HashChangeEvent('hashchange'));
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

  function openAdjust(medicine) {
    var modal = UI.openModal({
      title: 'Adjust stock',
      className: 'narrow',
      body:
        '<div class="form-error hidden" id="aj-error"></div>' +
        '<p class="muted small" style="margin-bottom:12px">' +
        (medicine ? UI.esc(medicine.name) + ' · ' + medicine.stock_quantity + ' in stock' : 'Manual correction') +
        '</p>' +
        '<div class="form-grid">' +
        '<div class="field"><label for="aj-dir">Direction</label><select class="input" id="aj-dir">' +
        '<option value="add">Add stock</option><option value="remove">Remove stock</option></select></div>' +
        '<div class="field"><label for="aj-qty">Quantity *</label><input class="input" id="aj-qty" type="number" min="1" step="1" value="1"></div>' +
        '<div class="field span-2" id="aj-exp-wrap"><label for="aj-exp">Expiry date * (for added stock)</label>' +
        '<input class="input" id="aj-exp" type="date"></div>' +
        '<div class="field span-2"><label for="aj-reason">Reason *</label>' +
        '<input class="input" id="aj-reason" maxlength="255" placeholder="e.g. Broken tablets, stock count"></div>' +
        '</div>',
      footer:
        '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
        '<button class="btn primary" type="button" data-act="save">Save adjustment</button>',
    });

    if (!medicine) {
      UI.closeModal();
      return;
    }

    var reference = newReference();
    var errorBox = modal.querySelector('#aj-error');
    modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
    modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
      var direction = modal.querySelector('#aj-dir').value;
      var quantity = Number(modal.querySelector('#aj-qty').value);
      var btn = modal.querySelector('[data-act="save"]');
      btn.disabled = true;
      try {
        await UI.api('/api/inventory/adjust', {
          method: 'POST',
          body: {
            medicine_id: medicine.id,
            quantity_change: direction === 'add' ? quantity : -quantity,
            expiry_date: modal.querySelector('#aj-exp').value || null,
            reason: modal.querySelector('#aj-reason').value,
            client_reference: reference,
          },
        });
        cache.medicines = [];
        UI.closeModal();
        UI.toast('Stock adjusted.');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (err) {
        btn.disabled = false;
        errorBox.textContent = (err.data.errors && err.data.errors[0] && err.data.errors[0].message) || err.message;
        errorBox.classList.remove('hidden');
      }
    });
  }

  window.BiftuStock = { openStockIn: openStockIn, openAdjust: openAdjust };

  function alertTable(rows, kind) {
    if (rows.length === 0) return '<div class="empty">Nothing here now.</div>';
    var head =
      '<thead><tr><th>Medicine</th><th>Code</th>' +
      (kind === 'batch' ? '<th>Batch</th><th>Expiry</th><th>Days left</th><th>Quantity</th>' : '<th>Remaining</th><th>Minimum</th>') +
      '</tr></thead>';
    var body = rows
      .map(function (row) {
        if (kind === 'batch') {
          return (
            '<tr><td class="name">' + UI.esc(row.name) + '</td><td>' + UI.esc(row.code) + '</td>' +
            '<td>' + UI.esc(row.batch_number) + '</td><td class="nowrap">' + UI.formatDate(row.expiry_date) + '</td>' +
            '<td>' + row.days_to_expiry + '</td><td>' + row.quantity_available + '</td></tr>'
          );
        }
        return (
          '<tr><td class="name">' + UI.esc(row.name) + '</td><td>' + UI.esc(row.code) + '</td>' +
          '<td><strong>' + row.quantity + '</strong></td><td>' + row.min_stock_level + '</td></tr>'
        );
      })
      .join('');
    return '<div class="table-wrap"><table class="data compact">' + head + '<tbody>' + body + '</tbody></table></div>';
  }

  window.BiftuViews.inventory = async function (container) {
    var alerts = await UI.api('/api/inventory/alerts');
    var counts = alerts.counts;
    var state = { page: 1 };

    container.innerHTML =
      '<div class="grid kpi-grid">' +
      '<div class="card kpi"><div class="kpi-label">Low stock</div><div class="kpi-value">' + counts.low_stock +
      '</div><div class="kpi-note">At or below the minimum</div></div>' +
      '<div class="card kpi"><div class="kpi-label">Out of stock</div><div class="kpi-value">' + counts.out_of_stock +
      '</div><div class="kpi-note">Cannot be sold</div></div>' +
      '<div class="card kpi"><div class="kpi-label">Expiring soon</div><div class="kpi-value">' + counts.expiring +
      '</div><div class="kpi-note">In the next ' + alerts.expiry_alert_days + ' days</div></div>' +
      '<div class="card kpi"><div class="kpi-label">Expired</div><div class="kpi-value">' + counts.expired +
      '</div><div class="kpi-note">Blocked from sale</div></div>' +
      '</div>' +

      '<div class="section-title"><h2>Low stock</h2><div class="spacer"></div>' +
      '<span class="muted small">Remaining quantity is at or below the minimum</span></div>' +
      '<div class="card">' + alertTable(alerts.low_stock, 'stock') + '</div>' +

      '<div class="section-title"><h2>Out of stock</h2></div>' +
      '<div class="card">' + alertTable(alerts.out_of_stock, 'stock') + '</div>' +

      '<div class="section-title"><h2>Expiring soon</h2></div>' +
      '<div class="card">' + alertTable(alerts.expiring, 'batch') + '</div>' +

      '<div class="section-title"><h2>Expired batches</h2></div>' +
      '<div class="card">' + alertTable(alerts.expired, 'batch') + '</div>' +

      '<div class="section-title"><h2>All stock</h2><div class="spacer"></div>' +
      (UI.can('inventory.adjust') ? '<button class="btn primary small" type="button" id="inv-in">Receive stock</button>' : '') +
      '</div>' +
      '<div class="card"><div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Medicine</th><th>Code</th><th>Unit</th><th>Stock</th><th>Minimum</th><th>Next expiry</th><th>Status</th><th></th>' +
      '</tr></thead><tbody id="inv-body">' +
      '<tr><td colspan="8" class="empty">Loading…</td></tr>' +
      '</tbody></table></div>' +
      '<div id="inv-pager"></div>' +
      '</div>';

    var bodyEl = container.querySelector('#inv-body');
    var pagerEl = container.querySelector('#inv-pager');
    var byId = {};

    async function loadStock() {
      var params = new URLSearchParams({ limit: 20, active: '1', page: state.page, sort: 'name' });
      var list;
      try {
        list = await UI.api('/api/medicines?' + params.toString());
      } catch (err) {
        bodyEl.innerHTML = '<tr><td colspan="8" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      /* The server moves a stale page to the last page. */
      state.page = list.page;
      byId = {};
      list.data.forEach(function (m) {
        byId[m.id] = m;
      });

      bodyEl.innerHTML = list.data.length
        ? list.data
            .map(function (m) {
              var actions = '';
              if (UI.can('inventory.adjust')) {
                actions =
                  '<button class="btn secondary small" type="button" data-in="' + m.id + '">Stock in</button>' +
                  '<button class="btn ghost small" type="button" data-adjust="' + m.id + '">Adjust</button>';
              }
              return (
                '<tr><td class="name">' + UI.esc(m.name) + '</td><td class="nowrap">' + UI.esc(m.code) + '</td>' +
                '<td>' + UI.esc(m.unit) + '</td><td><strong>' + m.stock_quantity + '</strong></td>' +
                '<td>' + m.min_stock_level + '</td><td class="nowrap">' + UI.formatDate(m.next_expiry) + '</td>' +
                '<td>' + UI.badge(m.stock_status) + '</td>' +
                '<td><div class="tbl-actions">' + actions + '</div></td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="8" class="empty">No medicine yet. Add one on the Medicines page.</td></tr>';

      pagerEl.innerHTML = '';
      pagerEl.appendChild(
        UI.pager(list, function (page) {
          state.page = page;
          loadStock();
        })
      );

      bodyEl.querySelectorAll('[data-in]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openStockIn(btn.getAttribute('data-in'));
        });
      });
      bodyEl.querySelectorAll('[data-adjust]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openAdjust(byId[btn.getAttribute('data-adjust')]);
        });
      });
    }

    if (container.querySelector('#inv-in')) {
      container.querySelector('#inv-in').addEventListener('click', function () {
        openStockIn();
      });
    }

    await loadStock();
  };
})();
