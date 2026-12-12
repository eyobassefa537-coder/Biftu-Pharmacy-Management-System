/*
 * Returns and refunds: find an original sale, choose what comes back,
 * record the reason and print a return receipt.
 * The server checks every quantity again and keeps the stock and the money
 * in one transaction.
 */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var METHODS = [
    ['cash', 'Cash'],
    ['telebirr', 'TeleBirr'],
    ['cbe_birr', 'CBE Birr'],
    ['bank_transfer', 'Bank transfer'],
    ['card', 'Card'],
    ['none', 'No refund'],
  ];

  var CONDITIONS = [
    ['sellable', 'Sellable'],
    ['quarantine', 'Quarantine'],
    ['damaged', 'Damaged'],
  ];

  function newReference() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'rt-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function methodLabel(value) {
    var found = METHODS.find(function (m) {
      return m[0] === value;
    });
    return found ? found[1] : value || '—';
  }

  function conditionLabel(value) {
    if (value === 'sellable') return 'Sellable';
    if (value === 'damaged') return 'Damaged';
    return 'Quarantine';
  }

  function returnReceiptHtml(data) {
    var rows = data.items
      .map(function (item) {
        return (
          '<tr><td>' + UI.esc(item.medicine_name) +
          '<br><span class="tiny muted">' + UI.esc(item.batch_number || 'no batch') + '</span></td>' +
          '<td class="r-right">' + item.quantity + '</td>' +
          '<td class="r-right">' + UI.money(item.unit_price) + '</td>' +
          '<td>' + UI.esc(conditionLabel(item.item_condition)) +
          (Number(item.restocked) === 1 ? ' · back in stock' : ' · not in stock') + '</td></tr>'
        );
      })
      .join('');

    return (
      '<div class="receipt">' +
      '<h2>Biftu Pharmacy</h2>' +
      '<div class="r-sub">Jimma, Ethiopia</div>' +
      '<div class="r-line"></div>' +
      '<div class="r-note"><strong>RETURN RECEIPT</strong></div>' +
      '<table>' +
      '<tr><td>Return</td><td class="r-right">' + UI.esc(data.return_no) + '</td></tr>' +
      '<tr><td>Date</td><td class="r-right">' + UI.formatDate(data.created_at, true) + '</td></tr>' +
      '<tr><td>Original receipt</td><td class="r-right">' + UI.esc(data.receipt_no) + '</td></tr>' +
      '<tr><td>Staff</td><td class="r-right">' + UI.esc(data.created_by_name || '—') + '</td></tr>' +
      '</table>' +
      '<div class="r-line"></div>' +
      '<table><thead><tr><td>Item</td><td class="r-right">Qty</td><td class="r-right">Price</td><td>Condition</td></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<div class="r-line"></div>' +
      '<table>' +
      '<tr class="r-total"><td>Refund</td><td class="r-right">' + UI.money(data.refund_amount) + ' ETB</td></tr>' +
      '<tr><td>Refund method</td><td class="r-right">' + UI.esc(methodLabel(data.refund_method)) + '</td></tr>' +
      (data.refund_reference
        ? '<tr><td>Reference</td><td class="r-right">' + UI.esc(data.refund_reference) + '</td></tr>'
        : '') +
      '</table>' +
      '<div class="r-line"></div>' +
      '<div class="r-note">Reason: ' + UI.esc(data.reason) + '<br>Keep this receipt.</div>' +
      '</div>'
    );
  }

  function showReturnReceipt(data) {
    var modal = UI.openModal({
      title: 'Return ' + data.return_no,
      className: 'narrow',
      body: returnReceiptHtml(data),
      footer:
        '<button class="btn secondary" type="button" data-act="close">Close</button>' +
        '<button class="btn primary" type="button" data-act="print">Print</button>',
    });
    modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);
    modal.querySelector('[data-act="print"]').addEventListener('click', function () {
      window.print();
    });
  }

  function optionsHtml(list, selected) {
    return list
      .map(function (pair) {
        return '<option value="' + pair[0] + '"' + (pair[0] === selected ? ' selected' : '') + '>' +
          UI.esc(pair[1]) + '</option>';
      })
      .join('');
  }

  window.BiftuViews.returns = async function (container) {
    var state = {
      q: '',
      from: '',
      to: '',
      page: 1,
      saleId: null,
      reference: newReference(),
    };

    container.innerHTML =
      (UI.can('returns.manage')
        ? '<div class="card" id="rt-new"><div class="card-head"><h3>Start a return</h3><div class="spacer"></div>' +
          '<span class="muted small">Find the original receipt first</span></div>' +
          '<div class="card-body">' +
          '<div class="btn-row" style="align-items:flex-end">' +
          '<div class="field" style="margin:0"><label for="rt-receipt">Receipt number</label>' +
          '<input class="input" id="rt-receipt" type="search" placeholder="e.g. RX-20261212-8F3A21" maxlength="40"></div>' +
          '<button class="btn primary" type="button" id="rt-find">Find sale</button>' +
          '</div>' +
          '<div id="rt-sale" style="margin-top:14px"><div class="empty">No sale chosen yet.</div></div>' +
          '</div></div>'
        : '') +

      '<div class="toolbar" style="margin-top:18px">' +
      '<div class="search"><input class="input" id="rt-q" type="search" placeholder="Search return or receipt number">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<input class="input" id="rt-from" type="date" title="From date">' +
      '<input class="input" id="rt-to" type="date" title="To date">' +
      '</div>' +

      '<div class="card"><div class="card-head"><h3>Return history</h3></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Return</th><th>Date</th><th>Receipt</th><th>Staff</th><th class="text-right">Items</th>' +
      '<th class="text-right">Refund</th><th>Status</th><th></th></tr></thead>' +
      '<tbody id="rt-body"><tr><td colspan="8" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="rt-pager"></div></div>';

    var body = container.querySelector('#rt-body');
    var pagerBox = container.querySelector('#rt-pager');
    var saleBox = container.querySelector('#rt-sale');

    async function loadHistory() {
      var params = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.q) params.set('q', state.q);
      if (state.from) params.set('from', state.from);
      if (state.to) params.set('to', state.to);

      var result;
      try {
        result = await UI.api('/api/returns?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="8" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      /* The server clamps a stale page. Keep the same page for the next click. */
      state.page = result.page;

      if (result.data.length === 0) {
        body.innerHTML = '<tr><td colspan="8" class="empty">No return for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (row) {
          return (
            '<tr><td class="nowrap"><strong>' + UI.esc(row.return_no) + '</strong></td>' +
            '<td class="nowrap">' + UI.formatDate(row.created_at, true) + '</td>' +
            '<td class="nowrap">' + UI.esc(row.receipt_no) + '</td>' +
            '<td>' + UI.esc(row.staff_name || '—') + '</td>' +
            '<td class="text-right">' + row.quantity + '</td>' +
            '<td class="text-right"><strong>' + UI.money(row.refund_amount) + '</strong></td>' +
            '<td>' + UI.badge(row.status) + '</td>' +
            '<td><button class="btn secondary small" type="button" data-open="' + row.id + '">View</button></td></tr>'
          );
        })
        .join('');

      pagerBox.innerHTML = '';
      pagerBox.appendChild(
        UI.pager(result, function (page) {
          state.page = page;
          loadHistory();
        })
      );

      body.querySelectorAll('[data-open]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          try {
            var res = await UI.api('/api/returns/' + btn.getAttribute('data-open'));
            showReturnReceipt(res.data);
          } catch (err) {
            UI.toast(err.message, 'error');
          }
        });
      });
    }

    async function findSale() {
      var receipt = container.querySelector('#rt-receipt').value.trim();
      if (!receipt) {
        UI.toast('Enter a receipt number.', 'error');
        return;
      }
      saleBox.innerHTML = '<div class="empty">Looking for the sale…</div>';
      try {
        var found = await UI.api('/api/sales?limit=10&q=' + encodeURIComponent(receipt));
        var sale = (found.data || []).find(function (row) {
          return String(row.receipt_no).toLowerCase() === receipt.toLowerCase();
        }) || (found.data || [])[0];

        if (!sale) {
          saleBox.innerHTML = '<div class="empty">No sale has this receipt number.</div>';
          return;
        }
        state.saleId = sale.id;
        state.reference = newReference();
        await showSale(sale.id);
      } catch (err) {
        saleBox.innerHTML = '<div class="empty">' + UI.esc(err.message) + '</div>';
      }
    }

    async function showSale(saleId) {
      var res = await UI.api('/api/returns/sale/' + saleId);
      var data = res.data;
      var sale = data.sale;

      if (sale.status === 'cancelled') {
        saleBox.innerHTML = '<div class="alert-box danger"><div><div class="alert-name">This sale is cancelled.</div>' +
          '<div class="alert-meta">A cancelled sale cannot take a return.</div></div></div>';
        return;
      }

      var openLines = data.items.filter(function (item) {
        return item.remaining_quantity > 0;
      });

      var rows = data.items
        .map(function (item) {
          var left = item.remaining_quantity;
          return (
            '<tr data-item="' + item.id + '" data-left="' + left + '">' +
            '<td><div class="name">' + UI.esc(item.medicine_name) + '</div>' +
            '<div class="sub">' + UI.esc(item.batch_number || 'no batch') +
            (item.expiry_date ? ' · expires ' + UI.formatDate(item.expiry_date) : '') +
            (item.can_restock ? '' : ' · cannot go back to stock') + '</div></td>' +
            '<td class="text-right">' + item.quantity + '</td>' +
            '<td class="text-right">' + item.returned_quantity + '</td>' +
            '<td class="text-right"><strong>' + left + '</strong></td>' +
            '<td class="text-right">' + UI.money(item.unit_price) + '</td>' +
            '<td><input class="input" type="number" min="0" max="' + left + '" step="1" value="0" ' +
            'data-qty style="width:82px"' + (left === 0 ? ' disabled' : '') + '></td>' +
            '<td><select class="input" data-condition style="min-width:120px">' +
            optionsHtml(CONDITIONS, item.can_restock ? 'sellable' : 'quarantine') + '</select></td>' +
            '<td class="text-right" data-value>0.00</td>' +
            '</tr>'
          );
        })
        .join('');

      saleBox.innerHTML =
        '<div class="stat-line"><span class="muted">Receipt</span><strong>' + UI.esc(sale.receipt_no) + '</strong></div>' +
        '<div class="stat-line"><span class="muted">Sale date</span><strong>' + UI.formatDate(sale.created_at, true) + '</strong></div>' +
        '<div class="stat-line"><span class="muted">Staff who sold</span><strong>' + UI.esc(sale.staff_name || '—') + '</strong></div>' +
        '<div class="stat-line"><span class="muted">Sale total</span><strong>' + UI.money(sale.total) + ' ETB</strong></div>' +
        '<div class="stat-line"><span class="muted">Already refunded</span><strong>' + UI.money(sale.refunded_amount) + ' ETB</strong></div>' +

        (openLines.length === 0
          ? '<div class="alert-box" style="margin-top:12px"><div><div class="alert-name">Every item already came back.</div>' +
            '<div class="alert-meta">Nothing is left to return on this sale.</div></div></div>'
          : '<div class="section-title"><h2>Choose the items to return</h2></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr>' +
            '<th>Medicine</th><th class="text-right">Sold</th><th class="text-right">Returned</th>' +
            '<th class="text-right">Can return</th><th class="text-right">Price</th>' +
            '<th>Return qty</th><th>Condition</th><th class="text-right">Refund</th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>' +

            '<div class="form-grid" style="margin-top:14px">' +
            '<div class="field span-2"><label for="rt-reason">Reason for the return *</label>' +
            '<input class="input" id="rt-reason" maxlength="255" placeholder="e.g. Customer brought back the wrong medicine"></div>' +
            '<div class="field"><label for="rt-method">Refund method</label>' +
            '<select class="input" id="rt-method">' + optionsHtml(METHODS, 'cash') + '</select></div>' +
            '<div class="field"><label for="rt-ref">Refund reference (optional)</label>' +
            '<input class="input" id="rt-ref" maxlength="80" placeholder="Mobile money or bank reference"></div>' +
            '</div>' +
            '<div class="form-error hidden" id="rt-error"></div>' +
            '<div class="stat-line" style="margin-top:10px"><span class="muted">Refund total</span>' +
            '<strong id="rt-total">0.00 ETB</strong></div>' +
            '<div class="btn-row" style="margin-top:10px">' +
            '<button class="btn primary" type="button" id="rt-submit">Complete return</button>' +
            '<button class="btn secondary" type="button" id="rt-reset">Clear</button>' +
            '</div>');

      /* Nothing left to return: no form to wire. */
      if (openLines.length === 0) return;

      var errorBox = saleBox.querySelector('#rt-error');
      var totalEl = saleBox.querySelector('#rt-total');

      function recalculate() {
        var total = 0;
        saleBox.querySelectorAll('[data-item]').forEach(function (row) {
          var input = row.querySelector('[data-qty]');
          var condition = row.querySelector('[data-condition]').value;
          var left = Number(row.getAttribute('data-left'));
          var qty = Math.max(0, Math.min(left, Math.trunc(Number(input.value) || 0)));
          input.value = String(qty);

          var item = data.items.find(function (line) {
            return String(line.id) === row.getAttribute('data-item');
          });
          var unitRefund = Number(item.unit_price) * Number(sale.refund_factor || 1);
          var value = qty * unitRefund;
          row.querySelector('[data-value]').textContent = UI.money(value);
          total += value;

          /* A damaged or quarantined unit never goes back to the shelf. */
          if (condition !== 'sellable') row.removeAttribute('data-restock');
          else row.setAttribute('data-restock', '1');
        });
        totalEl.textContent = UI.money(total) + ' ETB';
        return total;
      }

      saleBox.addEventListener('input', recalculate);
      saleBox.addEventListener('change', recalculate);

      saleBox.querySelector('#rt-reset').addEventListener('click', function () {
        saleBox.querySelectorAll('[data-qty]').forEach(function (input) {
          input.value = '0';
        });
        recalculate();
      });

      saleBox.querySelector('#rt-submit').addEventListener('click', async function () {
        var btn = saleBox.querySelector('#rt-submit');
        errorBox.classList.add('hidden');

        var lines = [];
        saleBox.querySelectorAll('[data-item]').forEach(function (row) {
          var qty = Math.trunc(Number(row.querySelector('[data-qty]').value) || 0);
          if (qty <= 0) return;
          lines.push({
            sale_item_id: Number(row.getAttribute('data-item')),
            quantity: qty,
            condition: row.querySelector('[data-condition]').value,
          });
        });

        if (lines.length === 0) {
          errorBox.textContent = 'Enter a quantity for at least one item.';
          errorBox.classList.remove('hidden');
          return;
        }

        var reason = saleBox.querySelector('#rt-reason').value.trim();
        if (reason.length < 5) {
          errorBox.textContent = 'Give the reason for the return. Use at least 5 characters.';
          errorBox.classList.remove('hidden');
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Saving…';
        try {
          var res = await UI.api('/api/returns', {
            method: 'POST',
            body: {
              sale_id: sale.id,
              client_reference: state.reference,
              items: lines,
              reason: reason,
              refund_method: saleBox.querySelector('#rt-method').value,
              refund_reference: saleBox.querySelector('#rt-ref').value.trim(),
            },
          });
          state.reference = newReference();
          UI.toast(res.duplicate ? 'This return was already saved.' : 'Return completed.');
          showReturnReceipt(res.data);
          await showSale(sale.id);
          await loadHistory();
        } catch (err) {
          var detail = err.data && err.data.errors && err.data.errors[0];
          errorBox.textContent = (detail && detail.message) || err.message;
          errorBox.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = 'Complete return';
        }
      });
    }

    if (UI.can('returns.manage')) {
      container.querySelector('#rt-find').addEventListener('click', findSale);
      container.querySelector('#rt-receipt').addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          findSale();
        }
      });
    }

    var search = container.querySelector('#rt-q');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        loadHistory();
      }, 250);
    });
    container.querySelector('#rt-from').addEventListener('change', function (event) {
      state.from = event.target.value;
      state.page = 1;
      loadHistory();
    });
    container.querySelector('#rt-to').addEventListener('change', function (event) {
      state.to = event.target.value;
      state.page = 1;
      loadHistory();
    });

    await loadHistory();
  };
})();
