(function () {
  const form = document.getElementById('setup-form');
  const button = document.getElementById('setup-btn');
  const errorBox = document.getElementById('setup-error');
  const successBox = document.getElementById('setup-success');
  const closedBox = document.getElementById('setup-closed');
  const note = document.getElementById('setup-note');
  const policy = window.BiftuPasswordPolicy;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function closeSetup(message) {
    form.hidden = true;
    note.hidden = true;
    closedBox.textContent = message;
    closedBox.hidden = false;
  }

  fetch('/api/setup/status', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => {
      if (body && body.setupRequired === false) {
        closeSetup(
          'An administrator account already exists, so this page is closed. ' +
            'Sign in on the sign-in page. If the password is lost, run ' +
            '"npm run owner:password" in the backend folder to set a new one.'
        );
      }
    })
    .catch(() => {});

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    errorBox.hidden = true;
    successBox.hidden = true;

    const fullName = form.full_name.value.trim();
    const username = form.username.value.trim();
    const password = form.password.value;
    const confirm = form.confirm_password.value;

    if (!fullName || !username || !password) {
      showError('Fill in your name, username and password.');
      return;
    }

    const problem = policy
      ? policy.problem(password, { minLength: 12, fullName: fullName, username: username })
      : null;
    if (problem) {
      showError(problem);
      return;
    }
    if (password !== confirm) {
      showError('The two passwords are not the same.');
      return;
    }

    button.disabled = true;
    button.textContent = 'Creating...';
    try {
      const res = await fetch('/api/setup/owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          full_name: fullName,
          username: username,
          password: password,
          confirm_password: confirm,
        }),
      });
      const body = await res.json().catch(() => ({}));

      if (res.status === 201) {
        form.hidden = true;
        note.hidden = true;
        successBox.textContent = 'Owner account created. Opening your dashboard ...';
        successBox.hidden = false;
        window.location.replace(body.dashboard || '/dashboard.html');
        return;
      }

      if (res.status === 409) {
        closeSetup(body.message || 'An administrator account already exists. Sign in instead.');
        return;
      }

      const firstError = body.errors && body.errors[0] ? body.errors[0].message : null;
      showError(firstError || body.message || 'The account was not created. Try again.');
    } catch (err) {
      showError('The server did not answer. Check that the application is running.');
    } finally {
      button.disabled = false;
      button.textContent = 'Create owner account';
    }
  });
})();
