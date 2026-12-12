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
      received: ['ok', 'Received'],
      draft: ['', 'Draft'],
      active: ['ok', 'Active'],
      inactive: ['', 'Disabled'],
    };
    var item = map[status] || ['', status || '—'];
    return '<span class="badge ' + item[0] + '">' + esc(item[1]) + '</span>';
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
    pager: pager,
    state: state,
    print: function () {
      window.print();
    },
  };

  window.BiftuViews = window.BiftuViews || {};
})();
