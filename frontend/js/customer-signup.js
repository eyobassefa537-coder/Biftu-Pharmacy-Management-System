(function () {
  var form = document.getElementById('customer-signup-form');
  var errorBox = document.getElementById('signup-error');
  var successBox = document.getElementById('signup-success');
  var button = document.getElementById('signup-btn');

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

  if (!form) return;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    errorBox.hidden = true;
    successBox.hidden = true;

    var fullName = form.full_name.value.trim();
    var phone = form.phone.value.trim();
    var password = form.password.value;
    var confirmPassword = form.confirm_password.value;

    if (fullName.length < 2) {
      showError('Enter your full name.');
      return;
    }
    if (!phone) {
      showError('Enter your phone number.');
      return;
    }
    if (password.length < 10) {
      showError('The password must have at least 10 characters.');
      return;
    }
    if (password !== confirmPassword) {
      showError('The two passwords do not match.');
      return;
    }

    button.disabled = true;
    button.textContent = 'Creating account...';
    try {
      var registerResponse = await fetch('/api/customer/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          full_name: fullName,
          phone: phone,
          password: password,
        }),
      });
      var registerBody = await registerResponse.json().catch(function () { return {}; });
      if (!registerResponse.ok) {
        showError((registerBody && registerBody.message) || 'Could not create the account.');
        return;
      }

      var loginResponse = await fetch('/api/customer/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ phone: phone, password: password }),
      });
      if (loginResponse.ok) {
        window.location.replace('/customer-dashboard.html');
        return;
      }

      showSuccess('Account created. Please sign in.');
      window.setTimeout(function () {
        window.location.replace('/customer-signin.html');
      }, 1200);
    } catch (err) {
      showError('The server did not answer. Check your connection.');
    } finally {
      button.disabled = false;
      button.textContent = 'Create account';
    }
  });
})();