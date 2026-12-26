/* Notifications: live stock, expiry, purchase and security notices. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var GROUPS = [
    { key: 'all', label: 'All' },
    { key: 'orders', label: 'Orders' },
    { key: 'stock', label: 'Stock' },
    { key: 'expiry', label: 'Expiry' },
    { key: 'purchase', label: 'Purchases' },
    { key: 'security', label: 'Security' },
    { key: 'change', label: 'Stock changes' },
  ];

  var KINDS = {
    orders: ['payment_verification', 'new_order'],
    stock: ['low_stock', 'out_of_stock'],
    expiry: ['expiring', 'expired'],
    purchase: ['pending_purchase'],
    security: ['security'],
    change: ['inventory_change'],
  };

  window.BiftuViews.notifications = async function (container) {
    var active = 'all';
    var data = null;

    container.innerHTML = '<div class="card"><div class="empty">Loading…</div></div>';

    try {
      data = await UI.api('/api/notifications');
    } catch (err) {
      container.innerHTML = '<div class="card"><div class="empty">' + UI.esc(err.message) + '</div></div>';
      return;
    }

    container.innerHTML =
      '<div class="tabs no-print" id="no-tabs"></div>' +
      '<div class="card"><div class="card-head"><h3 id="no-title">Notifications</h3><div class="spacer"></div>' +
      '<span class="muted small" id="no-summary"></span></div>' +
      '<div class="card-body" id="no-list"></div></div>';

    var tabs = container.querySelector('#no-tabs');
    var list = container.querySelector('#no-list');
    var title = container.querySelector('#no-title');
    var summary = container.querySelector('#no-summary');

    function items(group) {
      if (group === 'all') return data.items;
      var kinds = KINDS[group] || [];
      return data.items.filter(function (item) {
        return kinds.indexOf(item.kind) !== -1;
      });
    }

    function renderTabs() {
      tabs.innerHTML = GROUPS.map(function (group) {
        var count = items(group.key).length;
        return (
          '<button class="tab' + (active === group.key ? ' active' : '') + '" type="button" data-group="' + group.key + '">' +
          group.label + ' <span class="tab-count">' + count + '</span></button>'
        );
      }).join('');
      tabs.querySelectorAll('[data-group]').forEach(function (tab) {
        tab.addEventListener('click', function () {
          active = tab.getAttribute('data-group');
          renderTabs();
          renderList();
        });
      });
    }

    function renderList() {
      var rows = items(active);
      var group = GROUPS.find(function (g) { return g.key === active; });
      title.textContent = group ? group.label : 'Notifications';
      summary.textContent = rows.length + ' notice(s) · ' + (data.counts.total || 0) + ' in total';
      if (rows.length === 0) {
        list.innerHTML = '<div class="empty">Nothing needs your attention in this group. Good work.</div>';
        return;
      }
      list.innerHTML =
        '<div class="notice-list">' +
        rows
          .map(function (item) {
            return (
              '<div class="notice notice-' + UI.esc(item.severity) + '">' +
              '<div class="notice-body"><div class="notice-title">' + UI.esc(item.title) + '</div>' +
              '<div class="notice-detail">' + UI.esc(item.detail) + '</div></div>' +
              (item.action
                ? '<a class="btn secondary small" href="' + UI.esc(item.action.view) + '">' + UI.esc(item.action.label) + '</a>'
                : '') +
              '</div>'
            );
          })
          .join('') +
        '</div>' +
        '<p class="muted small">Every notice is read from the live data. It disappears when the problem is fixed.</p>';
    }

    renderTabs();
    renderList();
  };
})();
