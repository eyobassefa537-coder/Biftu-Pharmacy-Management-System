(function () {
  var form = document.getElementById('customer-login-form');
  var errorBox = document.getElementById('login-error');
  var button = document.getElementById('login-btn');
  var toggle = document.getElementById('toggle-password');
  var password = document.getElementById('password');

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  fetch('/api/customer/auth/me', { credentials: 'same-origin' })
    .then(function (response) {
      if (response.ok) window.location.replace('/customer-dashboard.html');
    })
    .catch(function () {});

  if (toggle && password) {
    toggle.addEventListener('click', function () {
      var show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
    });
  }

  if (!form) return;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    errorBox.hidden = true;

    var phone = form.phone.value.trim();
    var pass = form.password.value;
    if (!phone || !pass) {
      showError('Enter your phone number and password.');
      return;
    }

    button.disabled = true;
    button.textContent = 'Signing in...';
    try {
      var response = await fetch('/api/customer/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ phone: phone, password: pass }),
      });
      var body = await response.json().catch(function () { return {}; });
      if (!response.ok) {
        showError((body && body.message) || 'Sign in failed. Try again.');
        return;
      }
      window.location.replace('/customer-dashboard.html');
    } catch (err) {
      showError('The server did not answer. Check your connection.');
    } finally {
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  });
})();