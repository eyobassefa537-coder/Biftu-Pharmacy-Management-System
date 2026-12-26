/* Customer online orders: review, approve, reject, deliver or cancel. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var ACTION_QUESTIONS = {
    approve: 'Approve this order and take the stock?',
    reject: 'Reject this order?',
    prepare: 'Start preparing this order?',
    ready: 'Mark this order as ready for delivery?',
    dispatch: 'Send this order out for delivery?',
    deliver: 'Mark this order as delivered?',
    cancel: 'Cancel this order? Stock taken at approval goes back.',
  };

  function actionQuestion(action) {
    return ACTION_QUESTIONS[action] || 'Continue?';
  }

  window.BiftuViews.orders = async function (container) {
    var state = { q: '', status: '', payment_status: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="ord-q" type="search" placeholder="Search order no, customer name or phone">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="ord-status"><option value="">All statuses</option>' +
      '<option value="pending">Pending</option><option value="approved">Approved</option>' +
      '<option value="preparing">Preparing</option><option value="ready">Ready</option>' +
      '<option value="out_for_delivery">Out for delivery</option><option value="delivered">Delivered</option>' +
      '<option value="rejected">Rejected</option>' +
      '<option value="cancelled">Cancelled</option></select>' +
      '<select class="input" id="ord-payment"><option value="">All payments</option>' +
      '<option value="unpaid">Unpaid</option><option value="pending">Payment pending</option>' +
      '<option value="pending_verification">Proof to verify</option>' +
      '<option value="paid">Paid</option></select>' +
      '<span class="muted small" id="ord-summary"></span></div>' +
      '<div class="card"><div class="card-head"><h3>Customer orders</h3><div class="spacer"></div>' +
      '<span class="muted small">Approving an order takes the stock. The delivery address is shown on each order.</span></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Order</th><th>Customer</th><th>Placed</th><th>Deliver to</th><th class="text-right">Total</th>' +
      '<th>Payment</th><th>Status</th><th></th>' +
      '</tr></thead><tbody id="ord-body"><tr><td colspan="8" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="ord-pager"></div></div>';

    var body = container.querySelector('#ord-body');
    var pagerBox = container.querySelector('#ord-pager');
    var summary = container.querySelector('#ord-summary');
    var search = container.querySelector('#ord-q');
    var timer = null;

    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });
    container.querySelector('#ord-status').addEventListener('change', function (e) {
      state.status = e.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#ord-payment').addEventListener('change', function (e) {
      state.payment_status = e.target.value;
      state.page = 1;
      load();
    });

    function actionButtons(order) {
      var buttons = '';
      if (order.status === 'pending') {
        buttons += '<button class="btn primary small" type="button" data-act="approve" data-id="' + order.id + '">Approve</button>';
        buttons += '<button class="btn danger small" type="button" data-act="reject" data-id="' + order.id + '">Reject</button>';
        buttons += '<button class="btn ghost small" type="button" data-act="cancel" data-id="' + order.id + '">Cancel</button>';
      }
      if (order.status === 'approved') {
        buttons += '<button class="btn primary small" type="button" data-act="prepare" data-id="' + order.id + '">Start preparing</button>';
        buttons += '<button class="btn primary small" type="button" data-act="deliver" data-id="' + order.id + '">Delivered</button>';
        buttons += '<button class="btn danger small" type="button" data-act="cancel" data-id="' + order.id + '">Cancel</button>';
      }
      if (order.status === 'preparing') {
        buttons += '<button class="btn primary small" type="button" data-act="ready" data-id="' + order.id + '">Mark ready</button>';
      }
      if (order.status === 'ready') {
        buttons += '<button class="btn primary small" type="button" data-act="dispatch" data-id="' + order.id + '">Send out</button>';
      }
      if (order.status === 'ready' || order.status === 'out_for_delivery') {
        buttons += '<button class="btn primary small" type="button" data-act="deliver" data-id="' + order.id + '">Delivered</button>';
      }
      return buttons;
    }

    async function openDetail(id) {
      try {
        var res = await UI.api('/api/orders/' + id);
        var o = res.data;
        var items = o.items
          .map(function (item) {
            return (
              '<tr><td>' + UI.esc(item.medicine_name) + (item.requires_prescription ? ' <span class="badge warn">Prescription</span>' : '') + '</td>' +
              '<td class="nowrap">' + UI.money(item.unit_price) + ' ETB</td>' +
              '<td class="nowrap">' + item.quantity + '</td>' +
              '<td class="nowrap text-right">' + UI.money(item.subtotal) + ' ETB</td></tr>'
            );
          })
          .join('');
        var history = o.history
          .map(function (h) {
            return (
              '<tr><td>' + UI.esc(h.status) + '</td><td>' + UI.esc(h.note || '—') + '</td>' +
              '<td>' + UI.esc(h.changed_by_name || 'Customer') + '</td>' +
              '<td class="nowrap">' + UI.formatDate(h.created_at, true) + '</td></tr>'
            );
          })
          .join('');
        var payments = o.payments
          .map(function (p) {
            return (
              '<tr><td>' + UI.esc(p.provider) + '</td><td>' + UI.esc(p.tx_ref) + '</td>' +
              '<td>' + UI.money(p.amount) + ' ETB</td><td>' + UI.esc(p.status) + '</td>' +
              '<td>' + (p.paid_at ? UI.formatDate(p.paid_at, true) : '—') + '</td></tr>'
            );
          })
          .join('');

        var modal = UI.openModal({
          title: 'Order ' + o.order_no,
          className: 'wide',
          body:
            '<div class="grid three-col">' +
            '<div class="mini-stat"><div class="label">Status</div><div class="value">' + UI.badge(o.status) + '</div>' +
            '<div class="note">' + UI.esc(UI.methodLabel(o.payment_method)) + '</div></div>' +
            '<div class="mini-stat"><div class="label">Payment</div><div class="value">' + UI.paymentBadge(o) + '</div>' +
            '<div class="note">Total ' + UI.money(o.total) + ' ETB</div></div>' +
            '<div class="mini-stat"><div class="label">Placed</div><div class="value small">' + UI.formatDate(o.created_at, true) + '</div>' +
            '<div class="note">' + UI.esc(o.customer_name || '') + '</div></div>' +
            '</div>' +
            '<div class="section-title"><h2>' + (o.fulfillment === 'pickup' ? 'Pickup at the pharmacy' : 'Delivery address') + '</h2></div>' +
            '<div class="notice"><strong>' + UI.esc(o.delivery_name) + '</strong> · ' + UI.esc(o.delivery_phone) + '<br>' +
            (o.fulfillment === 'pickup'
              ? 'Customer picks up this order at the pharmacy. No delivery fee.'
              : UI.esc(o.delivery_city) + ', ' + UI.esc(o.delivery_area) + '<br>' + UI.esc(o.delivery_address)) +
            (o.delivery_note ? '<br><span class="muted">Note: ' + UI.esc(o.delivery_note) + '</span>' : '') + '</div>' +
            '<p class="small muted">Customer account: ' + UI.esc(o.customer_name || '—') + ' · ' + UI.esc(o.customer_phone || '—') + '</p>' +
            '<div class="section-title"><h2>Items</h2></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr><th>Medicine</th><th>Unit price</th><th>Qty</th><th class="text-right">Subtotal</th></tr></thead>' +
            '<tbody>' + items + '</tbody></table></div>' +
            '<div class="form-grid" style="margin-top:10px;">' +
            '<div class="stat-line"><span>Subtotal</span><strong>' + UI.money(o.subtotal) + ' ETB</strong></div>' +
            '<div class="stat-line"><span>Delivery fee</span><strong>' + (Number(o.delivery_fee) > 0 ? UI.money(o.delivery_fee) + ' ETB' : 'Free') + '</strong></div>' +
            '<div class="stat-line"><span>VAT included</span><strong>' + UI.money(o.vat_amount) + ' ETB</strong></div>' +
            '<div class="stat-line"><span>Total</span><strong>' + UI.money(o.total) + ' ETB</strong></div>' +
            '</div>' +
            (payments ? '<div class="section-title"><h2>Online payments</h2></div><div class="table-wrap"><table class="data compact"><thead><tr><th>Provider</th><th>Reference</th><th>Amount</th><th>State</th><th>Paid</th></tr></thead><tbody>' + payments + '</tbody></table></div>' : '') +
            '<div class="section-title"><h2>Bank transfer proofs</h2></div>' +
            '<div id="ord-proofs"><p class="muted small">Loading proofs…</p></div>' +
            '<div class="section-title"><h2>Delivery record</h2></div>' +
            '<div class="form-grid" style="margin-top:6px;">' +
            '<div class="field"><label for="ord-courier">Courier name</label><input class="input" id="ord-courier" maxlength="120" value="' + UI.esc(o.delivery_courier_name || '') + '"></div>' +
            '<div class="field"><label for="ord-courier-phone">Courier phone</label><input class="input" id="ord-courier-phone" maxlength="40" value="' + UI.esc(o.delivery_courier_phone || '') + '"></div>' +
            '</div>' +
            '<div class="btn-row" style="margin-top:8px"><button class="btn secondary small" type="button" id="ord-save-delivery">Save delivery details</button></div>' +
            '<div class="section-title"><h2>History</h2></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr><th>Status</th><th>Note</th><th>By</th><th>When</th></tr></thead><tbody>' + history + '</tbody></table></div>' +
            '<div class="field" style="margin-top:12px;"><label for="ord-note">Staff note (optional)</label>' +
            '<input class="input" id="ord-note" maxlength="500" placeholder="e.g. Called customer; out for delivery"></div>',
          footer:
            '<button class="btn secondary" type="button" data-act="close">Close</button>' +
            actionButtons(o),
        });

        modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);
        modal.querySelectorAll('[data-act="approve"],[data-act="reject"],[data-act="prepare"],[data-act="ready"],[data-act="dispatch"],[data-act="deliver"],[data-act="cancel"]').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            var action = btn.getAttribute('data-act');
            var note = modal.querySelector('#ord-note').value.trim();
            if (!(await UI.confirm(actionQuestion(action), 'Continue'))) return;
            try {
              await UI.api('/api/orders/' + o.id + '/status', { method: 'PATCH', body: { action: action, note: note || undefined } });
              UI.toast('Order updated.');
              UI.closeModal();
              load();
              openDetail(o.id);
            } catch (err) {
              UI.toast(err.message, 'error');
            }
          });
        });

        async function loadProofs() {
          var box = modal.querySelector('#ord-proofs');
          if (!box) return;
          try {
            var res = await UI.api('/api/orders/' + o.id + '/payment-proofs');
            var proofs = res.data || [];
            if (!proofs.length) {
              box.innerHTML = '<p class="muted small">No proof submitted yet.</p>';
              return;
            }
            var fileUrl = function (p) {
              return '/api/orders/' + o.id + '/payment-proofs/' + p.id + '/file';
            };
            box.innerHTML = proofs
              .map(function (p) {
                var isImage = p.mime_type && p.mime_type.indexOf('image/') === 0;
                var fileBlock = p.file_path
                  ? '<br><span class="muted small">Uploaded file: ' + UI.esc(p.original_name || 'proof') + '</span>' +
                    '<br><a class="small" href="' + fileUrl(p) + '" target="_blank" rel="noopener">Open uploaded proof</a>' +
                    (isImage
                      ? '<br><img src="' + fileUrl(p) + '" alt="Payment proof" style="max-width:100%;max-height:260px;border-radius:8px;margin-top:6px;border:1px solid var(--line)">'
                      : '')
                  : '<br><span class="muted small">No file attached.</span>';
                return (
                  '<div class="notice" style="margin-bottom:8px">' +
                  '<strong>' + UI.esc(p.bank_reference) + '</strong> · ' + UI.money(p.amount) + ' ETB · ' + UI.badge(p.status) +
                  '<br><span class="muted small">' + UI.formatDate(p.created_at, true) + '</span>' +
                  fileBlock +
                  (p.staff_note ? '<br><span class="muted small">Note: ' + UI.esc(p.staff_note) + '</span>' : '') +
                  (p.status === 'submitted'
                    ? '<div class="btn-row" style="margin-top:6px">' +
                      '<button class="btn primary small" type="button" data-verify="' + p.id + '">Approve payment</button>' +
                      '<button class="btn danger small" type="button" data-reject-proof="' + p.id + '">Reject payment</button>' +
                      '</div>'
                    : '') +
                  '</div>'
                );
              })
              .join('');
            box.querySelectorAll('[data-verify]').forEach(function (btn) {
              btn.addEventListener('click', async function () {
                if (btn.disabled) return;
                if (!(await UI.confirm('Approve this payment? Check the receipt in your bank account first.', 'Approve payment'))) return;
                btn.disabled = true;
                try {
                  await UI.api(
                    '/api/orders/' + o.id + '/payment-proofs/' + btn.getAttribute('data-verify') + '/verify',
                    { method: 'POST', body: {} }
                  );
                  UI.toast('Payment verified.');
                  UI.closeModal();
                  load();
                  openDetail(o.id);
                } catch (err) {
                  btn.disabled = false;
                  UI.toast(err.message, 'error');
                }
              });
            });
            box.querySelectorAll('[data-reject-proof]').forEach(function (btn) {
              btn.addEventListener('click', async function () {
                if (btn.disabled) return;
                var note = window.prompt('Reason for rejecting this payment (shown to the customer):');
                if (note === null) return;
                note = note.trim();
                if (!note) {
                  UI.toast('Enter the reason for rejection.', 'error');
                  return;
                }
                btn.disabled = true;
                try {
                  await UI.api(
                    '/api/orders/' + o.id + '/payment-proofs/' + btn.getAttribute('data-reject-proof') + '/reject',
                    { method: 'POST', body: { note: note } }
                  );
                  UI.toast('Payment proof rejected.');
                  UI.closeModal();
                  load();
                  openDetail(o.id);
                } catch (err) {
                  btn.disabled = false;
                  UI.toast(err.message, 'error');
                }
              });
            });
          } catch (err) {
            box.innerHTML = '<p class="muted small">' + UI.esc(err.message) + '</p>';
          }
        }
        loadProofs();

        var saveDeliveryBtn = modal.querySelector('#ord-save-delivery');
        if (saveDeliveryBtn) {
          saveDeliveryBtn.addEventListener('click', async function () {
            try {
              await UI.api('/api/orders/' + o.id + '/delivery', {
                method: 'PATCH',
                body: {
                  courier_name: modal.querySelector('#ord-courier').value,
                  courier_phone: modal.querySelector('#ord-courier-phone').value,
                },
              });
              UI.toast('Delivery details saved.');
            } catch (err) {
              UI.toast(err.message, 'error');
            }
          });
        }
      } catch (err) {
        UI.toast(err.message, 'error');
      }
    }

    async function load() {
      body.innerHTML = '<tr><td colspan="8" class="empty">Loading…</td></tr>';
      var query = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.q) query.set('q', state.q);
      if (state.status) query.set('status', state.status);
      if (state.payment_status) query.set('payment_status', state.payment_status);

      try {
        var result = await UI.api('/api/orders?' + query.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="8" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      summary.textContent =
        result.summary.pending + ' pending · ' +
        (result.summary.pending_verification || 0) + ' proof to verify · ' +
        result.summary.approved + ' approved · ' + result.summary.total + ' total';

      if (!result.data.length) {
        body.innerHTML = '<tr><td colspan="8" class="empty">No order for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (o) {
          return (
            '<tr>' +
            '<td class="nowrap"><strong>' + UI.esc(o.order_no) + '</strong><div class="small muted">' + o.line_count + ' line(s)</div></td>' +
            '<td class="name">' + UI.esc(o.customer_name) + '<div class="small muted">' + UI.esc(o.customer_phone || '') + '</div></td>' +
            '<td class="nowrap">' + UI.formatDate(o.created_at, true) + '</td>' +
            '<td>' + UI.esc(o.delivery_name || o.customer_name) + '<div class="small muted">' + UI.esc(o.delivery_city) + '</div></td>' +
            '<td class="text-right nowrap">' + UI.money(o.total) + ' ETB</td>' +
            '<td>' + UI.paymentBadge(o) + (o.proof_status ? ' ' + UI.badge(o.proof_status) : '') +
            (o.payment_method === 'bank_transfer' && o.proof_status ? '<div class="small muted">Ref ' + UI.esc(o.proof_reference || '—') + '</div>' : '') +
            '</td>' +
            '<td>' + UI.badge(o.status) + (o.fulfillment === 'pickup' ? '<div class="small muted">Pickup</div>' : '') + '</td>' +
            '<td><button class="btn secondary small" type="button" data-open="' + o.id + '">View</button></td>' +
            '</tr>'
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

      body.querySelectorAll('[data-open]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openDetail(btn.getAttribute('data-open'));
        });
      });
    }

    await load();
  };
})();
