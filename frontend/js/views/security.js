/* My account and security: profile, password, 2FA, sessions, timeout, history. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var state = { status: null, sessions: [], history: [] };

  function card(title, body) {
    return '<div class="card"><div class="card-head"><h3>' + UI.esc(title) + '</h3></div><div class="card-body">' + body + '</div></div>';
  }

  function field(label, input) {
    return '<div class="field"><label>' + UI.esc(label) + '</label>' + input + '</div>';
  }

  function passwordInput(name, placeholder) {
    return '<input name="' + name + '" type="password" autocomplete="off" maxlength="100" placeholder="' + (placeholder || '') + '">';
  }

  async function load(container) {
    container.innerHTML = '<div class="empty">Loading…</div>';
    try {
      var results = await Promise.all([
        UI.api('/api/security/status'),
        UI.api('/api/security/sessions'),
        UI.api('/api/security/login-history'),
      ]);
      state.status = results[0];
      state.sessions = results[1].data || [];
      state.history = results[2].data || [];
      render(container);
    } catch (err) {
      container.innerHTML = '<div class="empty">' + UI.esc(err.message) + '</div>';
    }
  }

  function render(container) {
    var user = UI.state.user || {};
    var twoFactor = (state.status && state.status.two_factor) || {};
    var enabled = !!twoFactor.enabled;

    var profileBody =
      '<form id="profile-form">' +
      field('Full name', '<input name="full_name" required maxlength="120" value="' + UI.esc(user.full_name || '') + '">') +
      field('Username', '<input name="username" required maxlength="60" value="' + UI.esc(user.username || '') + '">') +
      field('Current password', passwordInput('confirmPassword', 'Confirm with your current password')) +
      '<div class="form-actions"><button class="btn primary" type="submit">Save account details</button></div>' +
      '</form>';

    var passwordBody =
      '<form id="password-form">' +
      field('Current password', passwordInput('currentPassword', 'Current password')) +
      field('New password', passwordInput('newPassword', 'New password')) +
      '<p class="muted small" id="password-hint">Use at least 12 characters with upper, lower, number and symbol.</p>' +
      field('Confirm new password', passwordInput('confirmNew', 'Repeat the new password')) +
      '<div class="form-actions"><button class="btn primary" type="submit">Change password</button></div>' +
      '</form>';

    var twoFactorBody = '';
    if (enabled) {
      twoFactorBody =
        '<p class="muted small">Two-factor authentication is on. Codes left: ' + UI.esc(twoFactor.recovery_codes_left || 0) + '.</p>' +
        '<div class="form-inline">' +
        field('Authenticator code', '<input name="code" type="text" inputmode="numeric" maxlength="6" placeholder="123456">') +
        '<button class="btn secondary" type="button" id="disable-2fa">Turn off</button>' +
        '</div>' +
        '<div class="form-actions">' +
        '<button class="btn secondary" type="button" id="regen-codes">Make new recovery codes</button>' +
        '</div>';
    } else {
      twoFactorBody =
        '<p class="muted small">Two-factor authentication is off.</p>' +
        '<div id="setup-area"><button class="btn primary" type="button" id="start-2fa">Set up two-factor authentication</button></div>';
    }

    var sessionRows = state.sessions.length
      ? state.sessions
          .map(function (s) {
            return (
              '<tr>' +
              '<td>' + (s.current ? '<span class="badge ok">This device</span>' : '—') + '</td>' +
              '<td>' + UI.esc(s.ip || '—') + '</td>' +
              '<td class="small muted">' + UI.esc(s.user_agent || '—') + '</td>' +
              '<td>' + UI.esc(UI.formatDate ? UI.formatDate(s.last_active, true) : (s.last_active || '—')) + '</td>' +
              '<td class="tbl-actions">' +
              (!s.current
                ? '<button class="ghost-btn" data-act="revoke-session" data-id="' + UI.esc(s.id) + '">Sign out</button>'
                : '') +
              '</td></tr>'
            );
          })
          .join('')
      : '<tr><td colspan="5" class="empty">No active session.</td></tr>';

    var sessionsBody =
      '<div class="table-wrap"><table class="data">' +
      '<thead><tr><th>Device</th><th>IP address</th><th>Browser</th><th>Last active</th><th></th></tr></thead>' +
      '<tbody>' + sessionRows + '</tbody></table></div>' +
      '<div class="form-actions"><button class="btn secondary" type="button" id="revoke-others">Sign out of all other sessions</button></div>';

    var timeoutBody =
      '<form id="timeout-form">' +
      field('Idle timeout (minutes)', '<input name="minutes" type="number" min="5" max="480" value="' + UI.esc(state.status.session_timeout_minutes || 30) + '">') +
      '<div class="form-actions"><button class="btn secondary" type="submit">Save timeout</button></div>' +
      '</form>';

    var historyRows = state.history.length
      ? state.history
          .map(function (h) {
            return (
              '<tr>' +
              '<td>' + UI.esc(UI.formatDate ? UI.formatDate(h.created_at, true) : (h.created_at || '—')) + '</td>' +
              '<td>' + UI.esc(h.ip || '—') + '</td>' +
              '<td>' + (h.success ? '<span class="badge ok">OK</span>' : '<span class="badge danger">Failed</span>') + '</td>' +
              '<td>' + UI.esc(h.reason || (h.success ? 'signed in' : '—')) + '</td>' +
              '</tr>'
            );
          })
          .join('')
      : '<tr><td colspan="4" class="empty">No login history yet.</td></tr>';

    var historyBody =
      '<div class="table-wrap"><table class="data">' +
      '<thead><tr><th>When</th><th>IP address</th><th>Result</th><th>Reason</th></tr></thead>' +
      '<tbody>' + historyRows + '</tbody></table></div>';

    container.innerHTML =
      '<div class="grid-2">' +
      card('Account details', profileBody) +
      card('Change password', passwordBody) +
      '</div>' +
      card('Two-factor authentication', twoFactorBody) +
      card('Active sessions', sessionsBody) +
      '<div class="grid-2">' +
      card('Session timeout', timeoutBody) +
      card('Login history', historyBody) +
      '</div>';

    BiftuPasswordToggle.attach(container);

    wireProfile(container);
    wirePassword(container);
    wireTwoFactor(container, enabled);
    wireSessions(container);
    wireTimeout(container);
  }

  function wireProfile(container) {
    var form = container.querySelector('#profile-form');
    if (!form) return;
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var body = {
        full_name: form.full_name.value.trim(),
        username: form.username.value.trim(),
        confirmPassword: form.confirmPassword.value,
      };
      try {
        await UI.api('/api/security/profile', { method: 'PUT', body: body });
        UI.toast('Account details saved.', 'ok');
        if (UI.state.user) {
          UI.state.user.full_name = body.full_name;
          UI.state.user.username = body.username;
        }
      } catch (err) {
        UI.toast(err.message || 'The request failed.', 'error');
      }
    });
  }

  function wirePassword(container) {
    var form = container.querySelector('#password-form');
    if (!form) return;
    var hint = container.querySelector('#password-hint');
    function updateHint() {
      var problem = BiftuPasswordPolicy.problem(form.newPassword.value, {
        minLength: 12,
        username: (UI.state.user && UI.state.user.username) || '',
        fullName: (UI.state.user && UI.state.user.full_name) || '',
      });
      if (hint) hint.textContent = problem || 'Password looks strong.';
    }
    form.newPassword.addEventListener('input', updateHint);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (form.newPassword.value !== form.confirmNew.value) {
        UI.toast('The two new passwords do not match.', 'error');
        return;
      }
      try {
        await UI.api('/api/auth/password', {
          method: 'PUT',
          body: {
            currentPassword: form.currentPassword.value,
            newPassword: form.newPassword.value,
          },
        });
        UI.toast('Password changed. Other sessions were signed out.', 'ok');
        form.reset();
      } catch (err) {
        UI.toast(err.message || 'The request failed.', 'error');
      }
    });
  }

  function wireTwoFactor(container, enabled) {
    if (!enabled) {
      var startBtn = container.querySelector('#start-2fa');
      if (startBtn) {
        startBtn.addEventListener('click', async function () {
          try {
            var res = await UI.api('/api/security/2fa/setup', { method: 'POST' });
            var area = container.querySelector('#setup-area');
            area.innerHTML =
              '<p class="muted small">Scan this code with your authenticator app, then type the 6-digit code.</p>' +
              '<img src="' + UI.esc(res.qr) + '" alt="QR code" width="200" height="200">' +
              '<p class="muted small">Secret: ' + UI.esc(res.secret) + '</p>' +
              '<div class="field"><label>Code</label><input id="setup-code" type="text" inputmode="numeric" maxlength="6"></div>' +
              '<button class="btn primary" type="button" id="verify-setup">Turn on</button>';
            BiftuPasswordToggle.attach(area);
            var verifyBtn = area.querySelector('#verify-setup');
            verifyBtn.addEventListener('click', async function () {
              var code = area.querySelector('#setup-code').value.trim();
              try {
                var r = await UI.api('/api/security/2fa/enable', { method: 'POST', body: { code: code } });
                UI.toast('Two-factor authentication is on.', 'ok');
                if (r.recovery_codes) {
                  showRecoveryCodes(r.recovery_codes);
                }
                load(container);
              } catch (err) {
                UI.toast(err.message || 'The code is not correct.', 'error');
              }
            });
          } catch (err) {
            UI.toast(err.message || 'Could not start setup.', 'error');
          }
        });
      }
      return;
    }

    var disableBtn = container.querySelector('#disable-2fa');
    if (disableBtn) {
      disableBtn.addEventListener('click', async function () {
        var code = container.querySelector('input[name="code"]').value.trim();
        var confirmPwd = prompt('Type your current password to turn off two-factor authentication:');
        if (!confirmPwd) return;
        try {
          await UI.api('/api/security/2fa/disable', {
            method: 'POST',
            body: { code: code, confirmPassword: confirmPwd },
          });
          UI.toast('Two-factor authentication is off.', 'ok');
          load(container);
        } catch (err) {
          UI.toast(err.message || 'The request failed.', 'error');
        }
      });
    }

    var regenBtn = container.querySelector('#regen-codes');
    if (regenBtn) {
      regenBtn.addEventListener('click', async function () {
        var confirmPwd = prompt('Type your current password to make new recovery codes:');
        if (!confirmPwd) return;
        try {
          var r = await UI.api('/api/security/recovery-codes', {
            method: 'POST',
            body: { confirmPassword: confirmPwd },
          });
          UI.toast('New recovery codes made.', 'ok');
          if (r.recovery_codes) showRecoveryCodes(r.recovery_codes);
        } catch (err) {
          UI.toast(err.message || 'The request failed.', 'error');
        }
      });
    }
  }

  function showRecoveryCodes(codes) {
    var body =
      '<p class="muted small">Save these codes in a safe place. Each works once.</p>' +
      '<ul class="recovery-list">' +
      codes.map(function (c) { return '<li><code>' + UI.esc(c) + '</code></li>'; }).join('') +
      '</ul>';
    UI.openModal({ title: 'Recovery codes', body: body, footer: '<button class="btn primary" type="button" data-act="close">Done</button>' });
    var modal = document.querySelector('.modal');
    if (modal) {
      var btn = modal.querySelector('[data-act="close"]');
      if (btn) btn.addEventListener('click', UI.closeModal);
    }
  }

  function wireSessions(container) {
    container.querySelectorAll('[data-act="revoke-session"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-id');
        try {
          var res = await UI.api('/api/security/sessions/' + encodeURIComponent(id), { method: 'DELETE' });
          if (res && res.status === 204) {
            window.location.replace('/');
            return;
          }
          UI.toast('Session signed out.', 'ok');
          load(container);
        } catch (err) {
          UI.toast(err.message || 'The request failed.', 'error');
        }
      });
    });

    var revokeOthersBtn = container.querySelector('#revoke-others');
    if (revokeOthersBtn) {
      revokeOthersBtn.addEventListener('click', async function () {
        var confirmPwd = prompt('Type your current password to sign out of all other sessions:');
        if (!confirmPwd) return;
        try {
          var res = await UI.api('/api/security', { method: 'DELETE', body: { confirmPassword: confirmPwd } });
          UI.toast(res.message || 'Done.', 'ok');
          load(container);
        } catch (err) {
          UI.toast(err.message || 'The request failed.', 'error');
        }
      });
    }
  }

  function wireTimeout(container) {
    var form = container.querySelector('#timeout-form');
    if (!form) return;
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      try {
        await UI.api('/api/security/session-timeout', {
          method: 'PUT',
          body: { minutes: Number(form.minutes.value) },
        });
        UI.toast('Session timeout saved.', 'ok');
      } catch (err) {
        UI.toast(err.message || 'The request failed.', 'error');
      }
    });
  }

  window.BiftuViews.account = function (container) {
    return load(container);
  };
})();
