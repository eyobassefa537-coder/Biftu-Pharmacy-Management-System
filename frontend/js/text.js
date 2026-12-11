/*
 * Biftu Pharmacy Management System
 * Applies the text from js/content.js to the page.
 *
 * data-text="key"             sets the text of the element
 * data-text-placeholder="key" sets the placeholder of an input
 * data-text-aria="key"        sets the aria-label of the element
 * data-doc-title="key"        sets the browser tab title (on <html>)
 */
(function () {
  var text = window.BIFTU_TEXT || {};

  function has(key) {
    return Object.prototype.hasOwnProperty.call(text, key);
  }

  document.querySelectorAll('[data-text]').forEach(function (el) {
    var key = el.getAttribute('data-text');
    if (has(key)) el.textContent = text[key];
  });

  document.querySelectorAll('[data-text-placeholder]').forEach(function (el) {
    var key = el.getAttribute('data-text-placeholder');
    if (has(key)) el.setAttribute('placeholder', text[key]);
  });

  document.querySelectorAll('[data-text-aria]').forEach(function (el) {
    var key = el.getAttribute('data-text-aria');
    if (has(key)) el.setAttribute('aria-label', text[key]);
  });

  var root = document.documentElement;
  var titleKey = root.getAttribute('data-doc-title');
  if (titleKey && has(titleKey)) document.title = text[titleKey];
})();
