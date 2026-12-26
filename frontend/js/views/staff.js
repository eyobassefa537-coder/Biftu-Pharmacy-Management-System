/* Staff accounts: list, create, edit, enable/disable and reset passwords. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  function roleLabel(role) {
    return role.replace(/_/g, ' ');
  }

  function statusBadge(active) {
    return active
      ? '<span class="badge ok">Active</span>'
      : '<span class="badge danger">Disabled</span>';
  }

  function userForm(user, roles) {
    var roleOptions = roles
      .map(function (role) {
        return (
          '<option value="' + UI.esc(role.name) + '"' +
          (user && user.role === role.name ? ' selected' : '') + '>' +
          UI.esc(role.label) + '</option>'
        );
      })
      .join('');

    return (
      '<form id="staff-form">' +
      '<div class="field"><label>Full name</label><input name="full_name" required maxlength="120" value="' +
      UI.esc(user ? user.full_name : '') + '"></div>' +
      '<div class="field"><label>Username</label><input name="username" required maxlength="60" value="' +
      UI.esc(user ? user.username : '') + '"></div>' +
      (!user
        ? '<div class="field"><label>Password</label><input name="password" type="password" required maxlength="100"></div><p class="muted small">At least 12 characters with upper, lower, number and symbol.</p>'
        : '<div class="field"><label>Confirm your password</label><input name="confirmPassword" type="password" required maxlength="100" placeholder="Your current password"></div>') +
      '<div class="field"><label>Role</label><select name="role">' + roleOptions + '</select></div>' +
      '<div class="field"><label>Status</label><select name="is_active">' +
      '<option value="true"' + (!user || user.is_active ? ' selected' : '') + '>Active</option>' +
      '<option value="false"' + (user && !user.is_active ? ' selected' : '') + '>Disabled</option>' +
      '</select></div>' +
      '</form>'
    );
  }

  function resetForm() {
    return (
      '<form id="reset-form">' +
      '<div class="field"><label>New password</label><input name="newPassword" type="password" required maxlength="100"></div>' +
      '<p class="muted small">At least 12 characters with upper, lower, number and symbol.</p>' +
      '<div class="field"><label>Confirm your password</label><input name="confirmPassword" type="password" required maxlength="100" placeholder="Your current password"></div>' +
      '<p class="muted small">The user must change this password at the next sign in.</p>' +
      '</form>'
    );
  }

  async function load(container) {
    container.innerHTML = '<div class="empty">Loading…</div>';
    try {
      var users = await UI.api('/api/users');
      var roles = await UI.api('/api/users/roles');
      render(container, users.data || [], roles.data || []);
    } catch (err) {
      container.innerHTML = '<div class="empty">' + UI.esc(err.message) + '</div>';
    }
  }

  function render(container, users, roles) {
    var rows = users.length
      ? users
          .map(function (user) {
            return (
              '<tr>' +
              '<td class="name">' + UI.esc(user.full_name) + '</td>' +
              '<td>' + UI.esc(user.username) + '</td>' +
              '<td>' + UI.esc(roleLabel(user.role)) + '</td>' +
              '<td>' + statusBadge(user.is_active) + '</td>' +
              '<td>' + (user.must_change_password ? '<span class="badge warn">Must change</span>' : '—') + '</td>' +
              '<td class="tbl-actions">' +
              '<button class="ghost-btn" data-act="edit" data-id="' + user.id + '">Edit</button>' +
              '<button class="ghost-btn" data-act="reset" data-id="' + user.id + '">Reset password</button>' +
              '<button class="ghost-btn" data-act="toggle" data-id="' + user.id + '" data-active="' + !user.is_active + '">' +
              (user.is_active ? 'Disable' : 'Enable') + '</button>' +
              '</td></tr>'
            );
          })
          .join('')
      : '<tr><td colspan="6" class="empty">No staff account.</td></tr>';

    container.innerHTML =
      '<div class="toolbar"><div class="spacer"></div>' +
      '<button class="btn primary" id="add-staff" type="button">Add staff account</button></div>' +
      '<div class="card"><div class="table-wrap"><table class="data">' +
      '<thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Password</th><th></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';

    container.querySelector('#add-staff').addEventListener('click', function () {
      openForm(null, roles, container);
    });

    container.querySelectorAll('[data-act]').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = Number(button.getAttribute('data-id'));
        var user = users.find(function (item) { return item.id === id; });
        var act = button.getAttribute('data-act');
        if (act === 'edit') openForm(user, roles, container);
        if (act === 'reset') openReset(user, container);
        if (act === 'toggle') toggleStatus(user, button.getAttribute('data-active') === 'true', container);
      });
    });
  }

  function openForm(user, roles, container) {
    var modal = UI.openModal({
      title: user ? 'Edit staff account' : 'Add staff account',
      body: userForm(user, roles),
      footer:
        '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
        '<button class="btn primary" type="button" data-act="save">' + (user ? 'Save' : 'Create') + '</button>',
    });

    modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
    modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
      var form = modal.querySelector('#staff-form');
      var body = {
        full_name: form.full_name.value.trim(),
        username: form.username.value.trim(),
        role: form.role.value,
        is_active: form.is_active.value === 'true',
      };
      if (!user) body.password = form.password.value;
      else body.confirmPassword = form.confirmPassword.value;

      try {
        if (user) await UI.api('/api/users/' + user.id, { method: 'PUT', body: body });
        else await UI.api('/api/users', { method: 'POST', body: body });
        UI.closeModal();
        UI.toast(user ? 'Staff account updated.' : 'Staff account created.', 'ok');
        load(container);
      } catch (err) {
        UI.toast(err.message || 'The request failed.', 'error');
      }
    });
  }

  function openReset(user, container) {
    var modal = UI.openModal({
      title: 'Reset password for ' + user.username,
      body: resetForm(),
      footer:
        '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
        '<button class="btn primary" type="button" data-act="save">Reset password</button>',
    });

    modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
    modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
      var form = modal.querySelector('#reset-form');
      try {
        await UI.api('/api/users/' + user.id + '/reset-password', {
          method: 'POST',
          body: { newPassword: form.newPassword.value, confirmPassword: form.confirmPassword.value },
        });
        UI.closeModal();
        UI.toast('Password reset.', 'ok');
        load(container);
      } catch (err) {
        UI.toast(err.message || 'The request failed.', 'error');
      }
    });
  }

  async function toggleStatus(user, active, container) {
    try {
      await UI.api('/api/users/' + user.id + '/status', {
        method: 'PATCH',
        body: { is_active: active },
      });
      UI.toast(active ? 'Staff account enabled.' : 'Staff account disabled.', 'ok');
      load(container);
    } catch (err) {
      UI.toast(err.message || 'The request failed.', 'error');
    }
  }

  window.BiftuViews.staff = function (container) {
    return load(container);
  };
})();