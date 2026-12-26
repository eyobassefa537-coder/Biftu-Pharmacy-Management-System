/*
 * Biftu Pharmacy Management System
 * The password rule, checked in the browser before a request is sent.
 * The server checks the same rule again; this copy is only for a quick
 * message under the form.
 */
(function () {
  var COMMON = [
    'password', 'password1', 'password12', 'password123', 'password1234',
    'passw0rd', '123456', '1234567', '12345678', '123456789', '1234567890',
    '12345678901', '123456789012', '0123456789', '0987654321', '11111111',
    '22222222', '00000000', '99999999', 'qwerty', 'qwerty123', 'qwertyuiop',
    'asdfghjkl', 'zxcvbnm', '1q2w3e4r', '1qaz2wsx', 'admin', 'admin123',
    'admin1234', 'administrator', 'root', 'root123', 'welcome', 'welcome123',
    'letmein', 'abc123', 'iloveyou', 'monkey', 'dragon', 'sunshine',
    'princess', 'football', 'baseball', 'superman', 'trustno1', 'master',
    'shadow', 'biftu', 'biftu123', 'pharmacy', 'pharmacy123', 'ethiopia',
    'addis', 'jimma', 'secret', 'secret1234', 'changeme', 'temp1234',
    'test1234', 'default', 'user1234',
  ];

  function normalize(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function isSequence(text) {
    var value = String(text || '');
    if (value.length < 6) return false;
    var up = 1;
    var down = 1;
    for (var i = 1; i < value.length; i += 1) {
      var step = value.charCodeAt(i) - value.charCodeAt(i - 1);
      up = step === 1 ? up + 1 : 1;
      down = step === -1 ? down + 1 : 1;
      if (up >= 6 || down >= 6) return true;
    }
    return false;
  }

  /*
   * options.minLength        12 for staff, 10 for a customer
   * options.requireComplexity false for a customer (letters and numbers only)
   * options.mixLettersDigits  true for a customer
   * options.username, options.fullName
   */
  function problem(password, options) {
    var opt = options || {};
    var minLength = opt.minLength || 12;
    var requireComplexity = opt.requireComplexity !== false;

    if (!password) return 'Enter a password.';
    if (password.length < minLength) {
      return 'Use at least ' + minLength + ' characters.';
    }
    if (password.length > 72) return 'Use at most 72 characters.';

    if (requireComplexity) {
      if (!/[a-z]/.test(password)) return 'Add a lowercase letter.';
      if (!/[A-Z]/.test(password)) return 'Add an uppercase letter.';
      if (!/[0-9]/.test(password)) return 'Add a number.';
      if (!/[^A-Za-z0-9]/.test(password)) return 'Add a symbol, for example ! or #.';
    }

    if (opt.mixLettersDigits && (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password))) {
      return 'Use at least one letter and one number.';
    }

    var flat = normalize(password);
    if (
      COMMON.indexOf(flat) !== -1 ||
      isSequence(flat) ||
      /^(.)\1+$/.test(flat)
    ) {
      return 'That password is easy to guess. Choose another one.';
    }

    var username = normalize(opt.username);
    if (username.length >= 3 && flat.indexOf(username) !== -1) {
      return 'Do not use your username in the password.';
    }

    var parts = normalize(opt.fullName).length >= 4 ? String(opt.fullName || '').toLowerCase() : '';
    if (parts) {
      var words = parts.split(/[^a-z0-9]+/).filter(function (word) {
        return word.length >= 4;
      });
      for (var i = 0; i < words.length; i += 1) {
        if (flat.indexOf(words[i]) !== -1) return 'Do not use your name in the password.';
      }
    }

    return null;
  }

  window.BiftuPasswordPolicy = { problem: problem };
})();
