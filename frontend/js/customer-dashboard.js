(function () {
  var profileBox = document.getElementById('profile');
  var logoutButton = document.getElementById('logout-btn');

  function esc(value) {
    return window.BiftuUI ? window.BiftuUI.esc(value) : String(value === null || value === undefined ? '' : value);
  }

  async function loadProfile() {
    try {
      var response = await fetch('/api/customer/auth/me', { credentials: 'same-origin' });
      if (!response.ok) {
        window.location.replace('/customer-signin.html');
        return;
      }
      var body = await response.json();
      var customer = body.customer || {};
      profileBox.innerHTML =
        '<div class="stat-line"><span>Name</span><strong>' + esc(customer.full_name || '—') + '</strong></div>' +
        '<div class="stat-line"><span>Phone</span><strong>' + esc(customer.phone || '—') + '</strong></div>' +
        '<div class="stat-line"><span>Email</span><strong>' + esc(customer.email || '—') + '</strong></div>' +
        '<div class="stat-line"><span>Address</span><strong>' + esc(customer.address || '—') + '</strong></div>';
    } catch (err) {
      window.location.replace('/customer-signin.html');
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

  loadProfile();
})();