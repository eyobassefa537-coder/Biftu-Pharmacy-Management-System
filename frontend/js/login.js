(function () {
  var text = window.BIFTU_TEXT || {};
  function t(key, fallback) {
    return Object.prototype.hasOwnProperty.call(text, key) ? text[key] : fallback;
  }

  var form = document.getElementById('login-form');
  var errorBox = document.getElementById('login-error');
  var button = document.getElementById('login-btn');
  var password = document.getElementById('password');

  var signinStep = document.getElementById('signin-step');
  var signinFoot = document.getElementById('signin-foot');
  var twofaStep = document.getElementById('twofa-step');
  var twofaForm = document.getElementById('twofa-form');
  var twofaError = document.getElementById('twofa-error');
  var twofaButton = document.getElementById('twofa-btn');
  var twofaCode = document.getElementById('twofa-code');
  var recoveryForm = document.getElementById('recovery-form');
  var recoveryError = document.getElementById('recovery-error');
  var recoveryButton = document.getElementById('recovery-btn');
  var recoveryCode = document.getElementById('recovery-code');
  var recoveryToggle = document.getElementById('twofa-recovery');

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (body) {
      if (body && body.user) {
        window.location.replace(body.user.must_change_password ? '/password.html' : '/dashboard.html');
        return null;
      }
      /* No owner account yet: send the first user to the setup page. */
      return fetch('/api/setup/status', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (status) {
          if (status && status.setupRequired) window.location.replace('/setup.html');
        });
    })
    .catch(function () {});

  function showError(box, message) {
    box.textContent = message;
    box.hidden = false;
  }

  function showTwoFactorStep() {
    signinStep.hidden = true;
    signinFoot.hidden = true;
    twofaStep.hidden = false;
    twofaCode.focus();
  }

  function afterLogin(body) {
    if (body && body.user && body.user.must_change_password) {
      window.location.replace('/password.html');
    } else {
      window.location.replace((body && body.dashboard) || '/dashboard.html');
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    errorBox.hidden = true;

    var username = form.username.value.trim();
    var pass = form.password.value;
    if (!username || !pass) {
      showError(errorBox, t('signin.errorMissing', 'Enter your username and password.'));
      return;
    }

    button.disabled = true;
    button.textContent = t('signin.working', 'Signing in...');
    try {
      var res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: username, password: pass }),
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        showError(errorBox, body.message || t('signin.errorFailed', 'Sign in failed. Try again.'));
        return;
      }
      if (body.twoFactorRequired) {
        form.password.value = '';
        showTwoFactorStep();
        return;
      }
      afterLogin(body);
    } catch (err) {
      showError(errorBox, t('signin.errorNetwork', 'The server did not answer. Check your connection.'));
    } finally {
      button.disabled = false;
      button.textContent = t('signin.submit', 'Sign in');
    }
  });

  twofaForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    twofaError.hidden = true;

    var code = twofaCode.value.replace(/\D/g, '');
    if (code.length !== 6) {
      showError(twofaError, 'Enter the 6-digit code.');
      return;
    }

    twofaButton.disabled = true;
    twofaButton.textContent = 'Checking...';
    try {
      var res = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ code: code }),
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        showError(twofaError, body.message || 'The code is not correct.');
        return;
      }
      afterLogin(body);
    } catch (err) {
      showError(twofaError, 'The server did not answer. Check your connection.');
    } finally {
      twofaButton.disabled = false;
      twofaButton.textContent = 'Verify code';
    }
  });

  recoveryToggle.addEventListener('click', function () {
    twofaForm.hidden = !twofaForm.hidden;
    recoveryForm.hidden = !recoveryForm.hidden;
    (recoveryForm.hidden ? twofaCode : recoveryCode).focus();
  });

  recoveryForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    recoveryError.hidden = true;

    var code = recoveryCode.value.trim();
    if (!code) {
      showError(recoveryError, 'Enter a recovery code.');
      return;
    }

    recoveryButton.disabled = true;
    recoveryButton.textContent = 'Checking...';
    try {
      var res = await fetch('/api/auth/2fa/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ recovery_code: code }),
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        showError(recoveryError, body.message || 'The recovery code is not correct.');
        return;
      }
      afterLogin(body);
    } catch (err) {
      showError(recoveryError, 'The server did not answer. Check your connection.');
    } finally {
      recoveryButton.disabled = false;
      recoveryButton.textContent = 'Use recovery code';
    }
  });
})();
