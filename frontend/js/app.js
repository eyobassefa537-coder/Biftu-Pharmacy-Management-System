/*
 * Biftu Pharmacy Management System
 * Dashboard shell script.
 *
 * It checks the staff session, fills the user chip and connects the menu
 * and sign-out buttons. The business views are built in later phases.
 */
(function () {
  var sidebar = document.getElementById('sidebar');
  var menuBtn = document.getElementById('menu-btn');
  var logoutBtn = document.getElementById('logout-btn');

  if (menuBtn && sidebar) {
    menuBtn.addEventListener('click', function () {
      sidebar.classList.toggle('open');
    });
  }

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
      var user = body.user;
      if (user.must_change_password) {
        window.location.replace('/password.html');
        return;
      }
      var name = user.full_name || user.username;
      document.getElementById('user-name').textContent = name;
      document.getElementById('user-role').textContent = user.role;
      document.getElementById('user-avatar').textContent = name.charAt(0).toUpperCase();
    })
    .catch(function () {});

  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
        .catch(function () {})
        .then(function () {
          window.location.replace('/');
        });
    });
  }
})();
