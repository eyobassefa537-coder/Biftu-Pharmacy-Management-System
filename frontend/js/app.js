/*
 * Biftu Pharmacy Management System
 * Dashboard shell: session check, navigation and the view router.
 * Loaded after js/ui.js and the view scripts.
 */
(function () {
  var UI = window.BiftuUI;
  var sidebar = document.getElementById('sidebar');
  var menuBtn = document.getElementById('menu-btn');
  var profileBtn = document.getElementById('profile-btn');
  var profileMenu = document.getElementById('profile-menu');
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
    analytics: { title: 'Sales analytics', sub: 'Best sellers, growth, VAT and profit', render: 'analytics' },
    orders: { title: 'Customer orders', sub: 'Online orders, delivery address and status', render: 'orders' },
    receipts: { title: 'Bank transfer receipts', sub: 'Uploaded receipts to verify', render: 'receipts' },
    customers: { title: 'Customers', sub: 'Registered customers and their purchases', render: 'customers' },
    notifications: { title: 'Notifications', sub: 'What needs attention now', render: 'notifications' },
    settings: { title: 'Settings', sub: 'Pharmacy details, TIN, VAT and receipts', render: 'settings' },
    staff: { title: 'Staff accounts', sub: 'Manage staff logins and roles', render: 'staff' },
    account: { title: 'My account & security', sub: 'Your profile, password and sessions', render: 'account' },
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

  var renderSeq = 0;

  async function render() {
    var seq = ++renderSeq;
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
    closeProfileMenu();

    var fn = window.BiftuViews[conf.render];
    /* Each render gets its own panel. A slower, older view finishes inside a
       detached panel, so it never overwrites the page the user opened last. */
    var panel = document.createElement('div');
    panel.innerHTML = '<div class="empty">Loading…</div>';
    view.innerHTML = '';
    view.appendChild(panel);
    if (!fn) {
      panel.innerHTML = '<div class="empty">This page is not ready.</div>';
      return;
    }
    try {
      await fn(panel);
    } catch (err) {
      if (seq !== renderSeq) return;
      if (err.status === 403) {
        panel.innerHTML =
          '<div class="card"><div class="card-body empty">Your role does not allow this page.</div></div>';
        return;
      }
      panel.innerHTML = '<div class="card"><div class="card-body empty">' + UI.esc(err.message) + '</div></div>';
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

  /* Both logout buttons, the sidebar one and the profile menu one, call the
     backend route. The session row is destroyed and the cookie is cleared. */
  async function logout() {
    closeProfileMenu();
    if (window.BiftuAdminOffline) {
      var pending = await window.BiftuAdminOffline.pendingCount();
      if (pending > 0) {
        var ok = await UI.confirm(
          'You have ' + pending + ' change(s) not synced yet. If you log out now they will be removed. Continue?',
          'Log out'
        );
        if (!ok) return;
      }
      await window.BiftuAdminOffline.clearLocalData();
    }
    fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
      .catch(function () {})
      .then(function () {
        window.location.replace('/');
      });
  }

  document.querySelectorAll('[data-logout]').forEach(function (btn) {
    btn.addEventListener('click', logout);
  });

  function closeProfileMenu() {
    if (!profileMenu || profileMenu.hidden) return;
    profileMenu.hidden = true;
    if (profileBtn) profileBtn.setAttribute('aria-expanded', 'false');
  }

  if (profileBtn && profileMenu) {
    profileBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      var open = profileMenu.hidden;
      profileMenu.hidden = !open;
      profileBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', function (event) {
      if (!profileMenu.hidden && !profileMenu.contains(event.target)) closeProfileMenu();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeProfileMenu();
    });
    profileMenu.addEventListener('click', function (event) {
      if (event.target.closest('a')) closeProfileMenu();
    });
  }

  /* The bell shows how many notices wait. It never blocks the page. */
  async function loadNotificationCount() {
    if (!UI.can('notifications.view')) return;
    try {
      var res = await UI.api('/api/notifications/count');
      var total = (res.counts && res.counts.total) || 0;
      ['bell-btn', 'nav-notice-count'].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.classList.toggle('hidden', total === 0);
        if (id === 'nav-notice-count' || id === 'bell-count') el.textContent = total > 99 ? '99+' : String(total);
      });
      var bell = document.getElementById('bell-btn');
      if (bell) bell.classList.remove('hidden');
      var count = document.getElementById('bell-count');
      if (count) count.classList.toggle('hidden', total === 0);
      var navCount = document.getElementById('nav-notice-count');
      if (navCount) navCount.classList.toggle('hidden', total === 0);
    } catch (err) {
      /* A quiet bell is better than an error on the dashboard. */
    }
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
      document.getElementById('menu-name').textContent = name;
      document.getElementById('menu-role').textContent = body.user.role;
      document.getElementById('today-pill').textContent = new Date().toLocaleDateString('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });

      document.querySelectorAll('[data-perm]').forEach(function (el) {
        if (!UI.can(el.getAttribute('data-perm'))) el.classList.add('hidden');
      });

      loadNotificationCount();
      render();
    })
    .catch(function () {
      window.location.replace('/');
    });
})();
