/*
 * Biftu Pharmacy Management System
 * Shared helpers for every dashboard view: API calls, toasts, modals,
 * badges, pagination and printing. Load this file before the view scripts.
 */
(function () {
  var modalRoot = null;
  var toasts = null;

  var state = { user: null, permissions: [] };

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(value) {
    return Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatDate(value, withTime) {
    if (!value) return '—';
    var text = String(value).replace('T', ' ');
    return withTime ? text.slice(0, 16) : text.slice(0, 10);
  }

  function can(permission) {
    return state.permissions.indexOf(permission) !== -1;
  }

  async function api(path, options) {
    if (window.BiftuAdminOffline && window.BiftuAdminOffline.request) {
      return window.BiftuAdminOffline.request(path, options || {});
    }
    var opts = options || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

    var res = await fetch(path, init);
    var body = null;
    try {
      body = await res.json();
    } catch (err) {
      body = null;
    }

    if (!res.ok) {
      if (res.status === 401) window.location.replace('/');
      var error = new Error((body && body.message) || 'The server did not accept the request.');
      error.status = res.status;
      error.data = body || {};
      throw error;
    }
    return body;
  }

  function toast(message, type) {
    if (!toasts) toasts = document.getElementById('toasts');
    if (!toasts) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = message;
    toasts.appendChild(el);
    window.setTimeout(function () {
      el.remove();
    }, 4200);
  }

  function closeModal() {
    if (!modalRoot) modalRoot = document.getElementById('modal-root');
    if (modalRoot) modalRoot.innerHTML = '';
    document.body.style.overflow = '';
  }

  function openModal(options) {
    if (!modalRoot) modalRoot = document.getElementById('modal-root');
    var opt = options || {};
    closeModal();
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML =
      '<div class="modal ' + (opt.className || '') + '" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + esc(opt.title || '') + '</h3>' +
      '<button class="close" type="button" aria-label="Close">&times;</button></div>' +
      '<div class="modal-body">' + (opt.body || '') + '</div>' +
      (opt.footer ? '<div class="modal-foot no-print">' + opt.footer + '</div>' : '') +
      '</div>';
    modalRoot.appendChild(backdrop);
    document.body.style.overflow = 'hidden';

    backdrop.querySelector('.close').addEventListener('click', closeModal);
    backdrop.addEventListener('mousedown', function (event) {
      if (event.target === backdrop) closeModal();
    });
    document.addEventListener(
      'keydown',
      function onKey(event) {
        if (event.key === 'Escape') {
          closeModal();
          document.removeEventListener('keydown', onKey);
        }
      },
      { once: false }
    );

    return backdrop.querySelector('.modal');
  }

  function confirmDialog(message, label) {
    return new Promise(function (resolve) {
      var modal = openModal({
        title: 'Please confirm',
        className: 'narrow',
        body: '<p>' + esc(message) + '</p>',
        footer:
          '<button class="btn secondary" type="button" data-act="no">Cancel</button>' +
          '<button class="btn danger" type="button" data-act="yes">' + esc(label || 'Continue') + '</button>',
      });
      modal.querySelector('[data-act="no"]').addEventListener('click', function () {
        closeModal();
        resolve(false);
      });
      modal.querySelector('[data-act="yes"]').addEventListener('click', function () {
        closeModal();
        resolve(true);
      });
    });
  }

  function badge(status) {
    var map = {
      in_stock: ['ok', 'In stock'],
      low_stock: ['warn', 'Low stock'],
      out_of_stock: ['danger', 'Out of stock'],
      expired: ['danger', 'Expired'],
      expiring: ['warn', 'Expiring soon'],
      completed: ['ok', 'Completed'],
      cancelled: ['danger', 'Cancelled'],
      returned: ['info', 'Returned'],
      pending_review: ['warn', 'To review'],
      pending: ['warn', 'Pending'],
      approved: ['ok', 'Approved'],
      preparing: ['warn', 'Preparing'],
      ready: ['info', 'Ready'],
      out_for_delivery: ['info', 'Out for delivery'],
      rejected: ['danger', 'Rejected'],
      delivered: ['ok', 'Delivered'],
      paid: ['ok', 'Paid'],
      unpaid: ['warn', 'Unpaid'],
      payment_pending: ['warn', 'Payment pending'],
      pending_payment: ['warn', 'Pending payment'],
      payment_verification: ['warn', 'Payment verification'],
      payment_approved: ['ok', 'Payment approved'],
      payment_rejected: ['danger', 'Payment rejected'],
      pending_verification: ['warn', 'Proof to verify'],
      submitted: ['warn', 'Submitted'],
      verified: ['ok', 'Verified'],
      failed: ['danger', 'Payment failed'],
      refunded: ['info', 'Refunded'],
      online: ['info', 'Pay online'],
      bank_transfer: ['info', 'Bank transfer'],
      pickup: ['', 'Pay at pickup'],
      received: ['ok', 'Received'],
      draft: ['', 'Draft'],
      active: ['ok', 'Active'],
      inactive: ['', 'Disabled'],
    };
    var item = map[status] || ['', status || '—'];
    return '<span class="badge ' + item[0] + '">' + esc(item[1]) + '</span>';
  }

  function methodLabel(method) {
    if (method === 'online') return 'Pay online';
    if (method === 'bank_transfer') return 'Bank transfer';
    return 'Pay at pickup';
  }

  function paymentBadge(order) {
    if (order.payment_status === 'pending') return badge('payment_pending');
    return badge(order.payment_status || 'unpaid');
  }

  /* The pharmacy bank account from settings. Never a made-up account. */
  function bankAccountHtml(bank) {
    var b = bank || {};
    if (!b.configured) {
      return '<span class="muted">Bank account details are not set up yet. Contact the pharmacy.</span>';
    }
    return 'Bank: ' + esc(b.bank_name) +
      '<br>Account name: ' + esc(b.bank_account_name || '—') +
      '<br>Account number: ' + esc(b.bank_account_number) +
      (b.bank_branch ? '<br>Branch: ' + esc(b.bank_branch) : '') +
      (b.bank_transfer_instructions ? '<br>' + esc(b.bank_transfer_instructions) : '');
  }

  /* ---------- customer order status and tracking ---------- */

  var TRACK_STEPS = [
    'Order placed',
    'Payment verified',
    'Preparing',
    'Ready',
    'Out for delivery',
    'Delivered',
  ];

  function customerStatusBadge(order) {
    var stage = (order && (order.customer_status || order.status)) || 'pending_payment';
    return badge(stage);
  }

  function trackIndex(order) {
    var stage = order && (order.customer_status || order.status);
    var payment = order && order.payment_status;
    if (stage === 'delivered') return 5;
    if (stage === 'out_for_delivery') return 4;
    if (stage === 'ready') return 3;
    if (stage === 'preparing') return 2;
    if (stage === 'payment_approved' || stage === 'approved' || payment === 'paid') return 1;
    return 0;
  }

  function orderTracker(order) {
    var stage = order && (order.customer_status || order.status);
    if (stage === 'cancelled' || stage === 'rejected') {
      return (
        '<div class="tracker-stopped">' +
        esc(stage === 'cancelled' ? 'This order was cancelled.' : 'This order was rejected by the pharmacy.') +
        '</div>'
      );
    }
    var current = trackIndex(order);
    return (
      '<ol class="tracker" aria-label="Order progress">' +
      TRACK_STEPS.map(function (label, index) {
        var cls = index < current ? 'done' : index === current ? 'done current' : '';
        return (
          '<li class="' + cls + '"><span class="tracker-dot"></span>' +
          '<span class="tracker-label">' + esc(label) + '</span></li>'
        );
      }).join('') +
      '</ol>'
    );
  }

  function pager(result, onPage) {
    var wrap = document.createElement('div');
    wrap.className = 'pager';
    wrap.innerHTML =
      '<span>Page ' + result.page + ' of ' + result.pages + ' · ' + result.total + ' record' +
      (result.total === 1 ? '' : 's') + '</span>' +
      '<button class="ghost-btn" type="button" data-page="prev"' +
      (result.page <= 1 ? ' disabled' : '') + '>Previous</button>' +
      '<button class="ghost-btn" type="button" data-page="next"' +
      (result.page >= result.pages ? ' disabled' : '') + '>Next</button>';
    wrap.querySelector('[data-page="prev"]').addEventListener('click', function () {
      if (result.page > 1) onPage(result.page - 1);
    });
    wrap.querySelector('[data-page="next"]').addEventListener('click', function () {
      if (result.page < result.pages) onPage(result.page + 1);
    });
    return wrap;
  }

  function medicineImage(med, size) {
    var src = (med && (med.image_url || med.image)) || '/images/medicine-placeholder.svg';
    var alt = med ? (med.name || 'Medicine') : 'Medicine';
    var cls = size ? 'med-img med-img-' + size : 'med-img';
    return '<img class="' + cls + '" src="' + esc(src) + '" alt="' + esc(alt) + '" loading="lazy" data-med-img="1">';
  }

  /* A broken image shows the placeholder once. A listener is used because
     the Content-Security-Policy blocks inline onerror attributes. */
  var PLACEHOLDER = '/images/medicine-placeholder.svg';
  document.addEventListener(
    'error',
    function (event) {
      var img = event.target;
      if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-med-img')) return;
      img.removeAttribute('data-med-img');
      if (img.getAttribute('src') !== PLACEHOLDER) img.src = PLACEHOLDER;
    },
    true
  );

  window.BiftuUI = {
    esc: esc,
    money: money,
    formatDate: formatDate,
    can: can,
    api: api,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    confirm: confirmDialog,
    badge: badge,
    methodLabel: methodLabel,
    paymentBadge: paymentBadge,
    customerStatusBadge: customerStatusBadge,
    orderTracker: orderTracker,
    bankAccountHtml: bankAccountHtml,
    medicineImage: medicineImage,
    pager: pager,
    state: state,
    print: function () {
      window.print();
    },
  };

  window.BiftuViews = window.BiftuViews || {};
})();
