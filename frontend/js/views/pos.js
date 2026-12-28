/* Point of sale. A sale updates stock in one server transaction. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  function newReference() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'ref-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  /* Shop facts for the receipt. They come from the settings page. */
  var shop = null;

  async function loadShop() {
    try {
      var res = await UI.api('/api/settings/receipt');
      shop = res.data;
    } catch (err) {
      shop = null;
    }
    return shop;
  }

  function receiptHtml(sale) {
    var info = shop || {};
    var vatRate = Number(sale.vat_rate || 0);
    var vatAmount = Number(sale.vat_amount || 0);
    var exclVat = Number(sale.subtotal_excl_vat !== undefined ? sale.subtotal_excl_vat : Number(sale.subtotal) - Number(sale.discount) - vatAmount);
    var rows = sale.items
      .map(function (item) {
        return (
          '<tr><td>' + UI.esc(item.medicine_name) + '<br><span class="tiny muted">' +
          UI.esc(item.batch_number || '') + '</span></td>' +
          '<td class="r-right">' + item.quantity + '</td>' +
          '<td class="r-right">' + UI.money(item.unit_price) + '</td>' +
          '<td class="r-right">' + UI.money(item.subtotal) + '</td></tr>'
        );
      })
      .join('');

    var payment = (sale.payments && sale.payments[0]) || null;

    return (
      '<div class="receipt">' +
      (info.logo_path ? '<div style="text-align:center;margin-bottom:6px"><img src="' + UI.esc(info.logo_path) + '" alt="Logo" style="max-height:64px;max-width:170px;object-fit:contain"></div>' : '') +
      '<h2>' + UI.esc(info.name || 'Biftu Pharmacy') + '</h2>' +
      '<div class="r-sub">' + UI.esc(info.address || '') + '</div>' +
      (info.phone ? '<div class="r-sub">Tel: ' + UI.esc(info.phone) + '</div>' : '') +
      (info.email ? '<div class="r-sub">Email: ' + UI.esc(info.email) + '</div>' : '') +
      (info.tin ? '<div class="r-sub">TIN: ' + UI.esc(info.tin) + '</div>' : '') +
      (info.vat_number ? '<div class="r-sub">VAT No: ' + UI.esc(info.vat_number) + '</div>' : '') +
      (info.receipt_header ? '<div class="r-note">' + UI.esc(info.receipt_header) + '</div>' : '') +
      '<div class="r-line"></div>' +
      '<table><tr><td>Receipt</td><td class="r-right">' + UI.esc(sale.receipt_no) + '</td></tr>' +
      '<tr><td>Date</td><td class="r-right">' + UI.formatDate(sale.created_at, true) + '</td></tr>' +
      '<tr><td>Staff</td><td class="r-right">' + UI.esc(sale.staff_name || '—') + '</td></tr></table>' +
      '<div class="r-line"></div>' +
      '<table><thead><tr><td>Item</td><td class="r-right">Qty</td><td class="r-right">Price</td><td class="r-right">Total</td></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<div class="r-line"></div>' +
      '<table>' +
      '<tr><td>Subtotal</td><td class="r-right">' + UI.money(sale.subtotal) + '</td></tr>' +
      (Number(sale.discount) > 0
        ? '<tr><td>Discount</td><td class="r-right">-' + UI.money(sale.discount) + '</td></tr>'
        : '') +
      (vatAmount > 0
        ? '<tr><td>Net before VAT</td><td class="r-right">' + UI.money(exclVat) + '</td></tr>' +
          '<tr><td>VAT (' + vatRate + '%, included)</td><td class="r-right">' + UI.money(vatAmount) + '</td></tr>'
        : '') +
      '<tr class="r-total"><td>Total</td><td class="r-right">' + UI.money(sale.total) + ' ETB</td></tr>' +
      (payment ? '<tr><td>Paid by</td><td class="r-right">' + UI.esc(payment.method) + '</td></tr>' : '') +
      '</table>' +
      '<div class="r-line"></div>' +
      '<div class="r-note">' + UI.esc(info.receipt_footer || 'Thank you. Keep this receipt.') +
      '<br>Medicine is not returnable without this receipt.</div>' +
      '</div>'
    );
  }

  function showReceipt(sale) {
    UI.openModal({
      title: 'Receipt ' + sale.receipt_no,
      className: 'narrow',
      body: receiptHtml(sale),
      footer:
        '<button class="btn secondary" type="button" data-act="close">Close</button>' +
        '<button class="btn primary" type="button" data-act="print">Print</button>',
    });
    document.querySelector('.modal [data-act="close"]').addEventListener('click', UI.closeModal);
    document.querySelector('.modal [data-act="print"]').addEventListener('click', function () {
      window.print();
    });
  }

  window.BiftuReceipt = { show: showReceipt, html: receiptHtml };

  window.BiftuViews.pos = async function (container) {
    var cart = new Map();
    var reference = newReference();
    var medicineList = [];
    var busy = false;

    container.innerHTML =
      '<div class="pos-grid">' +
      '<div class="card"><div class="card-head"><h3>Choose medicine</h3><div class="spacer"></div>' +
      '<span class="muted small" id="pos-count"></span></div>' +
      '<div class="card-body">' +
      '<div class="field" style="margin-bottom:12px"><input class="input" id="pos-search" type="search" placeholder="Search name, generic, brand or code"></div>' +
      '<div class="pos-list" id="pos-list"><div class="empty">Loading…</div></div>' +
      '</div></div>' +

      '<div class="card cart"><div class="card-head"><h3>This sale</h3><div class="spacer"></div>' +
      '<button class="ghost-btn" type="button" id="pos-clear">Clear</button></div>' +
      '<div class="card-body">' +
      '<div class="cart-items" id="pos-cart"><div class="empty">The cart is empty.</div></div>' +
      '<div class="totals">' +
      '<div class="row"><span>Subtotal</span><strong id="pos-sub">0.00 ETB</strong></div>' +
      '<div class="row"><span>Discount</span><input class="input" id="pos-discount" type="number" min="0" step="0.01" value="0" style="width:110px;text-align:right"></div>' +
      '<div class="row hidden" id="pos-vat-row"><span id="pos-vat-label">VAT</span><strong id="pos-vat">0.00 ETB</strong></div>' +
      '<div class="row grand"><span>Total</span><strong id="pos-total">0.00 ETB</strong></div>' +
      '</div>' +
      '<div class="pos-note"><label for="pos-note" class="muted small">Note on this sale (optional)</label>' +
      '<textarea class="input" id="pos-note" maxlength="500" placeholder="e.g. customer phone order"></textarea></div>' +
      '<div class="checkout-fields">' +
      '<div class="field span-2" style="grid-column:span 2"><label for="pos-method">Payment</label>' +
      '<select class="input" id="pos-method">' +
      '<option value="cash">Cash</option><option value="telebirr">TeleBirr</option>' +
      '<option value="cbe_birr">CBE Birr</option><option value="bank_transfer">Bank transfer</option>' +
      '<option value="card">Card</option></select></div>' +
      '</div>' +
      '<button class="btn primary block" type="button" id="pos-pay" style="margin-top:6px">Complete sale</button>' +
      '<p class="pos-total-note" style="margin-top:8px">Stock goes down the moment the sale is saved. The same sale is never counted twice.</p>' +
      '</div></div>' +
      '</div>';

    var listBox = container.querySelector('#pos-list');
    var cartBox = container.querySelector('#pos-cart');
    var subEl = container.querySelector('#pos-sub');
    var totalEl = container.querySelector('#pos-total');
    var discountInput = container.querySelector('#pos-discount');
    var payBtn = container.querySelector('#pos-pay');
    var countEl = container.querySelector('#pos-count');
    var vatRow = container.querySelector('#pos-vat-row');
    var vatLabel = container.querySelector('#pos-vat-label');
    var vatEl = container.querySelector('#pos-vat');
    var noteInput = container.querySelector('#pos-note');
    var vatRate = 0;

    function subtotal() {
      var sum = 0;
      cart.forEach(function (line) {
        sum += Number(line.medicine.selling_price) * line.qty;
      });
      return Math.round(sum * 100) / 100;
    }

    function totals() {
      var sub = subtotal();
      var discount = Math.min(Math.max(Number(discountInput.value) || 0, 0), sub);
      var total = Math.round((sub - discount) * 100) / 100;
      /* The shelf price includes VAT. The VAT part is shown, not added. */
      var vat = vatRate > 0 ? Math.round(((total * vatRate) / (100 + vatRate)) * 100) / 100 : 0;
      subEl.textContent = UI.money(sub) + ' ETB';
      totalEl.textContent = UI.money(total) + ' ETB';
      vatRow.classList.toggle('hidden', vatRate <= 0);
      if (vatRate > 0) {
        vatLabel.textContent = 'VAT (' + vatRate + '%, included)';
        vatEl.textContent = UI.money(vat) + ' ETB';
      }
      return { sub: sub, discount: discount, total: total, vat: vat };
    }

    function renderCart() {
      if (cart.size === 0) {
        cartBox.innerHTML = '<div class="empty">The cart is empty.</div>';
      } else {
        cartBox.innerHTML = Array.from(cart.values())
          .map(function (line) {
            var med = line.medicine;
            return (
              '<div class="cart-line" data-line="' + med.id + '">' +
              '<div class="cl-img">' + UI.medicineImage(med) + '</div>' +
              '<div><div class="cl-name">' + UI.esc(med.name) + '</div>' +
              '<div class="cl-meta">' + UI.esc(med.code) + ' · ' + UI.money(med.selling_price) + ' ETB · ' +
              med.stock_quantity + ' left</div></div>' +
              '<div class="qty-control">' +
              '<button type="button" data-step="-1" aria-label="Less">−</button>' +
              '<span>' + line.qty + '</span>' +
              '<button type="button" data-step="1" aria-label="More">+</button>' +
              '</div>' +
              '<button class="cl-remove" type="button" data-remove aria-label="Remove">&times;</button>' +
              '</div>'
            );
          })
          .join('');
      }
      totals();
    }

    function renderList() {
      if (medicineList.length === 0) {
        listBox.innerHTML = '<div class="empty">No medicine found.</div>';
        countEl.textContent = '';
        return;
      }
      countEl.textContent = medicineList.length + ' item(s)';
      listBox.innerHTML = medicineList
        .map(function (med) {
          var out = med.stock_quantity <= 0;
          return (
            '<div class="pos-item' + (out ? ' out' : '') + '" data-pick="' + med.id + '">' +
            '<div class="pi-img">' + UI.medicineImage(med) + '</div>' +
            '<div><div class="pi-name">' + UI.esc(med.name) + '</div>' +
            '<div class="pi-meta">' + UI.esc(med.code) + ' · ' + UI.esc(med.unit) +
            ' · ' + (out ? 'Out of stock' : med.stock_quantity + ' left') + '</div></div>' +
            '<div class="pi-price"><strong>' + UI.money(med.selling_price) + '</strong>' +
            '<span>ETB</span></div></div>'
          );
        })
        .join('');

      listBox.querySelectorAll('[data-pick]').forEach(function (item) {
        item.addEventListener('click', function () {
          var id = Number(item.getAttribute('data-pick'));
          var med = medicineList.find(function (m) {
            return m.id === id;
          });
          if (!med || med.stock_quantity <= 0) return;
          openConfirm(med);
        });
      });

      function openConfirm(med) {
        var modal = UI.openModal({
          title: 'Confirm medicine',
          body:
            '<div style="display:flex;gap:12px;align-items:flex-start">' +
            '<div>' + UI.medicineImage(med, 'lg') + '</div>' +
            '<div>' +
            '<div class="stat-line"><span>Name</span><strong>' + UI.esc(med.name) + '</strong></div>' +
            '<div class="stat-line"><span>Brand</span><strong>' + UI.esc(med.brand_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span>Strength</span><strong>' + UI.esc(med.strength || '—') + '</strong></div>' +
            '<div class="stat-line"><span>Form</span><strong>' + UI.esc(med.dosage_form || '—') + '</strong></div>' +
            '<div class="stat-line"><span>Stock</span><strong>' + med.stock_quantity + ' ' + UI.esc(med.unit) + '</strong></div>' +
            '<div class="stat-line"><span>Price</span><strong>' + UI.money(med.selling_price) + ' ETB</strong></div>' +
            '</div></div>' +
            '<div class="field" style="margin-top:12px"><label for="confirm-qty">Quantity</label>' +
            '<input class="input" id="confirm-qty" type="number" min="1" max="' + med.stock_quantity + '" value="1"></div>',
          footer:
            '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
            '<button class="btn primary" type="button" data-act="add">Add to cart</button>',
        });
        modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
        modal.querySelector('[data-act="add"]').addEventListener('click', function () {
          var qty = Math.max(1, Math.min(med.stock_quantity, Number(modal.querySelector('#confirm-qty').value) || 1));
          var line = cart.get(med.id);
          if (line) {
            if (line.qty + qty > med.stock_quantity) {
              UI.toast('Only ' + med.stock_quantity + ' in stock.', 'error');
              return;
            }
            line.qty += qty;
          } else {
            cart.set(med.id, { medicine: med, qty: qty });
          }
          UI.closeModal();
          renderCart();
        });
      }
    }

    async function loadList(q) {
      var params = new URLSearchParams({ limit: 100, active: '1', sort: 'name' });
      if (q) params.set('q', q);
      var res = await UI.api('/api/medicines?' + params.toString());
      medicineList = res.data;
      renderList();
    }

    var search = container.querySelector('#pos-search');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        loadList(search.value.trim()).catch(function (err) {
          UI.toast(err.message, 'error');
        });
      }, 250);
    });

    cartBox.addEventListener('click', function (event) {
      var lineEl = event.target.closest('[data-line]');
      if (!lineEl) return;
      var id = Number(lineEl.getAttribute('data-line'));
      var line = cart.get(id);
      if (!line) return;

      if (event.target.closest('[data-remove]')) {
        cart.delete(id);
        renderCart();
        return;
      }
      var stepBtn = event.target.closest('[data-step]');
      if (stepBtn) {
        var step = Number(stepBtn.getAttribute('data-step'));
        var next = line.qty + step;
        if (next <= 0) cart.delete(id);
        else if (next > line.medicine.stock_quantity) UI.toast('Only ' + line.medicine.stock_quantity + ' in stock.', 'error');
        else line.qty = next;
        renderCart();
      }
    });

    discountInput.addEventListener('input', totals);

    container.querySelector('#pos-clear').addEventListener('click', function () {
      cart.clear();
      discountInput.value = '0';
      renderCart();
    });

    payBtn.addEventListener('click', async function () {
      if (busy) return;
      if (cart.size === 0) {
        UI.toast('Add at least one medicine.', 'error');
        return;
      }
      var t = totals();
      busy = true;
      payBtn.disabled = true;
      payBtn.textContent = 'Saving…';

      try {
        var res = await UI.api('/api/sales', {
          method: 'POST',
          body: {
            client_reference: reference,
            items: Array.from(cart.values()).map(function (line) {
              return { medicine_id: line.medicine.id, quantity: line.qty };
            }),
            discount: t.discount,
            payment_method: container.querySelector('#pos-method').value,
            note: noteInput.value.trim().slice(0, 500),
          },
        });

        cart.clear();
        discountInput.value = '0';
        reference = newReference();
        renderCart();
        await loadList(search.value.trim());
        showResult(res);
      } catch (err) {
        var detail = err.data && err.data.errors && err.data.errors[0];
        UI.toast((detail && detail.message) || err.message, 'error');
      } finally {
        busy = false;
        payBtn.disabled = false;
        payBtn.textContent = 'Complete sale';
      }
    });

    function showResult(res) {
      var sale = res.data;
      var updates = res.stock_updates || [];
      var low = res.low_stock_alerts || [];

      var updateRows = updates
        .map(function (u) {
          return (
            '<tr><td><div class="name">' + UI.esc(u.name) + '</div><div class="sub">' + UI.esc(u.code) + '</div></td>' +
            '<td class="text-right">' + u.quantity_sold + '</td>' +
            '<td class="text-right">' + u.previous_stock + '</td>' +
            '<td class="text-right"><strong>' + u.remaining_stock + '</strong></td>' +
            '<td>' + UI.badge(u.status === 'Out of stock' ? 'out_of_stock' : u.status === 'Low stock' ? 'low_stock' : 'in_stock') + '</td></tr>'
          );
        })
        .join('');

      var alertHtml = low
        .map(function (a) {
          return (
            '<div class="alert-box ' + (a.type === 'out_of_stock' ? 'danger' : '') + '">' +
            '<div><div class="alert-name">' +
            (a.type === 'out_of_stock' ? 'OUT OF STOCK' : 'LOW STOCK ALERT!') + ' — ' + UI.esc(a.name) + '</div>' +
            '<div class="alert-meta">Remaining quantity: ' + a.remaining_stock +
            ' · Minimum stock: ' + a.min_stock_level + '<br>Action: reorder this medicine.</div></div>' +
            '</div>'
          );
        })
        .join('');

      var modal = UI.openModal({
        title: res.duplicate ? 'This sale was already saved' : 'Sale completed',
        className: 'wide',
        body:
          '<div class="stock-popup">' +
          '<div class="stat-line"><span class="muted">Receipt</span><strong>' + UI.esc(sale.receipt_no) + '</strong></div>' +
          '<div class="stat-line"><span class="muted">Total</span><strong>' + UI.money(sale.total) + ' ETB</strong></div>' +
          '<div class="stat-line"><span class="muted">Time</span><strong>' + UI.formatDate(sale.created_at, true) + '</strong></div>' +
          '</div>' +
          '<div class="section-title"><h2>Stock update</h2></div>' +
          '<div class="table-wrap"><table class="data compact"><thead><tr>' +
          '<th>Medicine</th><th class="text-right">Sold</th><th class="text-right">Before</th>' +
          '<th class="text-right">Remaining</th><th>Status</th></tr></thead>' +
          '<tbody>' + (updateRows || '<tr><td colspan="5" class="empty">No stock change.</td></tr>') + '</tbody></table></div>' +
          (alertHtml ? '<div class="section-title"><h2>Reorder warning</h2></div>' + alertHtml : '') +
          (res.duplicate ? '<p class="muted small" style="margin-top:10px">The same checkout came twice. Stock was not changed again.</p>' : ''),
        footer:
          '<button class="btn secondary" type="button" data-act="close">Close</button>' +
          '<button class="btn primary" type="button" data-act="receipt">Print receipt</button>',
      });

      modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);
      modal.querySelector('[data-act="receipt"]').addEventListener('click', function () {
        showReceipt(sale);
      });
      UI.toast('Sale saved. Stock updated.');
    }

    var settings = await loadShop();
    vatRate = settings && settings.vat_registered ? Number(settings.vat_rate) || 0 : 0;
    await loadList('');
    renderCart();
  };
})();
