(function () {
  const form = document.getElementById('login-form');
  const errorBox = document.getElementById('login-error');
  const button = document.getElementById('login-btn');
  const toggle = document.getElementById('toggle-password');
  const password = document.getElementById('password');

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => {
      if (body && body.user) window.location.replace('/dashboard.html');
    })
    .catch(() => {});

  toggle.addEventListener('click', function () {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide' : 'Show';
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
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
      showError('Enter your username and password.');
      return;
    }

    button.disabled = true;
    button.textContent = 'Signing in...';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: username, password: pass }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showError(body.message || 'Sign in failed. Try again.');
        return;
      }
      window.location.replace('/dashboard.html');
    } catch (err) {
      showError('The server did not answer. Check your connection.');
    } finally {
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  });
})();
