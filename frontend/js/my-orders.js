(function () {
  var Cart = window.BiftuCart;
  var UI = window.BiftuUI;
  var box = document.getElementById('orders-box');
  var notice = document.getElementById('notice');
  var queuedBox = document.getElementById('queued-box');
  var summary = document.getElementById('orders-summary');
  var cartCount = document.getElementById('cart-count');
  var params = new URLSearchParams(window.location.search);
  var busy = false;
  var bankInfo = null;

  function esc(value) {
    if (UI) return UI.esc(value);
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(value) {
    return UI ? UI.money(value) : Number(value || 0).toFixed(2);
  }

  function badge(status, label) {
    if (UI) return UI.badge(status);
    return '<span class="badge">' + esc(label || status) + '</span>';
  }

  function statusBadge(status) {
    var labels = {
      pending: 'Pending review',
      approved: 'Approved',
      preparing: 'Preparing',
      ready: 'Ready for delivery',
      out_for_delivery: 'Out for delivery',
      rejected: 'Rejected',
      cancelled: 'Cancelled',
      delivered: 'Delivered',
    };
    return UI ? UI.badge(status) : '<span class="badge">' + esc(labels[status] || status) + '</span>';
  }

  var PROOF_LABELS = {
    submitted: 'Waiting for staff verification',
    verified: 'Payment verified',
    rejected: 'Proof rejected',
  };

  function paymentBadge(order) {
    return UI ? UI.paymentBadge(order) : badge(order.payment_status || 'unpaid');
  }

  function methodLabel(method) {
    return UI ? UI.methodLabel(method) : method;
  }

  function showNotice(message, type) {
    notice.textContent = message;
    notice.className = 'notice ' + (type === 'error' ? 'notice-error' : '');
    notice.classList.remove('hidden');
  }

  function paintCartCount() {
    if (cartCount) cartCount.textContent = String(Cart.count());
  }

  /* ---------- queued offline orders ---------- */

  function renderQueued() {
    var list = Cart.queue();
    if (!list.length) {
      queuedBox.innerHTML = '';
      return;
    }
    queuedBox.innerHTML =
      '<div class="card"><div class="card-head"><h3>Waiting on this device (' + list.length + ')</h3>' +
      '<div class="spacer"></div><button class="btn primary small" type="button" id="sync-now">Send now</button></div>' +
      '<div class="card-body">' +
      list
        .map(function (entry) {
          var body = entry.body || {};
          var itemCount = (body.items || []).reduce(function (sum, item) { return sum + Number(item.quantity || 0); }, 0);
          return (
            '<div class="stat-line"><span>Order with ' + itemCount + ' item(s) · ' +
            esc(body.delivery_city || '') + ' · ' + esc(methodLabel(body.payment_method)) + '</span>' +
            badge('unpaid') + '</div>'
          );
        })
        .join('') +
      '<p class="muted small">These orders are saved in this browser. They are sent to the pharmacy automatically when the internet returns. The same reference is reused, so an order is never sent twice.</p>' +
      '</div></div>';
    var btn = document.getElementById('sync-now');
    if (btn) {
      btn.addEventListener('click', async function () {
        btn.disabled = true;
        btn.textContent = 'Sending…';
        if (!navigator.onLine) {
          btn.disabled = false;
          btn.textContent = 'Send now';
          showNotice('There is no internet connection yet.', 'error');
          return;
        }
        await Cart.syncQueue();
        renderQueued();
        loadOrders();
      });
    }
  }

  /* ---------- orders list ---------- */

  function orderHtml(order) {
    var items = (order.items || [])
      .map(function (item) {
        return (
          '<tr><td>' + esc(item.medicine_name) + '</td>' +
          '<td class="nowrap">' + money(item.unit_price) + ' ETB</td>' +
          '<td class="nowrap">' + item.quantity + '</td>' +
          '<td class="nowrap text-right">' + money(item.subtotal) + ' ETB</td></tr>'
        );
      })
      .join('');

    var canPay =
      order.payment_method === 'online' &&
      order.payment_status !== 'paid' &&
      ['pending', 'approved'].indexOf(order.status) !== -1;
    var canCancel =
      order.status === 'pending' && ['unpaid', 'failed'].indexOf(order.payment_status) !== -1;

    var actions = '';
    if (canPay) actions += '<button class="btn primary small" type="button" data-pay="' + order.id + '">Pay now</button>';
    if (canCancel) actions += '<button class="btn danger small" type="button" data-cancel="' + order.id + '">Cancel order</button>';

    var bankBlock = '';
    if (order.payment_method === 'bank_transfer') {
      var b = bankInfo || {};
      var proofLine = '';
      if (order.proof_status) {
        proofLine =
          '<div class="small" style="margin-top:6px;">Upload: ' +
          esc(order.proof_original_name || 'proof file') +
          (order.proof_has_file && order.proof_id
            ? ' · <a href="/api/customer/orders/' + order.id + '/payment-proofs/' + order.proof_id + '/file" target="_blank" rel="noopener">View file</a>'
            : '') +
          '<br>Status: <strong>' + esc(PROOF_LABELS[order.proof_status] || order.proof_status) + '</strong>' +
          (order.proof_reference ? ' · ref ' + esc(order.proof_reference) : '') +
          (order.proof_note ? '<br><span class="muted">Staff note: ' + esc(order.proof_note) + '</span>' : '') +
          '</div>';
      }
      if (order.payment_status === 'paid') {
        bankBlock = '<div class="notice" style="margin-top:8px;">Bank transfer verified. Thank you.</div>' + proofLine;
      } else if (order.payment_status === 'pending_verification' && order.proof_status === 'submitted') {
        bankBlock =
          '<div class="notice" style="margin-top:8px;">Payment proof received. Waiting for pharmacy verification.</div>' + proofLine;
      } else if (['cancelled', 'rejected'].indexOf(order.status) === -1) {
        bankBlock =
          '<div class="notice" style="margin-top:8px;"><strong>Pharmacy bank account:</strong><br>' + UI.bankAccountHtml(b) + '</div>' +
          '<div class="field" style="margin-top:8px;"><label for="proof-ref-' + order.id + '">Bank reference *</label>' +
          '<input class="input" id="proof-ref-' + order.id + '" maxlength="100" placeholder="Reference on the bank receipt"></div>' +
          '<div class="form-grid">' +
          '<div class="field"><label for="proof-amt-' + order.id + '">Amount transferred (ETB)</label>' +
          '<input class="input" id="proof-amt-' + order.id + '" type="number" min="0" step="0.01" value="' + money(order.total) + '"></div>' +
          '<div class="field"><label for="proof-file-' + order.id + '">Receipt file (JPG, PNG or PDF, max 5 MB) *</label>' +
          '<input class="input" id="proof-file-' + order.id + '" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"></div>' +
          '</div>' +
          '<div class="btn-row" style="margin-top:6px;"><button class="btn primary small" type="button" data-proof="' + order.id + '">Upload Payment Receipt</button></div>' +
          proofLine;
      } else if (proofLine) {
        bankBlock = proofLine;
      }
    }

    return (
      '<div class="order-card" data-order="' + order.id + '">' +
      '<div class="order-head">' +
      '<div><strong>' + esc(order.order_no) + '</strong><div class="small muted">' + esc(UI ? UI.formatDate(order.created_at, true) : order.created_at) + '</div></div>' +
      '<div class="spacer"></div>' +
      '<span class="small muted">Order status:</span> ' + (UI && UI.customerStatusBadge ? UI.customerStatusBadge(order) : statusBadge(order.status)) +
      ' <span class="small muted">Payment:</span> ' + paymentBadge(order) +
      ' <span class="small muted">' + esc(methodLabel(order.payment_method)) + '</span>' +
      (order.fulfillment === 'pickup' ? ' <span class="badge">Pickup</span>' : '') +
      '</div>' +
      (UI && UI.orderTracker ? UI.orderTracker(order) : '') +
      '<div class="table-wrap"><table class="data compact"><thead><tr><th>Medicine</th><th>Unit price</th><th>Qty</th><th class="text-right">Subtotal</th></tr></thead>' +
      '<tbody>' + items + '</tbody></table></div>' +
      '<div class="order-meta">' +
      '<div><div class="small muted">Delivery address</div>' +
      '<div>' + esc(order.delivery_name) + ' · ' + esc(order.delivery_phone) + '<br>' +
      esc(order.delivery_city) + ', ' + esc(order.delivery_area) + '<br>' + esc(order.delivery_address) + '</div></div>' +
      (order.delivery_note ? '<div class="small muted" style="margin-top:4px;">Delivery note: ' + esc(order.delivery_note) + '</div>' : '') +
      (order.delivery_courier_name ? '<div class="small" style="margin-top:4px;">Courier: ' + esc(order.delivery_courier_name) + (order.delivery_courier_phone ? ' · ' + esc(order.delivery_courier_phone) : '') + '</div>' : '') +
      '<div class="order-total"><div class="stat-line"><span>Subtotal</span><strong>' + money(order.subtotal) + ' ETB</strong></div>' +
      '<div class="stat-line"><span>Delivery fee</span><strong>' + (Number(order.delivery_fee) > 0 ? money(order.delivery_fee) + ' ETB' : 'Free') + '</strong></div>' +
      '<div class="stat-line total-line"><span>Grand total</span><strong>' + money(order.total) + ' ETB</strong></div>' +
      (Number(order.vat_amount) > 0 ? '<div class="small muted">Includes VAT ' + money(order.vat_amount) + ' ETB</div>' : '') +
      '</div></div>' +
      (actions ? '<div class="btn-row" style="margin-top:10px;">' + actions + '</div>' : '') +
      bankBlock +
      '</div>'
    );
  }

  function renderOrders(orders, offline) {
    if (!orders.length) {
      box.innerHTML =
        (offline ? '<p class="muted">You are offline. No saved orders on this device.</p>' : '') +
        '<p class="muted">You have no orders yet. <a href="/customer-dashboard.html">Go to the medicine gallery</a> to place an order.</p>';
      summary.textContent = '';
      return;
    }
    box.innerHTML =
      (offline ? '<p class="muted small">Showing saved orders. New changes appear when the internet returns.</p>' : '') +
      orders.map(orderHtml).join('');
    summary.textContent = orders.length + ' order(s)';
  }

  async function loadOrders() {
    paintCartCount();
    if (!navigator.onLine) {
      var cached = Cart.ordersCache();
      renderOrders((cached && cached.data) || [], true);
      return;
    }
    try {
      var res = await fetch('/api/customer/orders?limit=50', { credentials: 'same-origin' });
      if (res.status === 401) {
        window.location.replace('/customer-signin.html');
        return;
      }
      if (!res.ok) throw new Error('orders');
      var body = await res.json();
      var list = body.data || [];
      Cart.saveOrdersCache({ data: list, at: new Date().toISOString() });
      renderOrders(list, false);
    } catch (err) {
      var saved = Cart.ordersCache();
      renderOrders((saved && saved.data) || [], true);
    }
  }

  if (box) {
    box.addEventListener('click', async function (event) {
      var btn = event.target.closest('button');
      if (!btn || busy) return;
      var payId = btn.getAttribute('data-pay');
      var cancelId = btn.getAttribute('data-cancel');
      var proofId = btn.getAttribute('data-proof');

      if (proofId) {
        var refInput = document.getElementById('proof-ref-' + proofId);
        var amtInput = document.getElementById('proof-amt-' + proofId);
        var fileInput = document.getElementById('proof-file-' + proofId);
        var bankRef = refInput ? refInput.value.trim() : '';
        var file = fileInput && fileInput.files && fileInput.files[0];
        if (bankRef.length < 3) {
          showNotice('Enter the bank reference from your transfer.', 'error');
          return;
        }
        if (!file) {
          showNotice('Choose the receipt file (JPG, PNG or PDF).', 'error');
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          showNotice('The proof file must be 5 MB or smaller.', 'error');
          return;
        }
        if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) {
          showNotice('Upload a JPG, PNG, WEBP or PDF file.', 'error');
          return;
        }
        busy = true;
        btn.disabled = true;
        btn.textContent = 'Submitting…';
        try {
          var proofQuery = new URLSearchParams({ bank_reference: bankRef, filename: file.name });
          if (amtInput && amtInput.value !== '') proofQuery.set('amount', amtInput.value);
          /* The file is the raw request body. The server checks the file bytes. */
          var pRes = await fetch('/api/customer/orders/' + proofId + '/payment-proof?' + proofQuery.toString(), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            body: file,
          });
          var pBody = await pRes.json().catch(function () { return null; });
          if (!pRes.ok) {
            var pDetail = pBody && pBody.errors && pBody.errors[0] && pBody.errors[0].message;
            showNotice(pDetail || (pBody && pBody.message) || 'The proof could not be submitted.', 'error');
          } else {
            showNotice('Payment proof submitted. Staff will verify it.', 'ok');
          }
        } catch (err) {
          showNotice('The server did not answer. Check your internet connection.', 'error');
        }
        busy = false;
        loadOrders();
        return;
      }

      if (payId) {
        busy = true;
        btn.disabled = true;
        btn.textContent = 'Starting payment…';
        try {
          var res = await fetch('/api/customer/orders/' + payId + '/pay', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
          });
          var body = await res.json().catch(function () { return null; });
          if (res.ok && body && body.data && body.data.checkout_url) {
            window.location.href = body.data.checkout_url;
            return;
          }
          showNotice((body && body.message) || 'Payment could not start.', 'error');
        } catch (err) {
          showNotice('The server did not answer. Check your internet connection.', 'error');
        }
        busy = false;
        btn.disabled = false;
        btn.textContent = 'Pay now';
        return;
      }

      if (cancelId) {
        if (!window.confirm('Cancel this order?')) return;
        busy = true;
        try {
          var cRes = await fetch('/api/customer/orders/' + cancelId + '/cancel', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
          });
          var cBody = await cRes.json().catch(function () { return null; });
          if (!cRes.ok) showNotice((cBody && cBody.message) || 'The order could not be cancelled.', 'error');
          else showNotice('Order cancelled.', 'ok');
        } catch (err) {
          showNotice('The server did not answer. Check your internet connection.', 'error');
        }
        busy = false;
        loadOrders();
      }
    });
  }

  window.addEventListener('biftu-queue', renderQueued);
  window.addEventListener('biftu-synced', function () {
    renderQueued();
    loadOrders();
  });

  var logoutButton = document.getElementById('logout-btn');
  if (logoutButton) {
    logoutButton.addEventListener('click', async function () {
      try {
        await fetch('/api/customer/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) { /* continue */ }
      window.location.replace('/customer-signin.html');
    });
  }

  /* ---------- start ---------- */

  async function boot() {
    renderQueued();
    paintCartCount();

    if (params.get('queued') === '1') {
      showNotice('You are offline or the connection dropped. Your order is saved on this device and will be sent when the internet returns.', 'ok');
    }
    var placedId = params.get('placed');
    var placedPaidFailed = params.get('pay') === 'failed';
    if (placedId) {
      if (placedPaidFailed) {
        showNotice('Order submitted, but the online payment did not start. Open the order below and press Pay now, or pay at pickup.', 'error');
      } else {
        showNotice('Order submitted successfully. The pharmacy will review it and contact you.', 'ok');
      }
    }

    var verifyId = params.get('verify');
    if (verifyId && navigator.onLine) {
      try {
        var vRes = await fetch('/api/customer/orders/' + verifyId + '/verify-payment', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
        });
        var vBody = await vRes.json().catch(function () { return null; });
        if (vRes.ok && vBody && vBody.paid) showNotice('Payment received. Thank you.', 'ok');
        else if (vRes.ok) showNotice('Payment is not confirmed yet. If you paid, wait a moment and reload this page.', 'error');
      } catch (err) {
        showNotice('The payment could not be checked yet. Reload when the internet returns.', 'error');
      }
    }

    if (navigator.onLine) {
      try {
        var cfgRes = await fetch('/api/customer/orders/payment-config', { credentials: 'same-origin' });
        if (cfgRes.ok) {
          var cfgBody = await cfgRes.json();
          bankInfo = cfgBody && cfgBody.data && cfgBody.data.bank ? cfgBody.data.bank : null;
        }
      } catch (err) { /* bank details stay empty; the order page still shows */ }
      await Cart.syncQueue();
      renderQueued();
      if (params.toString()) {
        window.history.replaceState({}, '', '/my-orders.html');
      }
    }
    await loadOrders();

    /* Show the order number in the confirmation after a successful submit. */
    if (placedId && !placedPaidFailed && navigator.onLine) {
      try {
        var oRes = await fetch('/api/customer/orders/' + encodeURIComponent(placedId), { credentials: 'same-origin' });
        if (oRes.ok) {
          var oBody = await oRes.json();
          var placed = oBody && oBody.data;
          if (placed && placed.order_no) {
            var proofLine =
              placed.payment_status === 'pending_verification'
                ? ' Your payment proof was received and is waiting for pharmacy verification.'
                : '';
            showNotice(
              'Order submitted successfully. Order number: ' + placed.order_no + '.' + proofLine + ' The pharmacy will review it and contact you.',
              'ok'
            );
          }
        }
      } catch (err) { /* the order list still shows the order */ }
    }
  }

  boot();
})();
