/*
 * Biftu Pharmacy Management System
 * Eye / eye-off control for every password field.
 *
 * Every password input starts hidden (type="password"). The button shows the
 * password while it is pressed and hides it again. A password field that a
 * script adds later (a modal) is handled by BiftuPasswordToggle.attach().
 */
(function () {
  var EYE =
    '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M1.8 12S5.4 5.5 12 5.5 22.2 12 22.2 12 18.6 18.5 12 18.5 1.8 12 1.8 12z"/>' +
    '<circle cx="12" cy="12" r="3.2"/></svg>';

  var EYE_OFF =
    '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M1.8 12S5.4 5.5 12 5.5 22.2 12 22.2 12 18.6 18.5 12 18.5 1.8 12 1.8 12z"/>' +
    '<circle cx="12" cy="12" r="3.2"/><path d="M3 3l18 18"/></svg>';

  function wrapField(input) {
    var parent = input.parentElement;
    if (parent && parent.classList.contains('password-wrap')) return parent;

    var wrap = document.createElement('div');
    wrap.className = 'password-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    return wrap;
  }

  function attach(root) {
    var scope = root || document;
    var inputs = scope.querySelectorAll('input[type="password"]');

    Array.prototype.forEach.call(inputs, function (input) {
      if (input.dataset.hasToggle === '1') return;
      input.dataset.hasToggle = '1';

      var wrap = wrapField(input);
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'password-toggle';
      button.innerHTML = EYE;
      button.setAttribute('aria-label', 'Show password');
      button.setAttribute('aria-pressed', 'false');
      button.title = 'Show password';

      button.addEventListener('click', function () {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        button.innerHTML = show ? EYE_OFF : EYE;
        var label = show ? 'Hide password' : 'Show password';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.setAttribute('aria-pressed', show ? 'true' : 'false');
        try {
          input.focus({ preventScroll: true });
        } catch (err) {
          input.focus();
        }
      });

      wrap.appendChild(button);
    });
  }

  window.BiftuPasswordToggle = { attach: attach };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      attach(document);
    });
  } else {
    attach(document);
  }
})();
