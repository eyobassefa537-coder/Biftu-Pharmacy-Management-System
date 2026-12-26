/*
 * Biftu Pharmacy Management System
 * Offline-first layer for the Admin Dashboard.
 *
 * - GET answers are saved in IndexedDB and used when the network is down.
 * - Writes made offline go into a queue and are sent in order when the
 *   connection returns.
 * - Every queued write carries one client_reference. A retry of the same
 *   change never makes a second sale, purchase or stock change.
 * - A 409 answer from the server is kept as a conflict for staff review.
 */
(function () {
  var DB_NAME = 'biftu-admin-offline';
  var DB_VERSION = 1;
  var CACHE_STORE = 'cache';
  var QUEUE_STORE = 'queue';

  var memory = { cache: {}, queue: [], nextId: 1 };
  var useMemory = !('indexedDB' in window);
  var dbPromise = null;
  var syncing = false;
  var banner = null;
  var UI = null;

  function ui() {
    if (!UI) UI = window.BiftuUI || null;
    return UI;
  }

  function esc(value) {
    var u = ui();
    if (u) return u.esc(value);
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function newReference() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'ref-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function round2(value) {
    return Math.round(Number(value || 0) * 100) / 100;
  }

  function openDb() {
    if (useMemory) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      var req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        useMemory = true;
        resolve(null);
        return;
      }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(QUEUE_STORE)) db.createObjectStore(QUEUE_STORE, { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        useMemory = true;
        resolve(null);
      };
    });
    return dbPromise;
  }

  function idbGet(store, key) {
    return openDb().then(function (db) {
      if (!db) {
        if (store === CACHE_STORE) return memory.cache[key] || null;
        return memory.queue.find(function (row) { return row.id === key; }) || null;
      }
      return new Promise(function (resolve, reject) {
        var req = db.transaction(store, 'readonly').objectStore(store).get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function idbAll(store) {
    return openDb().then(function (db) {
      if (!db) {
        if (store === CACHE_STORE) return Object.keys(memory.cache).map(function (k) { return memory.cache[k]; });
        return memory.queue.slice();
      }
      return new Promise(function (resolve, reject) {
        var req = db.transaction(store, 'readonly').objectStore(store).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function idbPut(store, value) {
    return openDb().then(function (db) {
      if (!db) {
        if (store === CACHE_STORE) {
          memory.cache[value.key] = value;
          return value.key;
        }
        if (value.id === undefined || value.id === null) {
          value.id = memory.nextId++;
          memory.queue.push(value);
        } else {
          var at = memory.queue.findIndex(function (row) { return row.id === value.id; });
          if (at === -1) memory.queue.push(value);
          else memory.queue[at] = value;
        }
        return value.id;
      }
      return new Promise(function (resolve, reject) {
        var req = db.transaction(store, 'readwrite').objectStore(store).put(value);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function idbDelete(store, key) {
    return openDb().then(function (db) {
      if (!db) {
        if (store === CACHE_STORE) delete memory.cache[key];
        else memory.queue = memory.queue.filter(function (row) { return row.id !== key; });
        return;
      }
      return new Promise(function (resolve, reject) {
        var req = db.transaction(store, 'readwrite').objectStore(store).delete(key);
        req.onsuccess = function () { resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function cacheGet(key) {
    return idbGet(CACHE_STORE, key).then(function (row) {
      return row ? row.value : null;
    });
  }

  function cacheSet(key, value) {
    return idbPut(CACHE_STORE, { key: key, value: value, at: Date.now() }).catch(function () {});
  }

  /* Update every saved medicine list after an offline stock change. */
  function updateCachedMedicines(updater) {
    return idbAll(CACHE_STORE)
      .then(function (rows) {
        var jobs = [];
        rows.forEach(function (row) {
          if (!row || !row.key) return;
          if (row.key.indexOf('GET /api/medicines') !== 0 && row.key.indexOf('PATH /api/medicines') !== 0) return;
          var body = row.value;
          if (!body || !Array.isArray(body.data)) return;
          var changed = false;
          body.data.forEach(function (med) {
            if (updater(med)) changed = true;
          });
          if (changed) jobs.push(cacheSet(row.key, body));
        });
        return Promise.all(jobs);
      })
      .catch(function () {});
  }

  function adjustCachedStockDelta(medicineId, delta) {
    var id = Number(medicineId);
    var change = Number(delta) || 0;
    if (!id || !change) return Promise.resolve();
    return updateCachedMedicines(function (med) {
      if (Number(med.id) !== id) return false;
      var next = Math.max(0, (Number(med.stock_quantity) || 0) + change);
      med.stock_quantity = next;
      med.stock_status = next <= 0 ? 'out_of_stock' : next <= (Number(med.min_stock_level) || 0) ? 'low_stock' : 'in_stock';
      return true;
    });
  }

  function queueList() {
    return idbAll(QUEUE_STORE).then(function (rows) {
      return rows.slice().sort(function (a, b) { return a.id - b.id; });
    });
  }

  function queueAdd(op) {
    var row = {
      method: op.method,
      path: op.path,
      body: op.body,
      label: op.label,
      created_at: new Date().toISOString(),
      status: 'pending',
      error: null,
      attempts: 0,
    };
    return idbPut(QUEUE_STORE, row).then(function (id) {
      row.id = id;
      notify();
      return row;
    });
  }

  function queueUpdate(id, patch) {
    return idbGet(QUEUE_STORE, id).then(function (row) {
      if (!row) return null;
      Object.keys(patch).forEach(function (key) {
        row[key] = patch[key];
      });
      return idbPut(QUEUE_STORE, row).then(function () {
        notify();
        return row;
      });
    });
  }

  function queueRemove(id) {
    return idbDelete(QUEUE_STORE, id).then(function () {
      notify();
    });
  }

  function parseJson(res) {
    return res.json().catch(function () { return null; });
  }

  function httpError(res, body) {
    var error = new Error((body && body.message) || 'The server did not accept the request.');
    error.status = res.status;
    error.data = body || {};
    return error;
  }

  function handle401(res) {
    if (res.status === 401) window.location.replace('/');
  }

  /* ---------- Offline answers for queued writes ---------- */

  async function offlineSale(body, ref) {
    var list = await cacheGet('PATH /api/medicines');
    var meds = (list && Array.isArray(list.data) && list.data) || [];
    var settingsRes = (await cacheGet('GET /api/settings/receipt')) || (await cacheGet('PATH /api/settings/receipt'));
    var info = (settingsRes && settingsRes.data) || {};
    var u = ui();
    var staffName = (u && u.state && u.state.user && (u.state.user.full_name || u.state.user.username)) || 'Offline staff';

    var items = (body.items || []).map(function (line) {
      var med = meds.find(function (m) { return Number(m.id) === Number(line.medicine_id); }) || {};
      var qty = Number(line.quantity) || 0;
      var price = Number(med.selling_price) || 0;
      return {
        medicine_id: Number(line.medicine_id),
        medicine_name: med.name || 'Medicine #' + line.medicine_id,
        medicine_code: med.code || '',
        batch_number: '',
        quantity: qty,
        unit_price: price,
        subtotal: round2(price * qty),
      };
    });

    var subtotal = round2(items.reduce(function (sum, item) { return sum + item.subtotal; }, 0));
    var discount = Math.min(Math.max(Number(body.discount) || 0, 0), subtotal);
    var total = round2(subtotal - discount);
    var vatRate = info.vat_registered ? Number(info.vat_rate) || 0 : 0;
    var vatAmount = vatRate > 0 ? round2((total * vatRate) / (100 + vatRate)) : 0;
    var createdAt = new Date().toISOString();
    var receiptNo = 'OFFLINE-' + String(ref).replace(/-/g, '').slice(0, 8).toUpperCase();

    var sale = {
      id: null,
      offline: true,
      client_reference: ref,
      receipt_no: receiptNo,
      status: 'completed',
      payment_status: 'paid',
      subtotal: subtotal,
      discount: discount,
      vat_rate: vatRate,
      vat_amount: vatAmount,
      subtotal_excl_vat: round2(total - vatAmount),
      total: total,
      note: body.note || null,
      created_at: createdAt,
      staff_name: staffName,
      items: items,
      payments: [{ method: body.payment_method || 'cash', amount: total }],
    };

    var stockUpdates = [];
    var alerts = [];
    items.forEach(function (item) {
      var med = meds.find(function (m) { return Number(m.id) === Number(item.medicine_id); }) || {};
      var previous = Number(med.stock_quantity) || 0;
      var remaining = Math.max(0, previous - item.quantity);
      var min = Number(med.min_stock_level) || 0;
      var status = remaining <= 0 ? 'Out of stock' : remaining <= min ? 'Low stock' : 'In stock';
      stockUpdates.push({
        medicine_id: item.medicine_id,
        name: item.medicine_name,
        code: med.code || '',
        quantity_sold: item.quantity,
        previous_stock: previous,
        remaining_stock: remaining,
        status: status,
      });
      if (remaining <= min) {
        alerts.push({
          type: remaining <= 0 ? 'out_of_stock' : 'low_stock',
          name: item.medicine_name,
          remaining_stock: remaining,
          min_stock_level: min,
        });
      }
    });

    return {
      data: sale,
      duplicate: false,
      offline: true,
      queued: true,
      stock_updates: stockUpdates,
      low_stock_alerts: alerts,
      message: 'Saved offline. It will sync when the connection returns.',
    };
  }

  function offlinePurchase(body, ref) {
    var poNumber = 'OFFLINE-' + String(ref).replace(/-/g, '').slice(0, 8).toUpperCase();
    return {
      data: {
        id: null,
        offline: true,
        client_reference: ref,
        po_number: poNumber,
        status: body.status || 'received',
        supplier_id: body.supplier_id,
        order_date: body.order_date,
        total: 0,
        items: body.items || [],
      },
      offline: true,
      queued: true,
      message: 'Saved offline. It will sync when the connection returns.',
    };
  }

  async function offlineOrderAction(pathname, body) {
    var id = Number(pathname.split('/')[3]);
    var map = { approve: 'approved', reject: 'rejected', deliver: 'delivered', cancel: 'cancelled' };
    var target = map[body.action] || body.action;
    var rows = await idbAll(CACHE_STORE);
    var jobs = [];
    rows.forEach(function (row) {
      if (!row || !row.key) return;
      if (row.key.indexOf('GET /api/orders') !== 0 && row.key.indexOf('PATH /api/orders') !== 0) return;
      var value = row.value;
      if (!value) return;
      var changed = false;
      if (Array.isArray(value.data)) {
        value.data.forEach(function (order) {
          if (Number(order.id) === id) {
            order.status = target;
            changed = true;
          }
        });
      } else if (value.data && Number(value.data.id) === id) {
        value.data.status = target;
        changed = true;
      }
      if (changed) jobs.push(cacheSet(row.key, value));
    });
    await Promise.all(jobs);
    return {
      data: { id: id, status: target, offline: true, queued: true },
      offline: true,
      queued: true,
      message: 'Saved offline. It will sync when the connection returns.',
    };
  }

  function labelFor(method, pathname, body) {
    if (method === 'POST' && pathname === '/api/sales') {
      return 'POS sale (' + ((body.items && body.items.length) || 0) + ' item(s))';
    }
    if (method === 'POST' && pathname === '/api/purchases') {
      return 'Purchase (' + (body.status === 'draft' ? 'draft' : 'received') + ')';
    }
    if (method === 'POST' && pathname === '/api/inventory/stock-in') return 'Stock in';
    if (method === 'POST' && pathname === '/api/inventory/adjust') return 'Stock adjustment';
    if (method === 'PATCH' && /^\/api\/orders\/\d+\/status$/.test(pathname)) {
      return 'Order #' + pathname.split('/')[3] + ' ' + (body.action || 'update');
    }
    return method + ' ' + pathname;
  }

  async function queueWrite(path, opts, method) {
    var pathname = path.split('?')[0];
    var body = opts.body ? JSON.parse(JSON.stringify(opts.body)) : {};
    var ref = body.client_reference || newReference();
    var synthetic = null;

    if (method === 'POST' && pathname === '/api/sales') {
      body.client_reference = ref;
      synthetic = await offlineSale(body, ref);
      await updateCachedMedicines(function (med) {
        var line = (body.items || []).find(function (item) { return Number(item.medicine_id) === Number(med.id); });
        if (!line) return false;
        var next = Math.max(0, (Number(med.stock_quantity) || 0) - (Number(line.quantity) || 0));
        med.stock_quantity = next;
        med.stock_status = next <= 0 ? 'out_of_stock' : next <= (Number(med.min_stock_level) || 0) ? 'low_stock' : 'in_stock';
        return true;
      });
    } else if (method === 'POST' && pathname === '/api/purchases') {
      body.client_reference = ref;
      synthetic = offlinePurchase(body, ref);
      if (body.status !== 'draft') {
        for (var i = 0; i < (body.items || []).length; i++) {
          var item = body.items[i];
          await adjustCachedStockDelta(item.medicine_id, Number(item.quantity) || 0);
        }
      }
    } else if (method === 'POST' && (pathname === '/api/inventory/stock-in' || pathname === '/api/inventory/adjust')) {
      body.client_reference = ref;
      synthetic = {
        data: { offline: true, queued: true, medicine_id: body.medicine_id },
        offline: true,
        queued: true,
        message: 'Saved offline. It will sync when the connection returns.',
      };
      var delta = pathname === '/api/inventory/stock-in' ? Number(body.quantity) : Number(body.quantity_change);
      await adjustCachedStockDelta(body.medicine_id, delta);
    } else if (method === 'PATCH' && /^\/api\/orders\/\d+\/status$/.test(pathname)) {
      synthetic = await offlineOrderAction(pathname, body);
    } else {
      throw new Error('This action needs a connection to the pharmacy server.');
    }

    await queueAdd({
      method: method,
      path: path,
      body: body,
      label: labelFor(method, pathname, body),
    });
    return synthetic;
  }

  /* ---------- Network request with offline fallback ---------- */

  async function request(path, options) {
    var opts = options || {};
    var method = (opts.method || 'GET').toUpperCase();
    var init = {
      method: method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

    if (method === 'GET') {
      try {
        var res = await fetch(path, init);
        var body = await parseJson(res);
        if (!res.ok) {
          /* The service worker answers 503 when it has no saved copy.
             Try the IndexedDB copy before giving up. */
          if (res.status !== 503) {
            handle401(res);
            throw httpError(res, body);
          }
        } else {
          cacheSet('GET ' + path, body);
          cacheSet('PATH ' + path.split('?')[0], body);
          return body;
        }
      } catch (err) {
        if (err && err.status) throw err;
      }
      var cached = await cacheGet('GET ' + path);
      if (!cached) cached = await cacheGet('PATH ' + path.split('?')[0]);
      if (cached) return cached;
      throw new Error('You are offline and this page has no saved data yet. Open it once with internet.');
    }

    if (navigator.onLine) {
      try {
        var res2 = await fetch(path, init);
        var body2 = await parseJson(res2);
        if (!res2.ok) {
          handle401(res2);
          throw httpError(res2, body2);
        }
        return body2;
      } catch (err2) {
        if (err2 && err2.status) throw err2;
      }
    }

    return queueWrite(path, opts, method);
  }

  /* ---------- Sync ---------- */

  async function sync() {
    if (syncing) return { syncing: true };
    if (!navigator.onLine) {
      notify();
      return { offline: true };
    }
    syncing = true;
    notify();

    var ops = await queueList();
    var synced = 0;
    var conflicts = 0;
    var failed = 0;
    var stopped = false;

    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.status !== 'pending') continue;
      try {
        var res = await fetch(op.path, {
          method: op.method,
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: op.body !== undefined ? JSON.stringify(op.body) : undefined,
        });
        var body = await parseJson(res);
        if (res.ok) {
          await queueRemove(op.id);
          synced += 1;
          continue;
        }
        if (res.status === 401) {
          stopped = true;
          break;
        }
        if (res.status === 409) {
          await queueUpdate(op.id, {
            status: 'conflict',
            error: (body && body.message) || 'The server found a conflict.',
            code: body && body.code,
          });
          conflicts += 1;
          continue;
        }
        if (res.status >= 500) {
          stopped = true;
          break;
        }
        await queueUpdate(op.id, {
          status: 'failed',
          error: (body && body.message) || 'The server refused this change.',
        });
        failed += 1;
      } catch (err) {
        stopped = true;
        break;
      }
    }

    syncing = false;
    notify();

    var u = ui();
    if (synced > 0) {
      if (u) u.toast(synced + ' offline change' + (synced === 1 ? '' : 's') + ' synced.');
      window.dispatchEvent(new CustomEvent('biftu-admin-synced', { detail: { synced: synced } }));
    }
    if (conflicts > 0 && u) {
      u.toast(conflicts + ' change' + (conflicts === 1 ? '' : 's') + ' need review.', 'error');
    }
    return { synced: synced, conflicts: conflicts, failed: failed, stopped: stopped };
  }

  /* ---------- Banner and review screen ---------- */

  function ensureBanner() {
    if (banner) return banner;
    banner = document.createElement('div');
    banner.id = 'offline-banner';
    banner.className = 'offline-banner hidden no-print';
    banner.innerHTML =
      '<span id="offline-banner-text"></span><div class="spacer"></div>' +
      '<button class="btn secondary small hidden" type="button" id="offline-sync-btn">Sync now</button>' +
      '<button class="btn secondary small hidden" type="button" id="offline-review-btn">Review</button>';
    document.body.appendChild(banner);
    banner.querySelector('#offline-sync-btn').addEventListener('click', function () {
      sync();
    });
    banner.querySelector('#offline-review-btn').addEventListener('click', function () {
      openReview();
    });
    return banner;
  }

  async function refreshBanner() {
    if (!document.body) return;
    var ops = await queueList();
    var pending = ops.filter(function (op) { return op.status === 'pending'; }).length;
    var conflicts = ops.filter(function (op) { return op.status === 'conflict'; }).length;
    var failed = ops.filter(function (op) { return op.status === 'failed'; }).length;
    var offline = !navigator.onLine;
    var el = ensureBanner();
    var show = offline || pending > 0 || conflicts > 0 || failed > 0 || syncing;
    el.classList.toggle('hidden', !show);
    document.body.classList.toggle('has-offline-banner', show);
    if (!show) return;

    el.classList.remove('offline', 'pending', 'conflict');
    var text = '';
    if (syncing) {
      el.classList.add('pending');
      text = 'Syncing ' + pending + ' saved change(s)…';
    } else if (offline) {
      el.classList.add('offline');
      text = 'Offline mode — using saved data on this device.' + (pending ? ' ' + pending + ' change(s) waiting to sync.' : '');
    } else if (conflicts || failed) {
      el.classList.add('conflict');
      text = (conflicts + failed) + ' change(s) need review' + (pending ? ' · ' + pending + ' waiting to sync.' : '.');
    } else {
      el.classList.add('pending');
      text = pending + ' change(s) waiting to sync.';
    }
    el.querySelector('#offline-banner-text').textContent = text;
    el.querySelector('#offline-sync-btn').classList.toggle('hidden', offline || syncing || pending === 0);
    var reviewBtn = el.querySelector('#offline-review-btn');
    reviewBtn.classList.toggle('hidden', ops.length === 0);
    reviewBtn.textContent = 'Review (' + ops.length + ')';
  }

  function notify() {
    refreshBanner().catch(function () {});
  }

  function statusBadge(status) {
    if (status === 'pending') return '<span class="badge warn">Waiting</span>';
    if (status === 'conflict') return '<span class="badge danger">Conflict</span>';
    if (status === 'failed') return '<span class="badge danger">Refused</span>';
    return '<span class="badge">' + esc(status) + '</span>';
  }

  async function openReview() {
    var u = ui();
    if (!u) return;
    var ops = await queueList();
    var rows = ops
      .map(function (op) {
        return (
          '<tr><td><strong>' + esc(op.label) + '</strong><div class="small muted">' +
          esc(String(op.created_at || '').replace('T', ' ').slice(0, 16)) + '</div></td>' +
          '<td>' + statusBadge(op.status) + '</td>' +
          '<td>' + esc(op.error || '—') + '</td>' +
          '<td><div class="tbl-actions">' +
          (op.status !== 'pending'
            ? '<button class="btn secondary small" type="button" data-retry="' + op.id + '">Retry</button>'
            : '') +
          '<button class="btn danger small" type="button" data-discard="' + op.id + '">Discard</button>' +
          '</div></td></tr>'
        );
      })
      .join('');

    var modal = u.openModal({
      title: 'Offline changes',
      className: 'wide',
      body:
        (ops.length === 0
          ? '<div class="empty">There are no saved offline changes.</div>'
          : '<p class="muted small">Changes made without internet are sent in order. A conflict means the server data changed before this change arrived. Retry after you fix the cause, or discard the change.</p>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr><th>Change</th><th>State</th><th>Message</th><th></th></tr></thead><tbody>' +
            rows + '</tbody></table></div>'),
      footer:
        '<button class="btn secondary" type="button" data-act="close">Close</button>' +
        (ops.some(function (op) { return op.status === 'pending'; })
          ? '<button class="btn primary" type="button" data-act="sync">Sync now</button>'
          : ''),
    });

    modal.querySelector('[data-act="close"]').addEventListener('click', u.closeModal);
    var syncBtn = modal.querySelector('[data-act="sync"]');
    if (syncBtn) {
      syncBtn.addEventListener('click', function () {
        u.closeModal();
        sync();
      });
    }
    modal.querySelectorAll('[data-retry]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = Number(btn.getAttribute('data-retry'));
        await queueUpdate(id, { status: 'pending', error: null });
        u.closeModal();
        if (navigator.onLine) sync();
        else notify();
      });
    });
    modal.querySelectorAll('[data-discard]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = Number(btn.getAttribute('data-discard'));
        var ok = await u.confirm('Discard this offline change? It will not be saved to the server.', 'Discard');
        if (!ok) return;
        await queueRemove(id);
        openReview();
      });
    });
  }

  function isSyncing() { return syncing; }

  async function pendingCount() {
    var ops = await queueList();
    return ops.length;
  }

  async function clearLocalData() {
    var rows = await idbAll(CACHE_STORE);
    for (var i = 0; i < rows.length; i++) {
      await idbDelete(CACHE_STORE, rows[i].key);
    }
    var ops = await queueList();
    for (var j = 0; j < ops.length; j++) {
      await idbDelete(QUEUE_STORE, ops[j].id);
    }
    notify();
  }

  window.BiftuAdminOffline = {
    request: request,
    sync: sync,
    queueList: queueList,
    pendingCount: pendingCount,
    isSyncing: isSyncing,
    openReview: openReview,
    cacheGet: cacheGet,
    cacheSet: cacheSet,
    clearLocalData: clearLocalData,
  };

  window.addEventListener('online', function () {
    notify();
    sync();
  });
  window.addEventListener('offline', notify);
  window.addEventListener('load', function () {
    notify();
    if (navigator.onLine) sync();
  });
  window.setInterval(function () {
    if (navigator.onLine && !syncing) sync();
  }, 30000);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker
        .register('/service-worker.js')
        .then(function () {
          return navigator.serviceWorker.ready;
        })
        .then(function () {
          /* Save the dashboard page itself so it opens without internet. */
          return fetch('/dashboard.html', { credentials: 'same-origin' });
        })
        .catch(function () {});
    });
  }
})();
