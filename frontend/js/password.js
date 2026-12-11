/*
 * Biftu Pharmacy Management System
 * Change-password screen.
 *
 * The page only sends the current and the new password to the API.
 * The server checks the current password and hashes the new one.
 */
(function () {
  var text = window.BIFTU_TEXT || {};
  function t(key, fallback) {
    return Object.prototype.hasOwnProperty.call(text, key) ? text[key] : fallback;
  }

  var form = document.getElementById('password-form');
  var button = document.getElementById('password-btn');
  var errorBox = document.getElementById('password-error');
  var successBox = document.getElementById('password-success');
  var notice = document.getElementById('password-notice');
  var mustChange = false;

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then(function (res) {
      if (res.status === 401) {
        window.location.replace('/');
        return null;
      }
      return res.ok ? res.json() : null;
    })
    .then(function (body) {
      if (!body || !body.user) return;
      mustChange = Boolean(body.user.must_change_password);
      if (mustChange) {
        notice.textContent = t(
          'password.mustChange',
          'Change your password before you continue.'
        );
        notice.hidden = false;
      }
    })
    .catch(function () {});

  function showError(message) {
    successBox.hidden = true;
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function showSuccess(message) {
    errorBox.hidden = true;
    successBox.textContent = message;
    successBox.hidden = false;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    errorBox.hidden = true;
    successBox.hidden = true;

    var current = form.current.value;
    var next = form.new.value;
    var confirm = form.confirm.value;

    if (!current || !next || !confirm) {
      showError(t('password.missing', 'Fill in all three fields.'));
      return;
    }
    if (next.length < 8) {
      showError(t('password.short', 'The new password must have at least 8 characters.'));
      return;
    }
    if (next !== confirm) {
      showError(t('password.mismatch', 'The two new passwords do not match.'));
      return;
    }

    button.disabled = true;
    button.textContent = t('password.saving', 'Saving...');

    fetch('/api/auth/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          return { ok: res.ok, body: body };
        });
      })
      .then(function (result) {
        if (!result.ok) {
          var detail = result.body && result.body.errors && result.body.errors[0];
          showError((detail && detail.message) || result.body.message || t('password.failed', 'Could not change the password. Try again.'));
          return;
        }
        form.reset();
        showSuccess(t('password.success', 'Password changed.'));
        var dashboard = (result.body && result.body.dashboard) || '/dashboard.html';
        window.setTimeout(function () {
          window.location.replace(dashboard);
        }, 1200);
      })
      .catch(function () {
        showError(t('password.failed', 'Could not change the password. Try again.'));
      })
      .finally(function () {
        button.disabled = false;
        button.textContent = t('password.submit', 'Save new password');
      });
  });
})();
