/*
 * Shared customer helpers: shopping cart, offline order queue and small
 * local caches. The cart and the queue live in this browser only.
 * The server still checks stock and recalculates every price and total.
 */
(function () {
  var CART_KEY = 'biftu.cart';
  var QUEUE_KEY = 'biftu.orders.queue';
  var PROFILE_KEY = 'biftu.profile';
  var ORDERS_KEY = 'biftu.orders.cache';
  var CATALOG_KEY = 'biftu.catalog';

  function read(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      /* Storage full or blocked: the page still works for this visit. */
    }
  }

  function money(value) {
    return Number(Number(value || 0).toFixed(2));
  }

  function items() {
    var list = read(CART_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function saveCart(list) {
    write(CART_KEY, list);
    window.dispatchEvent(new CustomEvent('biftu-cart'));
  }

  function add(med, qty) {
    var list = items();
    var found = list.find(function (item) {
      return Number(item.id) === Number(med.id);
    });
    var stock = Number(med.stock_quantity) || 0;
    if (stock <= 0) return;
    if (found) {
      found.quantity = Math.min(stock, found.quantity + (qty || 1));
    } else {
      list.push({
        id: med.id,
        name: med.name,
        generic_name: med.generic_name || '',
        strength: med.strength || '',
        dosage_form: med.dosage_form || '',
        unit: med.unit || '',
        selling_price: money(med.selling_price),
        stock_quantity: stock,
        image_url: med.image_url || '',
        quantity: Math.max(1, Math.min(stock, qty || 1)),
      });
    }
    saveCart(list);
  }

  function setQty(id, quantity) {
    var list = items();
    var found = list.find(function (item) {
      return Number(item.id) === Number(id);
    });
    if (!found) return;
    var qty = Math.trunc(Number(quantity) || 0);
    if (qty <= 0) {
      list = list.filter(function (item) {
        return Number(item.id) !== Number(id);
      });
    } else {
      found.quantity = Math.min(Number(found.stock_quantity) || qty, qty);
    }
    saveCart(list);
  }

  function remove(id) {
    saveCart(
      items().filter(function (item) {
        return Number(item.id) !== Number(id);
      })
    );
  }

  function clear() {
    saveCart([]);
  }

  function count() {
    return items().reduce(function (sum, item) {
      return sum + Number(item.quantity || 0);
    }, 0);
  }

  function total() {
    return money(
      items().reduce(function (sum, item) {
        return sum + Number(item.selling_price) * Number(item.quantity);
      }, 0)
    );
  }

  /* ---------- offline order queue ---------- */

  function queue() {
    var list = read(QUEUE_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function enqueue(entry) {
    var list = queue();
    if (!list.some(function (item) { return item.reference === entry.reference; })) {
      list.push(entry);
    }
    write(QUEUE_KEY, list);
    window.dispatchEvent(new CustomEvent('biftu-queue'));
  }

  function dequeue(reference) {
    write(
      QUEUE_KEY,
      queue().filter(function (item) {
        return item.reference !== reference;
      })
    );
    window.dispatchEvent(new CustomEvent('biftu-queue'));
  }

  function newReference() {
    if (window.crypto && window.crypto.randomUUID) return 'web-' + window.crypto.randomUUID();
    return 'web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  /*
   * Send queued orders. The same client_reference is sent again, so the server
   * answers a repeat with the first order and never makes a second order.
   */
  async function syncQueue() {
    var pending = queue();
    if (!pending.length || !navigator.onLine) return { synced: 0, failed: 0 };
    var synced = 0;
    var failed = 0;
    for (var i = 0; i < pending.length; i += 1) {
      var entry = pending[i];
      try {
        var res = await fetch('/api/customer/orders', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry.body),
        });
        if (res.ok) {
          dequeue(entry.reference);
          synced += 1;
        } else if (res.status === 401 || res.status === 429 || res.status >= 500) {
          failed += 1;
        } else {
          /* The server refused the order for good (for example stock ran out
             while offline). Drop it from the queue and tell the customer. */
          dequeue(entry.reference);
          failed += 1;
          try {
            window.dispatchEvent(
              new CustomEvent('biftu-sync-error', { detail: { reference: entry.reference } })
            );
          } catch (e) { /* ignore */ }
        }
      } catch (err) {
        failed += 1;
        break;
      }
    }
    return { synced: synced, failed: failed };
  }

  window.BiftuCart = {
    items: items,
    add: add,
    setQty: setQty,
    remove: remove,
    clear: clear,
    count: count,
    total: total,
    queue: queue,
    enqueue: enqueue,
    dequeue: dequeue,
    syncQueue: syncQueue,
    newReference: newReference,
    profile: function () { return read(PROFILE_KEY, null); },
    saveProfile: function (profile) { write(PROFILE_KEY, profile); },
    catalog: function () { return read(CATALOG_KEY, null); },
    saveCatalog: function (list) { write(CATALOG_KEY, list); },
    ordersCache: function () { return read(ORDERS_KEY, null); },
    saveOrdersCache: function (value) { write(ORDERS_KEY, value); },
  };
})();
