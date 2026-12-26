/*
 * Biftu Pharmacy service worker.
 * Keeps the customer pages, the admin dashboard scripts, styles and medicine
 * photos on the device so both portals open without internet. API GET answers
 * are cached network-first and used only when the network fails.
 */
const VERSION = 'biftu-customer-v10';
const STATIC_CACHE = `${VERSION}-static`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

const PRECACHE = [
  '/css/style.css',
  '/js/ui.js',
  '/js/admin-offline.js',
  '/js/content.js',
  '/js/text.js',
  '/js/charts.js',
  '/js/app.js',
  '/js/password-toggle.js',
  '/js/password-policy.js',
  '/js/views/dashboard.js',
  '/js/views/medicines.js',
  '/js/views/inventory.js',
  '/js/views/stock.js',
  '/js/views/pos.js',
  '/js/views/sales.js',
  '/js/views/returns.js',
  '/js/views/suppliers.js',
  '/js/views/purchases.js',
  '/js/views/reports.js',
  '/js/views/analytics.js',
  '/js/views/orders.js',
  '/js/views/customers.js',
  '/js/views/notifications.js',
  '/js/views/settings.js',
  '/js/views/staff.js',
  '/js/views/security.js',
  '/js/customer-cart.js',
  '/js/offline.js',
  '/js/customer-dashboard.js',
  '/js/cart.js',
  '/js/my-orders.js',
  '/images/medicine-placeholder.svg',
  '/customer-signin.html',
  '/customer-dashboard.html',
  '/index.html',
  '/dashboard.html',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('biftu-customer-') && key !== STATIC_CACHE && key !== RUNTIME_CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

function cacheable(response) {
  return response && response.ok && !response.redirected && response.type === 'basic';
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(RUNTIME_CACHE);
  const staticCache = await caches.open(STATIC_CACHE);
  const key = fallbackUrl || request;
  try {
    const response = await fetch(request);
    if (cacheable(response)) cache.put(key, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(key);
    if (cached) return cached;
    const precached = await staticCache.match(key);
    if (precached) return precached;
    if (request.mode === 'navigate') {
      const shell =
        (await cache.match('/customer-dashboard.html')) ||
        (await staticCache.match('/customer-dashboard.html')) ||
        (await staticCache.match('/dashboard.html'));
      if (shell) return shell;
    }
    return new Response(
      JSON.stringify({ message: 'You are offline. This information is not saved on this device.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/api/health') return;
  if (url.pathname.startsWith('/api/payments/')) return;

  /* Medicine photos: cache first, then network. */
  if (url.pathname.startsWith('/images/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (cacheable(response)) {
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, response.clone()));
          }
          return response;
        });
      })
    );
    return;
  }

  /* Pages and API read calls: fresh when online, saved copy when offline. */
  if (request.mode === 'navigate' || url.pathname.endsWith('.html')) {
    const clean = url.pathname === '/' ? '/index.html' : url.pathname;
    event.respondWith(networkFirst(request, clean));
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/js/') || url.pathname.startsWith('/css/')) {
    event.respondWith(networkFirst(request));
  }
});
