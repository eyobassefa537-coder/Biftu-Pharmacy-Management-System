(function () {
  var text = window.BIFTU_TEXT || {};
  function t(key, fallback) {
    return Object.prototype.hasOwnProperty.call(text, key) ? text[key] : fallback;
  }

  const form = document.getElementById('login-form');
  const errorBox = document.getElementById('login-error');
  const button = document.getElementById('login-btn');
  const toggle = document.getElementById('toggle-password');
  const password = document.getElementById('password');

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => {
      if (body && body.user) {
        window.location.replace(body.user.must_change_password ? '/password.html' : '/dashboard.html');
      }
    })
    .catch(() => {});

  toggle.addEventListener('click', function () {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    toggle.textContent = show ? t('signin.hide', 'Hide') : t('signin.show', 'Show');
    toggle.setAttribute('aria-label', show ? t('signin.hidePassword', 'Hide password') : t('signin.showPassword', 'Show password'));
  });

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    errorBox.hidden = true;

    const username = form.username.value.trim();
    const pass = form.password.value;
    if (!username || !pass) {
      showError(t('signin.errorMissing', 'Enter your username and password.'));
      return;
    }

    button.disabled = true;
    button.textContent = t('signin.working', 'Signing in...');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: username, password: pass }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showError(body.message || t('signin.errorFailed', 'Sign in failed. Try again.'));
        return;
      }
      if (body.user && body.user.must_change_password) {
        window.location.replace('/password.html');
      } else {
        window.location.replace(body.dashboard || '/dashboard.html');
      }
    } catch (err) {
      showError(t('signin.errorNetwork', 'The server did not answer. Check your connection.'));
    } finally {
      button.disabled = false;
      button.textContent = t('signin.submit', 'Sign in');
    }
  });
})();
