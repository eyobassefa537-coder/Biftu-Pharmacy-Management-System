(function () {
  var Cart = window.BiftuCart;
  var UI = window.BiftuUI;

  var profileBox = document.getElementById('profile');
  var logoutButton = document.getElementById('logout-btn');
  var profileBtn = document.getElementById('profile-btn');
  var galleryBox = document.getElementById('med-gallery');
  var searchInput = document.getElementById('med-search');
  var categoryFilter = document.getElementById('category-filter');
  var cartCount = document.getElementById('cart-count');
  var cartFabTotal = document.getElementById('cart-fab-total');
  var gallerySummary = document.getElementById('gallery-cart-summary');
  var chipName = document.getElementById('chip-name');
  var chipAvatar = document.querySelector('.customer-avatar');

  var cartPopup = document.getElementById('cart-popup');
  var ordersPopup = document.getElementById('orders-popup');
  var profilePopup = document.getElementById('profile-popup');
  var cartSheetBody = cartPopup ? cartPopup.querySelector('.cust-sheet-body') : null;

  /* Cart and checkout elements (inside the cart popup). */
  var box = document.getElementById('cart-box');
  var summary = document.getElementById('cart-summary');
  var totalsBox = document.getElementById('totals');
  var checkoutSummary = document.getElementById('checkout-summary');
  var proceedBtn = document.getElementById('proceed-checkout-btn');
  var placeBtn = document.getElementById('place-btn');
  var errorBox = document.getElementById('checkout-error');
  var payInfo = document.getElementById('pay-info');
  var onlineRadio = document.getElementById('pay-online');
  var bankRadio = document.getElementById('pay-bank');
  var pickupRadio = document.getElementById('pay-pickup');
  var deliveryRadio = document.getElementById('fulfill-delivery');
  var pickupFulfillRadio = document.getElementById('fulfill-pickup');
  var pickupInfo = document.getElementById('pickup-info');
  var fulfillmentHint = document.getElementById('fulfillment-hint');
  var bankDetailsBox = document.getElementById('bank-details');
  var proofBox = document.getElementById('bank-proof-fields');
  var proofRef = document.getElementById('bp-reference');
  var proofAmt = document.getElementById('bp-amount');
  var proofDesc = document.getElementById('bp-description');
  var proofFile = document.getElementById('bp-file');
  var proofFileName = document.getElementById('bp-file-name');
  var proofPreview = document.getElementById('bp-preview');
  var proofReplaceBtn = document.getElementById('bp-replace-btn');
  var fields = {
    name: document.getElementById('co-name'),
    phone: document.getElementById('co-phone'),
    city: document.getElementById('co-city'),
    area: document.getElementById('co-area'),
    address: document.getElementById('co-address'),
    note: document.getElementById('co-note'),
  };

  /* Orders elements (inside the orders popup). */
  var ordersBox = document.getElementById('orders-box');
  var ordersSummary = document.getElementById('orders-summary');
  var ordersNotice = document.getElementById('notice');
  var queuedBox = document.getElementById('queued-box');
  var ordersRefresh = document.getElementById('orders-refresh');

  /* Notifications elements. */
  var notifBtn = document.getElementById('notif-btn');
  var notifCount = document.getElementById('notif-count');
  var notifPopup = document.getElementById('notif-popup');
  var notifList = document.getElementById('notif-list');
  var notifLoaded = false;
  var lastUnread = 0;

  var bankConfig = null;
  var deliveryConfig = null;
  var vatConfig = { registered: false, rate: 0 };
  var pharmacyConfig = { name: 'Biftu Pharmacy', address: '', phone: '', email: '', logo_path: '', tin: '', vat_number: '' };
  var ordersBusy = false;
  var submitting = false;
  var reference = Cart.newReference();
  var amountTouched = false;
  var previewUrl = null;
  var catalog = [];
  var viewList = [];
  var catalogLoaded = false;
  var activeCategory = '';
  var searchText = '';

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

  function toast(message, type) {
    if (UI) UI.toast(message, type);
  }

  /* ---------- popups ---------- */

  var popups = [cartPopup, ordersPopup, profilePopup, notifPopup].filter(Boolean);

  function openPopup(popup) {
    if (!popup) return;
    popups.forEach(function (p) {
      if (p !== popup) p.classList.add('hidden');
    });
    popup.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closePopup(popup) {
    if (popup) popup.classList.add('hidden');
    var anyOpen = popups.some(function (p) {
      return !p.classList.contains('hidden');
    });
    if (!anyOpen) document.body.style.overflow = '';
  }

  function openCartPopup(focusCheckout) {
    openPopup(cartPopup);
    renderCart();
    showBankDetails();
    paintPayInfo();
    if (cartSheetBody) {
      if (focusCheckout) {
        window.setTimeout(function () {
          var checkout = document.getElementById('checkout');
          if (checkout && checkout.scrollIntoView) checkout.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 30);
      } else {
        cartSheetBody.scrollTop = 0;
      }
    }
  }

  function openOrdersPopup() {
    openPopup(ordersPopup);
    loadOrders();
    loadNotifications();
  }

  function openProfilePopup() {
    openPopup(profilePopup);
    loadProfile();
  }

  /* ---------- customer notifications ---------- */

  function paintNotifBadge(unread) {
    if (!notifCount) return;
    if (unread > 0) {
      notifCount.textContent = String(unread);
      notifCount.classList.remove('hidden');
    } else {
      notifCount.textContent = '0';
      notifCount.classList.add('hidden');
    }
  }

  function notifHtml(n) {
    return (
      '<div class="notif-item' + (Number(n.is_read) ? '' : ' unread') + '">' +
      '<div class="notif-item-title">' + esc(n.title) + '</div>' +
      '<div class="small muted">' + esc(UI ? UI.formatDate(n.created_at, true) : n.created_at) + '</div>' +
      '<div class="notif-item-msg">' + esc(n.message || '') + '</div>' +
      '</div>'
    );
  }

  async function loadNotifications(announce) {
    if (!notifBtn || !navigator.onLine) return;
    try {
      var res = await fetch('/api/customer/notifications', { credentials: 'same-origin' });
      if (!res.ok) return;
      var body = await res.json();
      var list = body.data || [];
      var unread = Number(body.unread) || 0;
      paintNotifBadge(unread);
      if (notifList) {
        notifList.innerHTML = list.length
          ? list.map(notifHtml).join('')
          : '<div class="empty-cart"><p class="muted">No notifications yet.</p></div>';
      }
      /* A new update arrives while the page is open: tell the customer and
         refresh the order list so the payment status is current. */
      if (announce !== false && notifLoaded && unread > lastUnread && list.length) {
        toast(list[0].title, 'info');
        loadOrders();
      }
      lastUnread = unread;
      notifLoaded = true;
    } catch (err) {
      /* Offline: the last view stays. */
    }
  }

  async function openNotifPopup() {
    openPopup(notifPopup);
    await loadNotifications(false);
    if (navigator.onLine) {
      try {
        await fetch('/api/customer/notifications', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        /* The list still shows; the next open marks them read again. */
      }
      lastUnread = 0;
      paintNotifBadge(0);
      if (notifList) {
        Array.prototype.forEach.call(notifList.querySelectorAll('.notif-item.unread'), function (el) {
          el.classList.remove('unread');
        });
      }
    }
  }

  popups.forEach(function (popup) {
    popup.addEventListener('click', function (event) {
      if (event.target === popup) closePopup(popup);
    });
    Array.prototype.forEach.call(popup.querySelectorAll('[data-close-popup]'), function (btn) {
      btn.addEventListener('click', function () {
        closePopup(popup);
      });
    });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (ordersPopup && !ordersPopup.classList.contains('hidden')) closePopup(ordersPopup);
    else if (profilePopup && !profilePopup.classList.contains('hidden')) closePopup(profilePopup);
    else if (notifPopup && !notifPopup.classList.contains('hidden')) closePopup(notifPopup);
    else if (cartPopup && !cartPopup.classList.contains('hidden')) closePopup(cartPopup);
  });

  /* ---------- profile (separate popup, not on the main dashboard) ---------- */

  function paintProfile(customer) {
    if (chipName) chipName.textContent = customer.full_name || 'Customer';
    if (chipAvatar) chipAvatar.textContent = (customer.full_name || 'B').trim().charAt(0).toUpperCase() || 'B';
    if (!profileBox) return;
    profileBox.innerHTML =
      '<div class="profile-head"><div class="customer-avatar big">' +
      esc((customer.full_name || 'B').trim().charAt(0).toUpperCase() || 'B') +
      '</div><div><strong>' + esc(customer.full_name || '—') + '</strong><div class="muted small">' + esc(customer.phone || '') + '</div></div></div>' +
      '<div class="stat-line"><span>Full name</span><strong>' + esc(customer.full_name || '—') + '</strong></div>' +
      '<div class="stat-line"><span>Phone</span><strong>' + esc(customer.phone || '—') + '</strong></div>' +
      '<div class="stat-line"><span>Email</span><strong>' + esc(customer.email || '—') + '</strong></div>' +
      '<div class="stat-line"><span>Address</span><strong>' + esc(customer.address || '—') + '</strong></div>';
  }

  async function loadProfile() {
    var cached = Cart.profile();
    if (cached) paintProfile(cached);
    try {
      var response = await fetch('/api/customer/auth/me', { credentials: 'same-origin' });
      if (response.status === 401) {
        window.location.replace('/customer-signin.html');
        return;
      }
      if (!response.ok) throw new Error('profile');
      var body = await response.json();
      var customer = body.customer || {};
      Cart.saveProfile(customer);
      paintProfile(customer);
      prefill(customer);
    } catch (err) {
      if (!cached && profileBox) {
        profileBox.innerHTML =
          '<p class="muted">You are offline. Sign in again when the internet returns to see your profile.</p>';
      }
    }
  }

  if (logoutButton) {
    logoutButton.addEventListener('click', async function () {
      try {
        await fetch('/api/customer/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        // Continue to the sign-in page even if the request fails.
      }
      window.location.replace('/customer-signin.html');
    });
  }

  /* ---------- pharmacy information from owner settings ---------- */

  function paintPharmacyInfo() {
    var name = pharmacyConfig.name || 'Biftu Pharmacy';
    var brandName = document.getElementById('pharmacy-name');
    var heroName = document.getElementById('hero-pharmacy-name');
    var footer = document.getElementById('pharmacy-footer');
    var info = document.getElementById('pharmacy-info');
    var logo = document.getElementById('pharmacy-logo');
    if (brandName) brandName.textContent = name;
    if (heroName) heroName.textContent = name;
    if (footer) footer.textContent = name;
    if (logo) {
      if (pharmacyConfig.logo_path) {
        logo.innerHTML = '<img src="' + esc(pharmacyConfig.logo_path) + '" alt="' + esc(name) + ' logo">';
      } else {
        logo.textContent = name.trim().charAt(0).toUpperCase() || 'B';
      }
    }
    if (!info) return;
    var parts = [];
    if (pharmacyConfig.address) parts.push('<span>' + esc(pharmacyConfig.address) + '</span>');
    if (pharmacyConfig.phone) parts.push('<span>Phone: ' + esc(pharmacyConfig.phone) + '</span>');
    if (pharmacyConfig.email) parts.push('<span>Email: ' + esc(pharmacyConfig.email) + '</span>');
    info.innerHTML = parts.length ? parts.join(' &middot; ') : '';
  }

  /* ---------- gallery ---------- */

  function cartQuantity(id) {
    var found = Cart.items().find(function (item) {
      return Number(item.id) === Number(id);
    });
    return found ? Number(found.quantity) : 0;
  }

  function available(m) {
    return Number(m && m.stock_quantity) > 0;
  }

  function renderCartCount() {
    var count = Cart.count();
    var subtotal = Cart.total();
    if (cartCount) cartCount.textContent = String(count);
    if (cartFabTotal) cartFabTotal.textContent = money(subtotal) + ' ETB';
    if (gallerySummary) {
      gallerySummary.textContent = count
        ? count + ' item(s) in your cart · ' + money(subtotal) + ' ETB'
        : 'Your cart is empty. Add medicines above, then review your cart or submit your order.';
    }
    renderCart();
  }

  function cardHtml(m) {
    var stock = Number(m.stock_quantity) || 0;
    var inCart = cartQuantity(m.id);
    var controls;
    if (inCart > 0) {
      controls =
        '<div class="qty-controls">' +
        '<button class="btn secondary small" type="button" data-minus="' + m.id + '" aria-label="Remove one">−</button>' +
        '<span class="qty-value">' + inCart + '</span>' +
        '<button class="btn secondary small" type="button" data-plus="' + m.id + '" aria-label="Add one"' +
        (inCart >= stock ? ' disabled' : '') + '>+</button>' +
        '</div>';
    } else {
      controls = '<button class="btn primary small" type="button" data-add="' + m.id + '">Add to Cart</button>';
    }

    var detailBits = [];
    if (m.strength) detailBits.push('<span class="med-tag">' + esc(m.strength) + '</span>');
    if (m.dosage_form) detailBits.push('<span class="med-tag">' + esc(m.dosage_form) + '</span>');
    if (m.brand_name) detailBits.push('<span class="med-tag ghost">' + esc(m.brand_name) + '</span>');

    var stockClass = stock <= 5 ? 'stock-pill low' : 'stock-pill';
    var stockText = stock <= 5 ? 'Only ' + stock + ' left' : 'In stock: ' + stock;

    return (
      '<article class="med-card" data-med="' + m.id + '">' +
      '<div class="med-photo">' + (UI ? UI.medicineImage(m, 'lg') : '') + '</div>' +
      '<div class="med-body">' +
      '<span class="med-cat">' + esc(m.category_name || 'Medicine') + '</span>' +
      '<div class="med-name">' + esc(m.name) + '</div>' +
      '<div class="med-meta">Generic: ' + esc(m.generic_name || '—') + '</div>' +
      '<div class="med-tags">' + detailBits.join('') + '</div>' +
      '<div class="med-price-row"><strong class="med-price">' + money(m.selling_price) + ' ETB</strong>' +
      '<span class="' + stockClass + '">' + esc(stockText) + '</span></div>' +
      '<div class="med-actions">' + controls + '</div>' +
      '</div>' +
      '</article>'
    );
  }

  function paintList(list) {
    viewList = list;
    if (!galleryBox) return;
    if (!list.length) {
      galleryBox.innerHTML =
        '<div class="empty-gallery"><p class="muted">No medicine matches your search. Try another name or category.</p></div>';
      renderCartCount();
      return;
    }
    galleryBox.innerHTML = list.map(cardHtml).join('');
    renderCartCount();
  }

  function renderCategories() {
    if (!categoryFilter) return;
    var seen = {};
    var list = [];
    catalog.forEach(function (m) {
      var name = m.category_name || '';
      if (!name || seen[name]) return;
      seen[name] = true;
      list.push(name);
    });
    list.sort();
    if (activeCategory && !seen[activeCategory]) activeCategory = '';
    categoryFilter.innerHTML =
      '<button class="cat-chip' + (activeCategory === '' ? ' active' : '') + '" type="button" data-cat="">All</button>' +
      list
        .map(function (name) {
          return (
            '<button class="cat-chip' + (activeCategory === name ? ' active' : '') + '" type="button" data-cat="' +
            esc(name) + '">' + esc(name) + '</button>'
          );
        })
        .join('');
  }

  function renderGallery() {
    var q = String(searchText || '').trim().toLowerCase();
    var list = catalog.filter(function (m) {
      if (!available(m)) return false;
      if (activeCategory && (m.category_name || '') !== activeCategory) return false;
      if (!q) return true;
      return [m.name, m.generic_name, m.brand_name, m.strength, m.dosage_form, m.category_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .indexOf(q) !== -1;
    });
    paintList(list);
  }

  function findMedicine(id) {
    return (
      viewList.find(function (m) {
        return Number(m.id) === Number(id);
      }) ||
      catalog.find(function (m) {
        return Number(m.id) === Number(id);
      })
    );
  }

  if (galleryBox) {
    galleryBox.addEventListener('click', function (event) {
      var btn = event.target.closest('button');
      if (!btn) return;
      var id = btn.getAttribute('data-add') || btn.getAttribute('data-plus') || btn.getAttribute('data-minus');
      if (!id) return;
      var med = findMedicine(id);
      if (!med || Number(med.stock_quantity) <= 0) return;
      if (btn.hasAttribute('data-add')) {
        Cart.add(med, 1);
        toast(med.name + ' added to cart.');
      } else if (btn.hasAttribute('data-plus')) {
        Cart.add(med, 1);
      } else {
        var current = cartQuantity(id);
        var stored = Cart.items().find(function (item) {
          return Number(item.id) === Number(id);
        });
        if (stored) stored.stock_quantity = Number(med.stock_quantity);
        Cart.setQty(id, current - 1);
      }
      renderGallery();
    });
  }

  if (categoryFilter) {
    categoryFilter.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-cat]');
      if (!btn) return;
      activeCategory = btn.getAttribute('data-cat') || '';
      renderCategories();
      renderGallery();
    });
  }

  async function fetchCatalog() {
    try {
      var full = await fetch('/api/customer/auth/medicines?limit=100', { credentials: 'same-origin' });
      if (full.status === 401) {
        window.location.replace('/customer-signin.html');
        return [];
      }
      if (!full.ok) throw new Error('catalog');
      var fullBody = await full.json();
      catalog = fullBody.data || [];
      catalogLoaded = true;
      Cart.saveCatalog(catalog);
      return catalog;
    } catch (err) {
      catalog = Cart.catalog() || [];
      catalogLoaded = true;
      if (!catalog.length && galleryBox) {
        galleryBox.innerHTML =
          '<p class="muted">You are offline and the medicine list is not saved on this device yet. Open this page once with internet first.</p>';
        return [];
      }
      return catalog;
    }
  }

  async function loadGallery() {
    if (!galleryBox) return;
    if (!catalogLoaded) galleryBox.innerHTML = 'Loading...';
    await fetchCatalog();
    renderCategories();
    renderGallery();
  }

  var searchTimer = null;
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () {
        searchText = searchInput.value;
        renderGallery();
      }, 120);
    });
  }

  /* ---------- delivery or pickup choice ---------- */

  function fulfillSelected() {
    if (pickupFulfillRadio && pickupFulfillRadio.checked) return 'pickup';
    return 'delivery';
  }

  function showFulfillmentInfo() {
    var pickup = fulfillSelected() === 'pickup';
    var deliveryOff = Boolean(deliveryConfig && deliveryConfig.enabled === false);
    if (pickupInfo) {
      if (pickup) {
        pickupInfo.innerHTML =
          '<strong>Pickup at ' + esc(pharmacyConfig.name || 'Biftu Pharmacy') + '.</strong>' +
          (pharmacyConfig.address ? ' ' + esc(pharmacyConfig.address) + '.' : '') +
          ' The pharmacy will call you when the order is ready. Pickup orders pay no delivery fee.';
        pickupInfo.classList.remove('hidden');
      } else {
        pickupInfo.classList.add('hidden');
      }
    }
    if (fulfillmentHint) {
      if (deliveryOff) {
        fulfillmentHint.textContent = 'The pharmacy turned delivery off, so orders are pickup only.';
      } else if (pickup) {
        fulfillmentHint.textContent = 'The address fields are not needed for pickup. Your name and phone are enough.';
      } else {
        fulfillmentHint.textContent = 'The pharmacy delivers to your address. Fill the address fields below.';
      }
    }
    if (checkoutSummary) checkoutSummary.classList.toggle('pickup-mode', pickup);
  }

  function syncFulfillmentRadios() {
    var deliveryOff = Boolean(deliveryConfig && deliveryConfig.enabled === false);
    if (deliveryRadio) deliveryRadio.disabled = deliveryOff;
    if (pickupFulfillRadio) {
      if (deliveryOff) pickupFulfillRadio.checked = true;
    }
    showFulfillmentInfo();
  }

  [deliveryRadio, pickupFulfillRadio].forEach(function (radio) {
    if (!radio) return;
    radio.addEventListener('change', function () {
      showFulfillmentInfo();
      renderCart();
      showBankDetails();
      paintPayInfo();
    });
  });

  /* ---------- delivery fee and VAT from owner settings ---------- */

  function quote(subtotal) {
    if (!deliveryConfig) return null;
    if (fulfillSelected() === 'pickup' || !deliveryConfig.enabled) return { fee: 0, free: true };
    var freeAbove =
      deliveryConfig.free_above === null || deliveryConfig.free_above === undefined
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

  function vatIncluded(subtotal) {
    if (!vatConfig || !vatConfig.registered || Number(vatConfig.rate) <= 0) return 0;
    return Number(((Number(subtotal) * Number(vatConfig.rate)) / (100 + Number(vatConfig.rate))).toFixed(2));
  }

  function showError(message) {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  function hideError() {
    if (errorBox) errorBox.classList.add('hidden');
  }

  function showInfo(message) {
    if (!payInfo) return;
    payInfo.textContent = message;
    payInfo.classList.remove('hidden');
  }

  function hideInfo() {
    if (payInfo) payInfo.classList.add('hidden');
  }

  /* ---------- cart table inside the popup ---------- */

  function renderTotals(subtotal) {
    if (!totalsBox) return;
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
    if (
      deliveryConfig &&
      Number(deliveryConfig.min_order_amount) > 0 &&
      subtotal < Number(deliveryConfig.min_order_amount)
    ) {
      belowMin = true;
      minNote =
        '<div class="notice notice-error small" style="margin-top:8px;">Minimum order amount is ' +
        money(deliveryConfig.min_order_amount) +
        ' ETB. Add more medicines to continue.</div>';
    }
    if (deliveryConfig && !deliveryConfig.enabled) {
      minNote +=
        '<div class="notice small" style="margin-top:8px;">Delivery is disabled. Orders are pickup only: choose pay at pickup.</div>';
    }
    var vat = vatIncluded(subtotal);
    totalsBox.innerHTML =
      '<div class="stat-line"><span>Subtotal</span><strong>' + money(subtotal) + ' ETB</strong></div>' +
      (vat > 0
        ? '<div class="stat-line"><span>VAT (' + esc(vatConfig.rate) + '% included)</span><strong>' + money(vat) + ' ETB</strong></div>'
        : '') +
      '<div class="stat-line"><span>Delivery fee</span><strong>' + feeText + '</strong></div>' +
      '<div class="stat-line total-line"><span>Grand total</span><strong>' + totalText + '</strong></div>' +
      (q && !q.free && deliveryConfig && Number(deliveryConfig.free_above) > 0
        ? '<div class="small muted">Free delivery for orders of ' + money(deliveryConfig.free_above) + ' ETB or more.</div>'
        : '') +
      minNote;
    if (placeBtn) placeBtn.disabled = belowMin;
    renderCheckoutSummary(subtotal, q, belowMin);
  }

  function renderCheckoutSummary(subtotal, q, belowMin) {
    if (!checkoutSummary) return;
    if (!Cart.items().length) {
      checkoutSummary.innerHTML = '';
      return;
    }
    var feeText = !q ? 'calculated on submit' : q.free ? 'Free' : money(q.fee) + ' ETB';
    var totalText = !q ? money(subtotal) + ' ETB + delivery' : money(subtotal + q.fee) + ' ETB';
    var methodText =
      bankRadio && bankRadio.checked && !bankRadio.disabled
        ? 'Bank transfer'
        : onlineRadio && onlineRadio.checked && !onlineRadio.disabled
        ? 'Pay online'
        : 'Pay at pickup / on delivery';
    checkoutSummary.innerHTML =
      '<div class="summary-title">Order summary</div>' +
      '<div class="summary-line"><span>' + Cart.count() + ' item(s) · ' +
      (fulfillSelected() === 'pickup' ? 'Pickup at the pharmacy' : 'Delivery') + ' · ' + esc(methodText) + '</span></div>' +
      '<div class="summary-line"><span>Subtotal ' + money(subtotal) + ' ETB</span>' +
      '<span>Delivery ' + esc(feeText) + '</span>' +
      '<strong>Total ' + esc(totalText) + '</strong></div>' +
      (belowMin ? '<div class="small" style="color: var(--danger, #b91c1c);">The order is below the minimum order amount.</div>' : '');
  }

  function renderCart() {
    if (!box) return;
    var items = Cart.items();
    if (!items.length) {
      box.innerHTML =
        '<div class="empty-cart"><p class="muted">Your cart is empty.</p>' +
        '<button class="btn primary small" type="button" data-close-popup>Browse medicines</button></div>';
      if (summary) summary.textContent = '';
      if (totalsBox) totalsBox.innerHTML = '';
      if (checkoutSummary) checkoutSummary.innerHTML = '';
      if (placeBtn) {
        placeBtn.disabled = true;
        placeBtn.textContent = 'Submit Order';
      }
      Array.prototype.forEach.call(box.querySelectorAll('[data-close-popup]'), function (btn) {
        btn.addEventListener('click', function () {
          closePopup(cartPopup);
        });
      });
      return;
    }

    var rows = items
      .map(function (item) {
        return (
          '<tr data-item="' + item.id + '">' +
          '<td class="cart-med"><div class="cart-med-row">' +
          '<span class="cart-thumb">' + (UI ? UI.medicineImage(item, 'sm') : '') + '</span>' +
          '<span><span class="cart-med-name">' + esc(item.name) + '</span>' +
          '<span class="small muted cart-med-sub">' + esc([item.generic_name, item.strength, item.dosage_form].filter(Boolean).join(' · ')) + '</span></span>' +
          '</div></td>' +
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
    if (summary) summary.textContent = Cart.count() + ' item(s)';
    renderTotals(subtotal);
    updateProofAmount();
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
        var item = Cart.items().find(function (i) {
          return Number(i.id) === Number(id);
        });
        if (item && Number(item.quantity) < Number(item.stock_quantity)) Cart.setQty(id, Number(item.quantity) + 1);
      } else {
        var current = Cart.items().find(function (i) {
          return Number(i.id) === Number(id);
        });
        if (current) Cart.setQty(id, Number(current.quantity) - 1);
      }
      renderCart();
    });
  }

  window.addEventListener('biftu-cart', renderCartCount);

  /* ---------- profile prefill ---------- */

  function prefill(profile) {
    if (!profile) return;
    if (fields.name && !fields.name.value) fields.name.value = profile.full_name || '';
    if (fields.phone && !fields.phone.value) fields.phone.value = profile.phone || '';
    if (fields.address && !fields.address.value && profile.address) fields.address.value = profile.address;
  }

  /* ---------- payment options ---------- */

  function methodSelected() {
    if (onlineRadio && onlineRadio.checked && !onlineRadio.disabled) return 'online';
    if (bankRadio && bankRadio.checked && !bankRadio.disabled) return 'bank_transfer';
    return 'pickup';
  }

  function updateProofAmount() {
    if (!proofAmt || amountTouched) return;
    if (!bankRadio || !bankRadio.checked) return;
    var gt = grandTotal();
    if (gt !== null) proofAmt.value = gt.toFixed(2);
  }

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
        (grandTotal() !== null
          ? '<br><strong>Exact amount to transfer: ' + money(grandTotal()) + ' ETB</strong>'
          : '') +
        '<br><span class="small muted">Use your order details as the bank reference, then add your receipt below. The pharmacy receives the receipt together with your order.</span>';
    }
    bankDetailsBox.classList.remove('hidden');
    if (proofBox) proofBox.classList.remove('hidden');
    updateProofAmount();
  }

  function paintPayInfo() {
    hideInfo();
    renderCheckoutSummary(Cart.total(), quote(Cart.total()), false);
    if (!deliveryConfig) return;
    var deliveryOn = Boolean(deliveryConfig.enabled);
    if (!deliveryOn) {
      showInfo('Delivery is disabled. Orders are pickup only: choose pay at pickup.');
    } else if (onlineRadio && !onlineRadio.disabled && onlineRadio.checked) {
      showInfo('Online payment opens the payment page after you submit the order.');
    } else if (bankRadio && !bankRadio.disabled && bankRadio.checked) {
      /* Bank details are shown in the notice box. */
    } else if (onlineRadio && onlineRadio.disabled && (!bankRadio || bankRadio.disabled)) {
      showInfo('Online payment is not set up yet. Pay at pickup / on delivery, or contact the pharmacy.');
    }
  }

  if (bankRadio) bankRadio.addEventListener('change', function () { hideError(); showBankDetails(); paintPayInfo(); });
  if (pickupRadio) pickupRadio.addEventListener('change', function () { hideError(); showBankDetails(); paintPayInfo(); });
  if (onlineRadio) onlineRadio.addEventListener('change', function () { hideError(); showBankDetails(); paintPayInfo(); });
  if (proofAmt) proofAmt.addEventListener('input', function () { amountTouched = true; });

  /* ---------- receipt preview and replace ---------- */

  function resetReceiptPreview() {
    if (previewUrl) {
      try {
        URL.revokeObjectURL(previewUrl);
      } catch (err) {
        // Nothing to revoke.
      }
      previewUrl = null;
    }
    if (proofPreview) {
      proofPreview.innerHTML = '';
      proofPreview.classList.add('hidden');
    }
    if (proofReplaceBtn) proofReplaceBtn.classList.add('hidden');
  }

  function selectedReceiptFile() {
    return proofFile && proofFile.files && proofFile.files[0] ? proofFile.files[0] : null;
  }

  function paintReceiptPreview(file) {
    if (!proofPreview) return;
    var isImage = /\.(jpe?g|png|webp)$/i.test(file.name) || (file.type || '').indexOf('image/') === 0;
    if (isImage) {
      var reader = new FileReader();
      reader.onload = function () {
        var current = selectedReceiptFile();
        if (!current || current !== file) return;
        proofPreview.innerHTML =
          '<img src="' + String(reader.result || '') + '" alt="Bank receipt preview">' +
          '<div class="small muted">Preview of ' + esc(file.name) + '</div>';
        proofPreview.classList.remove('hidden');
      };
      reader.onerror = function () {
        proofPreview.innerHTML = '<div class="small muted">Preview is not available for this file. It will still be sent.</div>';
        proofPreview.classList.remove('hidden');
      };
      reader.readAsDataURL(file);
    } else {
      previewUrl = URL.createObjectURL(file);
      proofPreview.innerHTML =
        '<a class="btn secondary small" href="' + previewUrl + '" target="_blank" rel="noopener">Open PDF preview</a>' +
        '<div class="small muted">PDF selected: ' + esc(file.name) + '</div>';
      proofPreview.classList.remove('hidden');
    }
  }

  if (proofFile) {
    proofFile.addEventListener('change', function () {
      resetReceiptPreview();
      proofFileName.classList.remove('field-error');
      var file = selectedReceiptFile();
      if (!file) {
        proofFileName.textContent = 'Choose a clear photo or scan of your bank receipt.';
        return;
      }
      if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) {
        proofFile.value = '';
        proofFileName.textContent = 'Upload a JPG, JPEG, PNG, WEBP or PDF file.';
        proofFileName.classList.add('field-error');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        proofFile.value = '';
        proofFileName.textContent = 'The receipt file must be 5 MB or smaller.';
        proofFileName.classList.add('field-error');
        return;
      }
      proofFileName.textContent =
        'Selected: ' + file.name + ' (' + Math.ceil(file.size / 1024) + ' KB). You can replace it before you submit.';
      if (proofReplaceBtn) proofReplaceBtn.classList.remove('hidden');
      paintReceiptPreview(file);
    });
  }

  if (proofReplaceBtn) {
    proofReplaceBtn.addEventListener('click', function () {
      if (proofFile) proofFile.value = '';
      resetReceiptPreview();
      if (proofFileName) {
        proofFileName.classList.remove('field-error');
        proofFileName.textContent = 'Choose a clear photo or scan of your bank receipt.';
      }
    });
  }

  /* ---------- payment configuration from owner settings ---------- */

  async function loadPaymentConfig() {
    try {
      var res = await fetch('/api/customer/orders/payment-config', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('config');
      var body = await res.json();
      var cfg = body.data || {};
      bankConfig = cfg.bank || null;
      deliveryConfig = cfg.delivery || null;
      vatConfig = cfg.vat || { registered: false, rate: 0 };
      if (cfg.pharmacy) {
        pharmacyConfig = {
          name: cfg.pharmacy.name || 'Biftu Pharmacy',
          address: cfg.pharmacy.address || '',
          phone: cfg.pharmacy.phone || '',
          email: cfg.pharmacy.email || '',
          tin: cfg.pharmacy.tin || '',
          vat_number: cfg.pharmacy.vat_number || '',
          logo_path: cfg.pharmacy.logo_path || '',
        };
        paintPharmacyInfo();
      }
      var deliveryOn = Boolean(deliveryConfig && deliveryConfig.enabled);
      var onlineOn = Boolean(cfg.configured) && deliveryOn;
      var bankOn = Boolean(bankConfig && bankConfig.configured) && deliveryOn;
      if (onlineRadio) onlineRadio.disabled = !onlineOn;
      if (bankRadio) bankRadio.disabled = !bankOn;
      var bankOption = document.getElementById('pay-option-bank');
      if (bankOption) {
        bankOption.classList.toggle('pay-option-off', !bankOn);
        var note = bankOption.querySelector('.pay-option-note');
        if (!bankOn) {
          if (!note) {
            note = document.createElement('span');
            note.className = 'pay-option-note small muted';
            var span = bankOption.querySelector('span');
            if (span) span.appendChild(note);
          }
          note.textContent =
            ' ' +
            (!deliveryOn
              ? 'Delivery is disabled, so bank transfer is not available.'
              : 'Bank account details are not set up yet.');
        } else if (note) {
          note.remove();
        }
      }
      if (!deliveryOn) {
        if (pickupRadio) pickupRadio.checked = true;
      } else if (!cfg.configured && !bankOn) {
        if (pickupRadio) pickupRadio.checked = true;
      }
      if (onlineRadio && onlineRadio.checked && onlineRadio.disabled && pickupRadio) pickupRadio.checked = true;
      if (bankRadio && bankRadio.checked && bankRadio.disabled && pickupRadio) pickupRadio.checked = true;
      syncFulfillmentRadios();
      paintPayInfo();
    } catch (err) {
      /* Offline: only pay at pickup is sure to work. */
      if (onlineRadio) onlineRadio.disabled = true;
      if (bankRadio) bankRadio.disabled = true;
      if (pickupRadio) pickupRadio.checked = true;
      deliveryConfig = null;
      hideInfo();
    }
    showBankDetails();
    renderCart();
  }

  /* ---------- place order from the popup ---------- */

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
    var fulfillment = fulfillSelected();
    var delivery = {
      delivery_name: fields.name ? fields.name.value.trim() : '',
      delivery_phone: fields.phone ? fields.phone.value.trim() : '',
      delivery_city: fields.city ? fields.city.value.trim() : '',
      delivery_area: fields.area ? fields.area.value.trim() : '',
      delivery_address: fields.address ? fields.address.value.trim() : '',
      delivery_note: fields.note ? fields.note.value.trim() : '',
    };
    if (delivery.delivery_name.length < 2) return showError('Enter the full name.'), null;
    if (delivery.delivery_phone.replace(/\D/g, '').length < 7) return showError('Enter a valid phone number.'), null;
    if (fulfillment === 'delivery') {
      if (delivery.delivery_city.length < 2) return showError('Enter the city or town.'), null;
      if (delivery.delivery_area.length < 2) return showError('Enter the area, sub-city or woreda.'), null;
      if (delivery.delivery_address.length < 5) {
        return showError('Enter the address detail: kebele, street, house number or landmark.'), null;
      }
    }

    var method = methodSelected();
    var payload = {
      items: items.map(function (item) {
        return { medicine_id: item.id, quantity: item.quantity };
      }),
      payment_method: method,
      fulfillment: fulfillment,
      client_reference: reference,
      delivery_name: delivery.delivery_name,
      delivery_phone: delivery.delivery_phone,
      delivery_note: delivery.delivery_note || undefined,
    };
    if (fulfillment === 'delivery') {
      payload.delivery_city = delivery.delivery_city;
      payload.delivery_area = delivery.delivery_area;
      payload.delivery_address = delivery.delivery_address;
    }

    /* Bank transfer: the receipt is required. The order is sent with the proof. */
    if (method === 'bank_transfer') {
      var ref = proofRef ? proofRef.value.trim() : '';
      var amtRaw = proofAmt ? proofAmt.value.trim() : '';
      var descRaw = proofDesc ? proofDesc.value.trim() : '';
      var file = selectedReceiptFile();
      if (!file) return showError('Upload your bank receipt file (JPG, PNG or PDF) to send the order.'), null;
      if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) return showError('Upload a JPG, JPEG, PNG, WEBP or PDF file.'), null;
      if (file.size > 5 * 1024 * 1024) return showError('The receipt file must be 5 MB or smaller.'), null;
      if (ref.length < 3) return showError('Enter the bank reference from your transfer.'), null;
      var amount = amtRaw === '' ? grandTotal() : Number(amtRaw);
      if (!Number.isFinite(amount) || amount < 0) {
        return showError('Enter the transferred amount (0 or more).'), null;
      }
      var base64;
      try {
        base64 = await readFileBase64(file);
      } catch (err) {
        return showError('The receipt file could not be read. Choose it again.'), null;
      }
      payload.bank_reference = ref;
      payload.proof_amount = Number(Number(amount).toFixed(2));
      payload.proof_description = descRaw || undefined;
      payload.proof_filename = file.name;
      payload.proof_file = base64;
    }

    return payload;
  }

  function resetPlaceButton() {
    submitting = false;
    if (placeBtn) {
      placeBtn.disabled = false;
      placeBtn.textContent = 'Submit Order';
    }
  }

  function queueOrder(payload) {
    Cart.enqueue({ reference: payload.client_reference, body: payload, queued_at: new Date().toISOString() });
    Cart.clear();
    reference = Cart.newReference();
    closePopup(cartPopup);
    showOrderNotice(
      'You are offline or the connection dropped. Your order is saved on this device. It will be sent when the internet returns.',
      'ok'
    );
    renderQueued();
    openOrdersPopup();
  }

  async function placeOrder() {
    if (submitting) return;
    var payload = await buildPayload();
    if (!payload) return;
    submitting = true;
    if (placeBtn) {
      placeBtn.disabled = true;
      placeBtn.textContent = 'Submitting order…';
    }

    if (!navigator.onLine) {
      if (payload.proof_file) {
        showError('A bank receipt needs an internet connection. Connect to the internet and submit again.');
        resetPlaceButton();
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
      var body = await res.json().catch(function () {
        return null;
      });
      if (res.status === 401) {
        window.location.replace('/customer-signin.html');
        return;
      }
      if (!res.ok) {
        var detail = body && body.errors && body.errors[0] && body.errors[0].message;
        showError(detail || (body && body.message) || 'The order was not accepted. Check the form and try again.');
        resetPlaceButton();
        return;
      }

      var order = body.data || {};
      Cart.clear();
      reference = Cart.newReference();
      amountTouched = false;
      if (payload.payment_method === 'online') {
        if (placeBtn) placeBtn.textContent = 'Starting payment…';
        var payRes = await fetch('/api/customer/orders/' + order.id + '/pay', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
        });
        var payBody = await payRes.json().catch(function () {
          return null;
        });
        var url = payBody && payBody.data && payBody.data.checkout_url;
        if (payRes.ok && url) {
          window.location.href = url;
          return;
        }
        showOrderNotice(
          'Order submitted, but the online payment did not start. Open the order below and press Pay now, or pay at pickup.',
          'error'
        );
      } else {
        var proofLine =
          order.payment_status === 'pending_verification'
            ? ' Your payment proof was received and is waiting for pharmacy verification.'
            : '';
        var orderNo = order.order_no ? ' Order number: ' + order.order_no + '.' : '';
        showOrderNotice(
          'Order submitted successfully.' + orderNo + proofLine + ' The pharmacy will review it and contact you.',
          'ok'
        );
      }
      resetPlaceButton();
      closePopup(cartPopup);
      if (payload.payment_method === 'bank_transfer' && order.payment_status !== 'pending_verification') {
        showBankTransferConfirmation(order);
      } else {
        openOrdersPopup();
      }
    } catch (err) {
      /* The connection dropped during the request. Save it on this device;
         the same client_reference stops a duplicate if the first one arrived. */
      queueOrder(payload);
    }
  }

