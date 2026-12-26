(function () {
  var Cart = window.BiftuCart;
  var UI = window.BiftuUI;
  var box = document.getElementById('cart-box');
  var summary = document.getElementById('cart-summary');
  var totalsBox = document.getElementById('totals');
  var placeBtn = document.getElementById('place-btn');
  var errorBox = document.getElementById('checkout-error');
  var payInfo = document.getElementById('pay-info');
  var onlineRadio = document.getElementById('pay-online');
  var bankRadio = document.getElementById('pay-bank');
  var pickupRadio = document.getElementById('pay-pickup');
  var bankDetailsBox = document.getElementById('bank-details');
  var proofBox = document.getElementById('bank-proof-fields');
  var proofRef = document.getElementById('bp-reference');
  var proofAmt = document.getElementById('bp-amount');
  var proofFile = document.getElementById('bp-file');
  var bankConfig = null;
  var deliveryConfig = null;
  var fields = {
    name: document.getElementById('co-name'),
    phone: document.getElementById('co-phone'),
    city: document.getElementById('co-city'),
    area: document.getElementById('co-area'),
    address: document.getElementById('co-address'),
    note: document.getElementById('co-note'),
  };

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

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  function hideError() {
    errorBox.classList.add('hidden');
  }

  /* ---------- delivery fee from owner settings ---------- */

  /* The same rule as the server: delivery must be on; an order at or above
     the free delivery amount pays no fee; otherwise the standard fee applies. */
  function quote(subtotal) {
    if (!deliveryConfig) return null;
    if (!deliveryConfig.enabled) return { fee: 0, free: true };
    var freeAbove = deliveryConfig.free_above === null || deliveryConfig.free_above === undefined
      ? null
      : Number(deliveryConfig.free_above);
    if (freeAbove !== null && freeAbove > 0 && subtotal >= freeAbove) return { fee: 0, free: true };
    var fee = Number(deliveryConfig.fee) || 0;
    return { fee: fee, free: fee <= 0 };
  }

  function grandTotal() {
    var subtotal = Cart.total();
    var q = quote(subtotal);
    if (!q) return null;
    return Number((subtotal + q.fee).toFixed(2));
  }

  /* ---------- cart table ---------- */

  function renderCart() {
    var items = Cart.items();
    if (!items.length) {
      box.innerHTML =
        '<p class="muted">Your cart is empty. <a href="/customer-dashboard.html">Go to the medicine gallery</a> to add medicines.</p>';
      summary.textContent = '';
      totalsBox.innerHTML = '';
      placeBtn.disabled = true;
      return;
    }

    var rows = items
      .map(function (item) {
        return (
          '<tr data-item="' + item.id + '">' +
          '<td class="cart-med"><div class="cart-med-name">' + esc(item.name) + '</div>' +
          '<div class="small muted">' + esc([item.generic_name, item.strength, item.dosage_form].filter(Boolean).join(' · ')) + '</div></td>' +
          '<td class="nowrap">' + money(item.selling_price) + ' ETB</td>' +
          '<td><div class="qty-controls">' +
          '<button class="btn secondary small" type="button" data-minus="' + item.id + '" aria-label="Remove one">−</button>' +
          '<span class="qty-value">' + item.quantity + '</span>' +
          '<button class="btn secondary small" type="button" data-plus="' + item.id + '" aria-label="Add one"' +
          (Number(item.quantity) >= Number(item.stock_quantity) ? ' disabled' : '') + '>+</button>' +
          '</div></td>' +
          '<td class="nowrap text-right">' + money(Number(item.selling_price) * Number(item.quantity)) + ' ETB</td>' +
          '<td><button class="btn ghost small" type="button" data-remove="' + item.id + '">Remove</button></td>' +
          '</tr>'
        );
      })
      .join('');

    box.innerHTML =
      '<div class="table-wrap"><table class="data compact"><thead><tr>' +
      '<th>Medicine</th><th>Unit price</th><th>Quantity</th><th class="text-right">Line total</th><th></th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';

    var subtotal = Cart.total();
    summary.textContent = Cart.count() + ' item(s)';
    var q = quote(subtotal);
    var feeText;
    var totalText;
    var minNote = '';
    if (!q) {
      feeText = 'Calculated by the pharmacy on submit';
      totalText = money(subtotal) + ' ETB + delivery';
    } else {
      feeText = q.free ? 'Free' : money(q.fee) + ' ETB';
      totalText = money(subtotal + q.fee) + ' ETB';
    }
    var belowMin = false;
    if (deliveryConfig && Number(deliveryConfig.min_order_amount) > 0 && subtotal < Number(deliveryConfig.min_order_amount)) {
      belowMin = true;
      minNote = '<div class="notice notice-error small" style="margin-top:8px;">Minimum order amount is ' +
        money(deliveryConfig.min_order_amount) + ' ETB. Add more medicines to continue.</div>';
    }
    if (deliveryConfig && !deliveryConfig.enabled) {
      minNote += '<div class="notice small" style="margin-top:8px;">Delivery is disabled. Orders are pickup only: choose pay at pickup.</div>';
    }
    totalsBox.innerHTML =
      '<div class="stat-line"><span>Subtotal</span><strong>' + money(subtotal) + ' ETB</strong></div>' +
      '<div class="stat-line"><span>Delivery fee</span><strong>' + feeText + '</strong></div>' +
      '<div class="stat-line total-line"><span>Grand total</span><strong>' + totalText + '</strong></div>' +
      (q && !q.free && deliveryConfig && Number(deliveryConfig.free_above) > 0
        ? '<div class="small muted">Free delivery for orders of ' + money(deliveryConfig.free_above) + ' ETB or more.</div>'
        : '') +
      minNote;
    placeBtn.disabled = belowMin;
  }

  if (box) {
    box.addEventListener('click', function (event) {
      var btn = event.target.closest('button');
      if (!btn) return;
      var id = btn.getAttribute('data-plus') || btn.getAttribute('data-minus') || btn.getAttribute('data-remove');
      if (!id) return;
      if (btn.hasAttribute('data-remove')) {
        Cart.remove(id);
      } else if (btn.hasAttribute('data-plus')) {
        var item = Cart.items().find(function (i) { return Number(i.id) === Number(id); });
        if (item && Number(item.quantity) < Number(item.stock_quantity)) Cart.setQty(id, Number(item.quantity) + 1);
      } else {
        var current = Cart.items().find(function (i) { return Number(i.id) === Number(id); });
        if (current) Cart.setQty(id, Number(current.quantity) - 1);
      }
      renderCart();
    });
  }

  window.addEventListener('biftu-cart', renderCart);

  /* ---------- profile prefill ---------- */

  function prefill(profile) {
    if (!profile) return;
    if (fields.name && !fields.name.value) fields.name.value = profile.full_name || '';
    if (fields.phone && !fields.phone.value) fields.phone.value = profile.phone || '';
    if (fields.address && !fields.address.value && profile.address) fields.address.value = profile.address;
  }

  async function loadProfile() {
    prefill(Cart.profile());
    try {
      var res = await fetch('/api/customer/auth/me', { credentials: 'same-origin' });
      if (res.status === 401) {
        window.location.replace('/customer-signin.html');
        return;
      }
      if (!res.ok) return;
      var body = await res.json();
      Cart.saveProfile(body.customer || null);
      prefill(body.customer);
    } catch (err) {
      /* Offline: the saved profile is enough to fill the form. */
    }
  }

  /* ---------- payment options ---------- */

  function showBankDetails() {
    if (!bankDetailsBox) return;
    if (!bankRadio || !bankRadio.checked) {
      bankDetailsBox.classList.add('hidden');
      if (proofBox) proofBox.classList.add('hidden');
      return;
    }
    var b = bankConfig || {};
    if (!b.configured) {
      bankDetailsBox.innerHTML = 'Bank transfer is not set up yet. Choose another payment method or contact the pharmacy.';
    } else {
      bankDetailsBox.innerHTML =
        '<strong>Transfer to this account:</strong><br>' +
        UI.bankAccountHtml(b) +
        '<br><span class="small muted">After you transfer, enter the bank reference and upload your receipt below to send the proof with your order, or upload it later on the My Orders page.</span>';
    }
    bankDetailsBox.classList.remove('hidden');
    if (proofBox) proofBox.classList.remove('hidden');
    if (proofAmt && !proofAmt.value) {
      var gt = grandTotal();
      if (gt !== null) proofAmt.value = gt.toFixed(2);
    }
  }

  if (bankRadio) bankRadio.addEventListener('change', showBankDetails);
  if (pickupRadio) pickupRadio.addEventListener('change', showBankDetails);
  if (onlineRadio) onlineRadio.addEventListener('change', showBankDetails);

  async function loadPaymentConfig() {
    try {
      var res = await fetch('/api/customer/orders/payment-config', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('config');
      var body = await res.json();
      var cfg = body.data || {};
      bankConfig = cfg.bank || null;
      deliveryConfig = cfg.delivery || null;
      var deliveryOn = Boolean(deliveryConfig && deliveryConfig.enabled);
      var onlineOn = Boolean(cfg.configured) && deliveryOn;
      var bankOn = Boolean(bankConfig && bankConfig.configured) && deliveryOn;
      onlineRadio.disabled = !onlineOn;
      if (bankRadio) bankRadio.disabled = !bankOn;
      payInfo.classList.add('hidden');
      if (!deliveryOn) {
        pickupRadio.checked = true;
        payInfo.textContent = 'Delivery is disabled. Orders are pickup only: choose pay at pickup.';
        payInfo.classList.remove('hidden');
      } else if (!cfg.configured && !bankOn) {
        pickupRadio.checked = true;
        payInfo.textContent =
          'Online payment is not set up yet. Pay at pickup / on delivery, or contact the pharmacy.';
        payInfo.classList.remove('hidden');
      } else if (cfg.configured && cfg.mode === 'test') {
        payInfo.textContent =
          'Payment is in test mode. No real money moves until the pharmacy connects its live payment account.';
        payInfo.classList.remove('hidden');
      }
      if (onlineRadio.checked && onlineRadio.disabled) pickupRadio.checked = true;
      if (bankRadio && bankRadio.checked && bankRadio.disabled) pickupRadio.checked = true;
    } catch (err) {
      /* Offline: only the pay-at-pickup choice is sure to work. The server
         calculates the real delivery fee when the order arrives. */
      onlineRadio.disabled = true;
      if (bankRadio) bankRadio.disabled = true;
      pickupRadio.checked = true;
      deliveryConfig = null;
    }
    showBankDetails();
    renderCart();
  }

  /* ---------- place order ---------- */

  var submitting = false;
  var reference = Cart.newReference();

  function readFileBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || '');
        var comma = text.indexOf(',');
        resolve(comma >= 0 ? text.slice(comma + 1) : text);
      };
      reader.onerror = function () {
        reject(new Error('The file could not be read.'));
      };
      reader.readAsDataURL(file);
    });
  }

  async function buildPayload() {
    hideError();
    var items = Cart.items();
    if (!items.length) {
      showError('Your cart is empty.');
      return null;
    }
    var delivery = {
      delivery_name: fields.name.value.trim(),
      delivery_phone: fields.phone.value.trim(),
      delivery_city: fields.city.value.trim(),
      delivery_area: fields.area.value.trim(),
      delivery_address: fields.address.value.trim(),
      delivery_note: fields.note.value.trim(),
    };
    if (delivery.delivery_name.length < 2) return showError('Enter the receiver full name.'), null;
    if (delivery.delivery_phone.replace(/\D/g, '').length < 7) return showError('Enter a valid delivery phone number.'), null;
    if (delivery.delivery_city.length < 2) return showError('Enter the city or town.'), null;
    if (delivery.delivery_area.length < 2) return showError('Enter the area, sub-city or woreda.'), null;
    if (delivery.delivery_address.length < 5) return showError('Enter the address detail: kebele, street, house number or landmark.'), null;

    var method = 'pickup';
    if (onlineRadio.checked && !onlineRadio.disabled) method = 'online';
    else if (bankRadio && bankRadio.checked && !bankRadio.disabled) method = 'bank_transfer';

    var payload = {
      items: items.map(function (item) {
        return { medicine_id: item.id, quantity: item.quantity };
      }),
      payment_method: method,
      client_reference: reference,
      delivery_name: delivery.delivery_name,
      delivery_phone: delivery.delivery_phone,
      delivery_city: delivery.delivery_city,
      delivery_area: delivery.delivery_area,
      delivery_address: delivery.delivery_address,
      delivery_note: delivery.delivery_note || undefined,
    };

    /* Bank transfer: the proof is optional at checkout. If a file is chosen,
       the reference is required and the proof travels with the order. */
    if (method === 'bank_transfer') {
      var ref = proofRef ? proofRef.value.trim() : '';
      var amtRaw = proofAmt ? proofAmt.value.trim() : '';
      var file = proofFile && proofFile.files && proofFile.files[0];
      if (file) {
        if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) {
          showError('Upload a JPG, JPEG, PNG, WEBP or PDF file.');
          return null;
        }
        if (file.size > 5 * 1024 * 1024) {
          showError('The proof file must be 5 MB or smaller.');
          return null;
        }
        if (ref.length < 3) {
          showError('Enter the bank reference from your transfer.');
          return null;
        }
        var amount = 0;
        if (amtRaw !== '') {
          amount = Number(amtRaw);
          if (!Number.isFinite(amount) || amount < 0) {
            showError('The transferred amount must be 0 or more.');
            return null;
          }
        }
        var base64;
        try {
          base64 = await readFileBase64(file);
        } catch (err) {
          showError('The receipt file could not be read. Choose it again.');
          return null;
        }
        payload.bank_reference = ref;
        payload.proof_amount = amount;
        payload.proof_filename = file.name;
        payload.proof_file = base64;
      } else if (ref.length >= 3) {
        showError('Choose the receipt file (JPG, JPEG, PNG or PDF).');
        return null;
      }
    }

    return payload;
  }

  function queueOrder(payload) {
    Cart.enqueue({ reference: payload.client_reference, body: payload, queued_at: new Date().toISOString() });
    Cart.clear();
    window.location.replace('/my-orders.html?queued=1');
  }

  async function placeOrder() {
    if (submitting) return;
    var payload = await buildPayload();
    if (!payload) return;
    submitting = true;
    placeBtn.disabled = true;
    placeBtn.textContent = 'Submitting order…';

    if (!navigator.onLine) {
      if (payload.proof_file) {
        showError('A payment proof needs an internet connection. Submit the order online, or remove the file and upload it later from My Orders.');
        submitting = false;
        placeBtn.disabled = false;
        placeBtn.textContent = 'Submit Order';
        return;
      }
      queueOrder(payload);
      return;
    }

    try {
      var res = await fetch('/api/customer/orders', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      var body = await res.json().catch(function () { return null; });
      if (res.status === 401) {
        window.location.replace('/customer-signin.html');
        return;
      }
      if (!res.ok) {
        var detail = body && body.errors && body.errors[0] && body.errors[0].message;
        showError((detail || (body && body.message) || 'The order was not accepted. Check the form and try again.'));
        submitting = false;
        placeBtn.disabled = false;
        placeBtn.textContent = 'Submit Order';
        return;
      }

      var order = body.data;
      Cart.clear();

      if (payload.payment_method === 'online') {
        placeBtn.textContent = 'Starting payment…';
        var payRes = await fetch('/api/customer/orders/' + order.id + '/pay', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
        });
        var payBody = await payRes.json().catch(function () { return null; });
        var url = payBody && payBody.data && payBody.data.checkout_url;
        if (payRes.ok && url) {
          window.location.href = url;
          return;
        }
        window.location.replace('/my-orders.html?placed=' + order.id + '&pay=failed');
        return;
      }
      window.location.replace('/my-orders.html?placed=' + order.id);
    } catch (err) {
      /* The connection dropped during the request. Save it on this device;
         the same client_reference stops a duplicate if the first one arrived. */
      queueOrder(payload);
    }
  }

  if (placeBtn) placeBtn.addEventListener('click', placeOrder);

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

  renderCart();
  loadProfile();
  loadPaymentConfig();
})();
