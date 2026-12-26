/*
 * Offline support for the customer portal.
 *  - Registers the service worker (pages, styles, scripts, catalogue cache).
 *  - Shows a small banner while the browser has no internet.
 *  - Sends queued orders as soon as the connection returns.
 */
(function () {
  var banner = null;

  function ensureBanner() {
    if (banner) return banner;
    banner = document.getElementById('offline-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'offline-banner';
      banner.className = 'offline-banner hidden';
      document.body.appendChild(banner);
    }
    return banner;
  }

  function refreshBanner() {
    var el = ensureBanner();
    var pending = window.BiftuCart ? window.BiftuCart.queue().length : 0;
    if (!navigator.onLine) {
      el.textContent =
        'You are offline. You can view medicines and fill an order. ' +
        (pending ? pending + ' order(s) wait on this device and will be sent when the internet returns.' : 'It will be sent when the internet returns.');
      el.classList.remove('hidden');
    } else if (pending > 0) {
      el.textContent = pending + ' order(s) waiting on this device. Sending…';
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  async function sync() {
    if (!window.BiftuCart || !navigator.onLine) return;
    try {
      var result = await window.BiftuCart.syncQueue();
      if (result.synced > 0) {
        window.dispatchEvent(new CustomEvent('biftu-synced', { detail: result }));
      }
    } catch (err) {
      /* Try again on the next online event or page load. */
    }
    refreshBanner();
  }

  window.BiftuOffline = { refreshBanner: refreshBanner, sync: sync };

  window.addEventListener('online', function () {
    refreshBanner();
    sync();
  });
  window.addEventListener('offline', refreshBanner);
  window.addEventListener('biftu-queue', refreshBanner);
  document.addEventListener('DOMContentLoaded', function () {
    refreshBanner();
    sync();
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/service-worker.js').catch(function () {
        /* Offline mode still works for this visit through localStorage. */
      });
    });
  }
})();