function showBankTransferConfirmation(order) {
    var modal = UI.openModal({
      title: 'Bank transfer payment',
      className: 'wide',
      body:
        '<div class="notice" style="margin-bottom:10px;">Order ' + esc(order.order_no || '') +
        ' submitted. Transfer ' + money(order.total) + ' ETB to the pharmacy account below, then upload your receipt.</div>' +
        '<div class="notice notice-block" style="margin-bottom:10px;"><strong>Pharmacy bank account:</strong><br>' +
        UI.bankAccountHtml(bankConfig || {}) + '</div>' +
        '<div class="field" style="margin-top:8px;"><label for="confirm-proof-ref">Bank transaction / reference number *</label>' +
        '<input class="input" id="confirm-proof-ref" maxlength="100" placeholder="Reference on the bank receipt"></div>' +
        '<div class="field" style="margin-top:8px;"><label for="confirm-proof-desc">Payment description (optional)</label>' +
        '<input class="input" id="confirm-proof-desc" maxlength="500" placeholder="Optional note about the transfer"></div>' +
        '<div class="form-grid">' +
        '<div class="field"><label for="confirm-proof-amt">Transferred amount (ETB)</label>' +
        '<input class="input" id="confirm-proof-amt" type="number" min="0" step="0.01" value="' + money(order.total) + '"></div>' +
        '<div class="field"><label for="confirm-proof-file">Receipt file (JPG, JPEG, PNG, WEBP or PDF, max 5 MB) *</label>' +
        '<input class="input" id="confirm-proof-file" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"></div>' +
        '</div>' +
        '<div class="btn-row" style="margin-top:10px;"><button class="btn primary small" type="button" id="confirm-proof-submit">Upload Payment Receipt</button></div>',
      footer: '<button class="btn secondary" type="button" data-act="close">Close</button>',
    });

    var closeBtn = modal.querySelector('[data-act="close"]');
    if (closeBtn) closeBtn.addEventListener('click', function () { UI.closeModal(); openOrdersPopup(); });

    var submitBtn = document.getElementById('confirm-proof-submit');
    if (!submitBtn) return;
    var fileInput = document.getElementById('confirm-proof-file');
    submitBtn.addEventListener('click', async function () {
      var refInput = document.getElementById('confirm-proof-ref');
      var amtInput = document.getElementById('confirm-proof-amt');
      var descInput = document.getElementById('confirm-proof-desc');
      var file = fileInput && fileInput.files && fileInput.files[0];
      var bankRef = refInput ? refInput.value.trim() : '';
      if (bankRef.length < 3) { toast('Enter the bank reference from your transfer.', 'error'); return; }
      if (!file) { toast('Choose the receipt file (JPG, JPEG, PNG, WEBP or PDF).', 'error'); return; }
      if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) { toast('Upload a JPG, JPEG, PNG, WEBP or PDF file.', 'error'); return; }
      if (file.size > 5 * 1024 * 1024) { toast('The receipt file must be 5 MB or smaller.', 'error'); return; }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting…';
      try {
        var proofQuery = new URLSearchParams({ bank_reference: bankRef, filename: file.name });
        if (amtInput && amtInput.value !== '') proofQuery.set('amount', amtInput.value);
        if (descInput && descInput.value.trim()) proofQuery.set('description', descInput.value.trim());
        var res = await fetch('/api/customer/orders/' + order.id + '/payment-proof?' + proofQuery.toString(), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
        var body = await res.json().catch(function () { return null; });
        if (!res.ok) {
          var detail = body && body.errors && body.errors[0] && body.errors[0].message;
          toast(detail || (body && body.message) || 'The proof could not be submitted.', 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Upload Payment Receipt';
          return;
        }
        toast('Payment proof submitted. Staff will verify it.', 'ok');
        UI.closeModal();
        openOrdersPopup();
      } catch (err) {
        toast('The server did not answer. Check your internet connection.', 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Upload Payment Receipt';
      }
    });
  }



  if (placeBtn) placeBtn.addEventListener('click', placeOrder);

  /* ---------- bottom gallery actions and floating cart ---------- */

  var changeOrderBtn = document.getElementById('change-order-btn');
  var submitOrderBtn = document.getElementById('submit-order-btn');
  var allOrdersBtn = document.getElementById('all-orders-btn');
  var cartFab = document.getElementById('cart-fab');
  var galleryActions = document.getElementById('gallery-actions');

  /* The floating cart button moves out of the way while the bottom
     "Your order" panel is visible, so it never covers the panel buttons. */
  if (galleryActions && cartFab && 'IntersectionObserver' in window) {
    new IntersectionObserver(
      function (entries) {
        cartFab.classList.toggle('fab-hidden', entries[0].isIntersecting);
      },
      { rootMargin: '0px 0px -8px 0px', threshold: 0.05 }
    ).observe(galleryActions);
  }

  if (changeOrderBtn) changeOrderBtn.addEventListener('click', function () { openCartPopup(false); });
  if (submitOrderBtn) submitOrderBtn.addEventListener('click', function () { openCartPopup(true); });
  [allOrdersBtn, document.getElementById('upload-receipt-btn')].forEach(function (btn) {
    if (btn) btn.addEventListener('click', openOrdersPopup);
  });
  if (cartFab) cartFab.addEventListener('click', function () { openCartPopup(false); });
  if (ordersRefresh) ordersRefresh.addEventListener('click', loadOrders);
  if (profileBtn) profileBtn.addEventListener('click', openProfilePopup);
  if (notifBtn) notifBtn.addEventListener('click', openNotifPopup);
  if (proceedBtn) {
    proceedBtn.addEventListener('click', function () {
      if (!Cart.items().length) {
        toast('Add at least one medicine to your cart first.', 'error');
        return;
      }
      var checkout = document.getElementById('checkout');
      if (checkout && checkout.scrollIntoView) checkout.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (fields.name) fields.name.focus();
    });
  }

  /* ---------- orders list inside the orders popup ---------- */

  var PROOF_LABELS = {
    submitted: 'Waiting for staff verification',
    verified: 'Payment verified',
    rejected: 'Proof rejected',
  };

  function statusBadge(order) {
    if (UI && UI.customerStatusBadge) return UI.customerStatusBadge(order);
    return orderBadge(order.customer_status || order.status);
  }

  function orderBadge(status, label) {
    if (UI) return UI.badge(status);
    return '<span class="badge">' + esc(label || status) + '</span>';
  }

  function paymentBadge(order) {
    return UI ? UI.paymentBadge(order) : orderBadge(order.payment_status || 'unpaid');
  }

  function methodLabel(method) {
    return UI ? UI.methodLabel(method) : method;
  }

  function showOrderNotice(message, type) {
    if (!ordersNotice) return;
    ordersNotice.textContent = message;
    ordersNotice.className = 'notice ' + (type === 'error' ? 'notice-error' : '');
    ordersNotice.classList.remove('hidden');
  }

  function renderQueued() {
    if (!queuedBox) return;
    var list = Cart.queue();
    if (!list.length) {
      queuedBox.innerHTML = '';
      return;
    }
    queuedBox.innerHTML =
      '<div class="card" style="margin-bottom:14px;"><div class="card-head"><h3>Waiting on this device (' + list.length + ')</h3>' +
      '<div class="spacer"></div><button class="btn primary small" type="button" id="sync-now">Send now</button></div>' +
      '<div class="card-body">' +
      list
        .map(function (entry) {
          var body = entry.body || {};
          var itemCount = (body.items || []).reduce(function (sum, item) {
            return sum + Number(item.quantity || 0);
          }, 0);
          return (
            '<div class="stat-line"><span>Order with ' + itemCount + ' item(s) · ' +
            esc(body.delivery_city || body.fulfillment || '') + ' · ' + esc(methodLabel(body.payment_method)) + '</span>' +
            orderBadge('unpaid') + '</div>'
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
          showOrderNotice('There is no internet connection yet.', 'error');
          return;
        }
        await Cart.syncQueue();
        renderQueued();
        loadOrders();
      });
    }
  }

  function proofInfoHtml(order) {
    if (!order.proof_status) return '';
    return (
      '<div class="small" style="margin-top:6px;">Upload: ' +
      esc(order.proof_original_name || 'proof file') +
      (order.proof_has_file && order.proof_id
        ? ' · <a href="/api/customer/orders/' + order.id + '/payment-proofs/' + order.proof_id + '/file" target="_blank" rel="noopener">View file</a>' +
          ' · <a href="/api/customer/orders/' + order.id + '/payment-proofs/' + order.proof_id + '/file?download=1" target="_blank" rel="noopener">Download</a>'
        : '') +
      '<br>Status: <strong>' + esc(PROOF_LABELS[order.proof_status] || order.proof_status) + '</strong>' +
      (order.proof_reference ? ' · ref ' + esc(order.proof_reference) : '') +
      (order.proof_note ? '<br><span class="muted">Staff note: ' + esc(order.proof_note) + '</span>' : '') +
      '</div>'
    );
  }

  function bankBlockHtml(order) {
    if (order.payment_method !== 'bank_transfer') return '';
    var b = bankConfig || {};
    var proofLine = proofInfoHtml(order);
    if (order.payment_status === 'paid') {
      return '<div class="notice" style="margin-top:8px;">Bank transfer verified. Thank you.</div>' + proofLine;
    }
    if (order.payment_status === 'pending_verification' && order.proof_status === 'submitted') {
      return (
        '<div class="notice" style="margin-top:8px;">Payment proof received. Waiting for pharmacy verification.</div>' +
        proofLine
      );
    }
    if (['cancelled', 'rejected'].indexOf(order.status) !== -1) return proofLine;
    return (
      (order.proof_status === 'rejected'
        ? '<div class="notice notice-error" style="margin-top:8px;">Your payment proof was rejected. Check the staff note, then upload a new receipt below.</div>'
        : '') +
      '<div class="notice notice-block" style="margin-top:8px;"><strong>Pharmacy bank account:</strong><br>' + UI.bankAccountHtml(b) + '</div>' +
      '<div class="field" style="margin-top:8px;"><label for="proof-ref-' + order.id + '">Bank reference *</label>' +
      '<input class="input" id="proof-ref-' + order.id + '" maxlength="100" placeholder="Reference on the bank receipt"></div>' +
      '<div class="field" style="margin-top:8px;"><label for="proof-desc-' + order.id + '">Payment description (optional)</label>' +
      '<input class="input" id="proof-desc-' + order.id + '" maxlength="500" placeholder="Optional note about the transfer"></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="proof-amt-' + order.id + '">Amount transferred (ETB)</label>' +
      '<input class="input" id="proof-amt-' + order.id + '" type="number" min="0" step="0.01" value="' + money(order.total) + '"></div>' +
      '<div class="field"><label for="proof-file-' + order.id + '">Receipt file (JPG, PNG or PDF, max 5 MB) *</label>' +
      '<input class="input" id="proof-file-' + order.id + '" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"></div>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:6px;"><button class="btn primary small" type="button" data-proof="' + order.id + '">Upload Payment Receipt</button></div>' +
      proofLine
    );
  }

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
      order.status === 'pending' && ['unpaid', 'failed', 'pending'].indexOf(order.payment_status) !== -1;

    var actions = '';
    if (canPay) actions += '<button class="btn primary small" type="button" data-pay="' + order.id + '">Pay now</button>';
    if (canCancel) actions += '<button class="btn danger small" type="button" data-cancel="' + order.id + '">Cancel order</button>';
    actions += '<button class="btn secondary small" type="button" data-track="' + order.id + '">Track order</button>';

    var isPickup = order.fulfillment === 'pickup';
    var deliveryBlock = isPickup
      ? '<div><div class="small muted">Pickup at the pharmacy</div>' +
        '<div>' + esc(order.delivery_name) + ' · ' + esc(order.delivery_phone) + '</div></div>'
      : '<div><div class="small muted">Delivery address</div>' +
        '<div>' + esc(order.delivery_name) + ' · ' + esc(order.delivery_phone) + '<br>' +
        esc(order.delivery_city) + ', ' + esc(order.delivery_area) + '<br>' + esc(order.delivery_address) + '</div></div>';

    return (
      '<div class="order-card" data-order="' + order.id + '">' +
      '<div class="order-head">' +
      '<div><strong>' + esc(order.order_no) + '</strong><div class="small muted">' + esc(UI ? UI.formatDate(order.created_at, true) : order.created_at) + '</div></div>' +
      '<div class="spacer"></div>' +
      '<span class="small muted">Order status:</span> ' + statusBadge(order) +
      ' <span class="small muted">Payment:</span> ' + paymentBadge(order) +
      ' <span class="badge">' + esc(methodLabel(order.payment_method)) + '</span>' +
      (isPickup ? ' <span class="badge">Pickup</span>' : '') +
      '</div>' +
      (UI && UI.orderTracker ? UI.orderTracker(order) : '') +
      '<div class="table-wrap"><table class="data compact"><thead><tr><th>Medicine</th><th>Unit price</th><th>Qty</th><th class="text-right">Subtotal</th></tr></thead>' +
      '<tbody>' + items + '</tbody></table></div>' +
      '<div class="order-meta">' +
      deliveryBlock +
      (order.delivery_note ? '<div class="small muted" style="margin-top:4px;">Order note: ' + esc(order.delivery_note) + '</div>' : '') +
      (order.delivery_courier_name
        ? '<div class="small" style="margin-top:4px;">Courier: ' + esc(order.delivery_courier_name) + (order.delivery_courier_phone ? ' · ' + esc(order.delivery_courier_phone) : '') + '</div>'
        : '') +
      '<div class="order-total"><div class="stat-line"><span>Subtotal</span><strong>' + money(order.subtotal) + ' ETB</strong></div>' +
      '<div class="stat-line"><span>Delivery fee</span><strong>' + (Number(order.delivery_fee) > 0 ? money(order.delivery_fee) + ' ETB' : 'Free') + '</strong></div>' +
      '<div class="stat-line total-line"><span>Grand total</span><strong>' + money(order.total) + ' ETB</strong></div>' +
      (Number(order.vat_amount) > 0 ? '<div class="small muted">Includes VAT ' + money(order.vat_amount) + ' ETB</div>' : '') +
      '</div></div>' +
      '<div class="btn-row" style="margin-top:10px;">' + actions + '</div>' +
      bankBlockHtml(order) +
      '</div>'
    );
  }

  function renderOrders(orders, offline) {
    if (!ordersBox) return;
    if (!orders.length) {
      ordersBox.innerHTML =
        (offline ? '<p class="muted">You are offline. No saved orders on this device.</p>' : '') +
        '<p class="muted">You have no orders yet. Add medicines from the gallery and submit your order.</p>';
      if (ordersSummary) ordersSummary.textContent = '';
      return;
    }
    ordersBox.innerHTML =
      (offline ? '<p class="muted small">Showing saved orders. New changes appear when the internet returns.</p>' : '') +
      orders.map(orderHtml).join('');
    if (ordersSummary) ordersSummary.textContent = orders.length + ' order(s)';
  }

  async function loadOrders() {
    renderCartCount();
    if (!ordersBox) return;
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

  /* ---------- order tracking detail ---------- */

  function proofStatusBadge(status) {
    return UI ? UI.badge(status) : '<span class="badge">' + esc(status) + '</span>';
  }

  function showTrackModal(o) {
    var proofs = (o.proofs || [])
      .map(function (p) {
        return (
          '<div class="proof-item">' +
          '<strong>Ref ' + esc(p.bank_reference) + '</strong> · ' + money(p.amount) + ' ETB · ' + proofStatusBadge(p.status) +
          '<br><span class="muted small">' + esc(UI.formatDate(p.created_at, true)) + ' · ' + esc(p.original_name || 'proof file') + '</span>' +
          (p.description ? '<br><span class="muted small">Description: ' + esc(p.description) + '</span>' : '') +
          (p.has_file
            ? ' · <a href="/api/customer/orders/' + o.id + '/payment-proofs/' + p.id + '/file" target="_blank" rel="noopener">View receipt</a>'
            : '') +
          (p.staff_note ? '<br><span class="small">Staff note: ' + esc(p.staff_note) + '</span>' : '') +
          '</div>'
        );
      })
      .join('');
    var items = (o.items || [])
      .map(function (item) {
        return (
          '<tr><td>' + esc(item.medicine_name) + '</td>' +
          '<td class="nowrap">' + money(item.unit_price) + ' ETB</td>' +
          '<td class="nowrap">' + item.quantity + '</td>' +
          '<td class="nowrap text-right">' + money(item.subtotal) + ' ETB</td></tr>'
        );
      })
      .join('');
    var history = (o.history || [])
      .map(function (h) {
        return (
          '<li><span class="tracker-dot"></span><div><strong>' + esc(String(h.status).replace(/_/g, ' ')) + '</strong>' +
          '<div class="small muted">' + esc(UI.formatDate(h.created_at, true)) + (h.changed_by_name ? ' · ' + esc(h.changed_by_name) : '') + '</div>' +
          (h.note ? '<div class="small">' + esc(h.note) + '</div>' : '') +
          '</div></li>'
        );
      })
      .join('');
    var isPickup = o.fulfillment === 'pickup';
    var html =
      '<div class="grid three-col">' +
      '<div class="mini-stat"><div class="label">Order status</div><div class="value">' + statusBadge(o) + '</div>' +
      '<div class="note">' + esc(methodLabel(o.payment_method)) + ' · ' + (isPickup ? 'Pickup' : 'Delivery') + '</div></div>' +
      '<div class="mini-stat"><div class="label">Payment</div><div class="value">' + paymentBadge(o) + '</div>' +
      '<div class="note">Total ' + money(o.total) + ' ETB</div></div>' +
      '<div class="mini-stat"><div class="label">Placed</div><div class="value small">' + esc(UI.formatDate(o.created_at, true)) + '</div>' +
      '<div class="note">' + esc(o.order_no) + '</div></div>' +
      '</div>' +
      (UI && UI.orderTracker ? UI.orderTracker(o) : '') +
      '<div class="section-title"><h2>Payment information</h2></div>' +
      '<div class="form-grid">' +
      '<div class="stat-line"><span>Subtotal</span><strong>' + money(o.subtotal) + ' ETB</strong></div>' +
      '<div class="stat-line"><span>Delivery fee</span><strong>' + (Number(o.delivery_fee) > 0 ? money(o.delivery_fee) + ' ETB' : 'Free') + '</strong></div>' +
      '<div class="stat-line"><span>VAT included</span><strong>' + money(o.vat_amount) + ' ETB</strong></div>' +
      '<div class="stat-line"><span>Grand total</span><strong>' + money(o.total) + ' ETB</strong></div>' +
      '</div>' +
      (o.payment_method === 'bank_transfer'
        ? '<div style="margin-top:8px;">' + (proofs || '<p class="muted small">No receipt uploaded yet. Upload your receipt in the order card.</p>') + '</div>'
        : '') +
      '<div class="section-title"><h2>' + (isPickup ? 'Pickup information' : 'Delivery information') + '</h2></div>' +
      '<div class="notice notice-block">' +
      (isPickup
        ? '<strong>Pickup at ' + esc(pharmacyConfig.name || 'Biftu Pharmacy') + '</strong><br>' +
          esc(o.delivery_name) + ' · ' + esc(o.delivery_phone)
        : '<strong>' + esc(o.delivery_name) + '</strong> · ' + esc(o.delivery_phone) + '<br>' +
          esc(o.delivery_city) + ', ' + esc(o.delivery_area) + '<br>' + esc(o.delivery_address)) +
      (o.delivery_note ? '<br><span class="muted">Note: ' + esc(o.delivery_note) + '</span>' : '') +
      (o.delivery_courier_name
        ? '<br><strong>Courier:</strong> ' + esc(o.delivery_courier_name) + (o.delivery_courier_phone ? ' · ' + esc(o.delivery_courier_phone) : '')
        : '') +
      '</div>' +
      '<div class="section-title"><h2>Medicines</h2></div>' +
      '<div class="table-wrap"><table class="data compact"><thead><tr><th>Medicine</th><th>Unit price</th><th>Qty</th><th class="text-right">Subtotal</th></tr></thead>' +
      '<tbody>' + items + '</tbody></table></div>' +
      '<div class="section-title"><h2>Status history</h2></div>' +
      '<ul class="track-history">' + (history || '<li class="muted small">No history yet.</li>') + '</ul>';

    var modal = UI.openModal({
      title: 'Order ' + o.order_no,
      className: 'wide',
      body: html,
      footer: '<button class="btn secondary" type="button" data-act="close">Close</button>',
    });
    var closeBtn = modal.querySelector('[data-act="close"]');
    if (closeBtn) closeBtn.addEventListener('click', UI.closeModal);
  }

  async function openTrack(orderId) {
    try {
      var res = await fetch('/api/customer/orders/' + orderId, { credentials: 'same-origin' });
      if (res.status === 401) {
        window.location.replace('/customer-signin.html');
        return;
      }
      var body = await res.json().catch(function () {
        return null;
      });
      if (!res.ok) throw new Error((body && body.message) || 'The order could not be loaded.');
      showTrackModal(body.data);
    } catch (err) {
      toast(err.message || 'The order could not be loaded.', 'error');
    }
  }

  if (ordersBox) {
    ordersBox.addEventListener('click', async function (event) {
      var btn = event.target.closest('button');
      if (!btn || ordersBusy) return;
      var trackId = btn.getAttribute('data-track');
      var payId = btn.getAttribute('data-pay');
      var cancelId = btn.getAttribute('data-cancel');
      var proofId = btn.getAttribute('data-proof');

      if (trackId) {
        openTrack(trackId);
        return;
      }

      if (proofId) {
        var refInput = document.getElementById('proof-ref-' + proofId);
        var amtInput = document.getElementById('proof-amt-' + proofId);
        var descInput = document.getElementById('proof-desc-' + proofId);
        var fileInput = document.getElementById('proof-file-' + proofId);
        var bankRef = refInput ? refInput.value.trim() : '';
        var file = fileInput && fileInput.files && fileInput.files[0];
        if (bankRef.length < 3) {
          showOrderNotice('Enter the bank reference from your transfer.', 'error');
          return;
        }
        if (!file) {
          showOrderNotice('Choose the receipt file (JPG, PNG, WEBP or PDF).', 'error');
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          showOrderNotice('The proof file must be 5 MB or smaller.', 'error');
          return;
        }
        if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) {
          showOrderNotice('Upload a JPG, PNG, WEBP or PDF file.', 'error');
          return;
        }
        ordersBusy = true;
        btn.disabled = true;
        btn.textContent = 'Submitting…';
        try {
          var proofQuery = new URLSearchParams({ bank_reference: bankRef, filename: file.name });
          if (amtInput && amtInput.value !== '') proofQuery.set('amount', amtInput.value);
          if (descInput && descInput.value.trim()) proofQuery.set('description', descInput.value.trim());
          var pRes = await fetch('/api/customer/orders/' + proofId + '/payment-proof?' + proofQuery.toString(), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            body: file,
          });
          var pBody = await pRes.json().catch(function () {
            return null;
          });
          if (!pRes.ok) {
            var pDetail = pBody && pBody.errors && pBody.errors[0] && pBody.errors[0].message;
            showOrderNotice(pDetail || (pBody && pBody.message) || 'The proof could not be submitted.', 'error');
          } else {
            showOrderNotice('Payment proof submitted. Staff will verify it.', 'ok');
          }
        } catch (err) {
          showOrderNotice('The server did not answer. Check your internet connection.', 'error');
        }
        ordersBusy = false;
        loadOrders();
        loadNotifications();
        return;
      }

      if (payId) {
        ordersBusy = true;
        btn.disabled = true;
        btn.textContent = 'Starting payment…';
        try {
          var res = await fetch('/api/customer/orders/' + payId + '/pay', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
          });
          var body = await res.json().catch(function () {
            return null;
          });
          if (res.ok && body && body.data && body.data.checkout_url) {
            window.location.href = body.data.checkout_url;
            return;
          }
          showOrderNotice((body && body.message) || 'Payment could not start.', 'error');
        } catch (err) {
          showOrderNotice('The server did not answer. Check your internet connection.', 'error');
        }
        ordersBusy = false;
        btn.disabled = false;
        btn.textContent = 'Pay now';
        return;
      }

      if (cancelId) {
        if (!window.confirm('Cancel this order?')) return;
        ordersBusy = true;
        try {
          var cRes = await fetch('/api/customer/orders/' + cancelId + '/cancel', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
          });
          var cBody = await cRes.json().catch(function () {
            return null;
          });
          if (!cRes.ok) showOrderNotice((cBody && cBody.message) || 'The order could not be cancelled.', 'error');
          else showOrderNotice('Order cancelled.', 'ok');
        } catch (err) {
          showOrderNotice('The server did not answer. Check your internet connection.', 'error');
        }
        ordersBusy = false;
        loadOrders();
      }
    });
  }

  /* Keep notifications and order tracking in sync while the page stays open. */
  window.setInterval(function () {
    if (!navigator.onLine) return;
    loadNotifications();
    if (ordersPopup && !ordersPopup.classList.contains('hidden') && !ordersBusy && !submitting) loadOrders();
  }, 30000);

  window.addEventListener('biftu-queue', renderQueued);
  window.addEventListener('biftu-synced', function () {
    renderQueued();
    loadOrders();
  });
  window.addEventListener('biftu-sync-error', function () {
    toast('An offline order could not be sent. Open All Orders to check it.', 'error');
  });

  async function boot() {
    renderQueued();
    renderCartCount();
    await loadProfile();
    loadGallery();
    await loadPaymentConfig();
    showFulfillmentInfo();
    loadOrders();
    loadNotifications(false);
  }

  boot();
})();
