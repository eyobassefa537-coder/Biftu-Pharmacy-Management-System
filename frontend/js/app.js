/*
 * Biftu Pharmacy Management System
 * Dashboard shell: session check, navigation and the view router.
 * Loaded after js/ui.js and the view scripts.
 */
(function () {
  var UI = window.BiftuUI;
  var sidebar = document.getElementById('sidebar');
  var menuBtn = document.getElementById('menu-btn');
  var logoutBtn = document.getElementById('logout-btn');
  var view = document.getElementById('view');

  var ROUTES = {
    dashboard: { title: 'Dashboard', sub: 'Overview of today', render: 'dashboard' },
    medicines: { title: 'Medicines', sub: 'Catalog, prices and minimum stock', render: 'medicines' },
    pos: { title: 'New sale', sub: 'Sell medicine and update stock', render: 'pos' },
    sales: { title: 'Sales history', sub: 'Receipts and cancellations', render: 'sales' },
    returns: { title: 'Returns', sub: 'Returned medicine and refunds', render: 'returns' },
    inventory: { title: 'Inventory', sub: 'Stock levels, expiry and alerts', render: 'inventory' },
    stock: { title: 'Stock movements', sub: 'Every stock change with its reason', render: 'stock' },
    suppliers: { title: 'Suppliers', sub: 'Who you buy from', render: 'suppliers' },
    purchases: { title: 'Purchases', sub: 'Received stock and invoice numbers', render: 'purchases' },
    reports: { title: 'Reports', sub: 'Inventory, sales and printing', render: 'reports' },
  };

  function currentRoute() {
    var hash = (window.location.hash || '').replace('#', '');
    return ROUTES[hash] ? hash : 'dashboard';
  }

  function setActiveNav(route) {
    document.querySelectorAll('.nav a[data-view]').forEach(function (link) {
      link.classList.toggle('active', link.getAttribute('data-view') === route);
    });
  }

  async function render() {
    var route = currentRoute();
    var conf = ROUTES[route];
    setActiveNav(route);

    var titleEl = document.getElementById('page-title');
    var subEl = document.getElementById('page-sub');
    if (route === 'dashboard') {
      titleEl.textContent = 'Hello, ' + ((UI.state.user && UI.state.user.full_name) || 'there').split(' ')[0];
      subEl.textContent = conf.sub;
    } else {
      titleEl.textContent = conf.title;
      subEl.textContent = conf.sub;
    }
    document.title = conf.title + ' | Biftu Pharmacy Management System';

    if (sidebar && sidebar.classList.contains('open')) sidebar.classList.remove('open');

    var fn = window.BiftuViews[conf.render];
    view.innerHTML = '<div class="empty">Loading…</div>';
    if (!fn) {
      view.innerHTML = '<div class="empty">This page is not ready.</div>';
      return;
    }
    try {
      await fn(view);
    } catch (err) {
      if (err.status === 403) {
        view.innerHTML =
          '<div class="card"><div class="card-body empty">Your role does not allow this page.</div></div>';
        return;
      }
      view.innerHTML = '<div class="card"><div class="card-body empty">' + UI.esc(err.message) + '</div></div>';
    }
  }

  window.addEventListener('hashchange', function () {
    render();
  });

  if (menuBtn && sidebar) {
    menuBtn.addEventListener('click', function () {
      sidebar.classList.toggle('open');
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
        .catch(function () {})
        .then(function () {
          window.location.replace('/');
        });
    });
  }

  /* Start: check the session, then draw the page. */
  UI.api('/api/auth/me')
    .then(function (body) {
      if (!body || !body.user) {
        window.location.replace('/');
        return;
      }
      UI.state.user = body.user;
      UI.state.permissions = body.permissions || [];

      if (body.user.must_change_password) {
        window.location.replace('/password.html');
        return;
      }

      var name = body.user.full_name || body.user.username;
      document.getElementById('user-name').textContent = name;
      document.getElementById('user-role').textContent = body.user.role;
      document.getElementById('user-avatar').textContent = name.charAt(0).toUpperCase();
      document.getElementById('today-pill').textContent = new Date().toLocaleDateString('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });

      document.querySelectorAll('[data-perm]').forEach(function (el) {
        if (!UI.can(el.getAttribute('data-perm'))) el.classList.add('hidden');
      });

      render();
    })
    .catch(function () {
      window.location.replace('/');
    });
})();
