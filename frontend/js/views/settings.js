/* Pharmacy settings: contact facts, TIN, VAT and receipt text. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  window.BiftuViews.settings = async function (container) {
    container.innerHTML = '<div class="card"><div class="empty">Loading…</div></div>';

    var data;
    try {
      var res = await UI.api('/api/settings');
      data = res.data;
    } catch (err) {
      container.innerHTML = '<div class="card"><div class="empty">' + UI.esc(err.message) + '</div></div>';
      return;
    }

    container.innerHTML =
      '<form id="st-form" novalidate>' +
      '<div class="form-error hidden" id="st-error"></div>' +
      '<div class="card"><div class="card-head"><h3>Pharmacy details</h3><div class="spacer"></div>' +
      '<span class="muted small">These facts appear on every receipt and report.</span></div>' +
      '<div class="card-body">' +
      '<div class="form-grid">' +
      '<div class="field"><label for="st-name">Pharmacy name *</label><input class="input" id="st-name" maxlength="150" value="' + UI.esc(data.name) + '"></div>' +
      '<div class="field span-2"><label for="st-logo-file">Pharmacy logo</label>' +
      '<input type="hidden" id="st-logo" value="' + UI.esc(data.logo_path || '') + '">' +
      '<div class="receipt-picker"><input class="input" id="st-logo-file" type="file" accept="image/png,image/jpeg,image/webp">' +
      '<button class="btn secondary small' + (data.logo_path ? '' : ' hidden') + '" id="st-logo-clear" type="button">Remove logo</button></div>' +
      '<div id="st-logo-preview" class="receipt-preview' + (data.logo_path ? '' : ' hidden') + '">' +
      (data.logo_path ? '<img src="' + UI.esc(data.logo_path) + '" alt="Pharmacy logo preview">' : '') + '</div>' +
      '<div class="hint">PNG, JPG or WebP, max 1 MB. The logo appears on receipts and the customer dashboard.</div></div>' +
      '<div class="field"><label for="st-address">Full physical address</label><input class="input" id="st-address" maxlength="255" value="' + UI.esc(data.address || '') + '"></div>' +
      '<div class="field"><label for="st-phone">Phone</label><input class="input" id="st-phone" maxlength="40" value="' + UI.esc(data.phone || '') + '" placeholder="e.g. +251 ..."></div>' +
      '<div class="field"><label for="st-email">Email</label><input class="input" id="st-email" maxlength="120" type="email" value="' + UI.esc(data.email || '') + '"></div>' +
      '<div class="field"><label for="st-currency">Currency</label><input class="input" id="st-currency" value="ETB" disabled></div>' +
      '<div class="field"><label for="st-days">Expiry warning (days)</label><input class="input" id="st-days" type="number" min="1" max="3650" value="' + data.expiry_alert_days + '"></div>' +
      '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>TIN and VAT</h3><div class="spacer"></div>' +
      '<span class="muted small">A tax decision for the pharmacy owner.</span></div>' +
      '<div class="card-body">' +
      '<div class="form-grid">' +
      '<div class="field"><label for="st-tin">TIN</label><input class="input" id="st-tin" maxlength="40" value="' + UI.esc(data.tin || '') + '" placeholder="Enter the number from the tax certificate">' +
      '<div class="hint">Digits only, 9 to 15 digits. The system never makes up a TIN. Leave it empty until the owner gives the real number.</div></div>' +
      '<div class="field"><label for="st-vat-number">VAT registration number</label><input class="input" id="st-vat-number" maxlength="40" value="' + UI.esc(data.vat_number || '') + '" placeholder="Enter the VAT registration number">' +
      '<div class="hint">Leave it empty until the owner gives the real VAT registration number.</div></div>' +
      '<div class="field"><label for="st-vat-rate">VAT rate (%)</label><input class="input" id="st-vat-rate" type="number" min="0" max="100" step="0.01" value="' + data.vat_rate + '">' +
      '<div class="hint">Use only the rate that the owner confirmed. No rate is assumed.</div></div>' +
      '<div class="field span-2"><label style="display:flex;align-items:center;gap:8px">' +
      '<input id="st-vat-on" type="checkbox"' + (data.vat_registered ? ' checked' : '') + '> This pharmacy is registered for VAT</label>' +
      '<div class="hint">When this is off, no VAT is charged or shown. When it is on, the selling price includes VAT and the VAT part is shown separately.</div></div>' +
      '</div>' +
      '<div class="alert-box"><div><div class="alert-name">Owner confirmation required</div>' +
      '<div class="alert-meta">The pharmacy owner must confirm the VAT registration, the VAT rate and the TIN before the system is used for real sales. The code does not guess them.</div></div></div>' +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>Receipt settings</h3></div>' +
      '<div class="card-body"><div class="form-grid">' +
      '<div class="field span-2"><label for="st-header">Text above the items</label><input class="input" id="st-header" maxlength="255" value="' + UI.esc(data.receipt_header || '') + '" placeholder="Optional, e.g. a licence note"></div>' +
      '<div class="field span-2"><label for="st-footer">Text below the total</label><input class="input" id="st-footer" maxlength="255" value="' + UI.esc(data.receipt_footer || '') + '"></div>' +
      '</div>' +
      '<p class="muted small">The receipt also shows the TIN when it is set, and the VAT line when VAT is on.</p>' +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>Delivery settings</h3><div class="spacer"></div>' +
      '<span class="muted small">Used by customer checkout. The server calculates the fee again for every order.</span></div>' +
      '<div class="card-body"><div class="form-grid">' +
      '<div class="field span-2"><label style="display:flex;align-items:center;gap:8px">' +
      '<input id="st-delivery-on" type="checkbox"' + (data.delivery_enabled ? ' checked' : '') + '> Delivery is available for online orders</label>' +
      '<div class="hint">When this is off, customers can only choose pay at pickup. No delivery fee is charged.</div></div>' +
      '<div class="field"><label for="st-delivery-fee">Standard delivery fee (ETB)</label>' +
      '<input class="input" id="st-delivery-fee" type="number" min="0" step="0.01" value="' + UI.esc(data.delivery_fee) + '">' +
      '<div class="hint">Charged when delivery is on and the order is below the free delivery amount. Leave 0 for free delivery.</div></div>' +
      '<div class="field"><label for="st-delivery-free">Free delivery above (ETB)</label>' +
      '<input class="input" id="st-delivery-free" type="number" min="0" step="0.01" value="' + (data.free_delivery_threshold === null ? '' : UI.esc(data.free_delivery_threshold)) + '" placeholder="Leave empty for no free delivery">' +
      '<div class="hint">Orders with a medicine subtotal at or above this amount pay no delivery fee.</div></div>' +
      '<div class="field"><label for="st-delivery-min">Minimum order amount (ETB)</label>' +
      '<input class="input" id="st-delivery-min" type="number" min="0" step="0.01" value="' + UI.esc(data.min_order_amount) + '">' +
      '<div class="hint">Orders with a medicine subtotal below this amount are refused. Leave 0 for no minimum.</div></div>' +
      '</div></div></div>' +

      '<div class="card"><div class="card-head"><h3>Bank account for transfers</h3><div class="spacer"></div>' +
      '<span class="muted small">Shown to customers who pay by bank transfer. Leave empty if you do not take bank transfers.</span></div>' +
      '<div class="card-body"><div class="form-grid">' +
      '<div class="field"><label for="st-bank-name">Bank name</label><input class="input" id="st-bank-name" maxlength="120" value="' + UI.esc(data.bank_name || '') + '"></div>' +
      '<div class="field"><label for="st-bank-acct-name">Account holder name</label><input class="input" id="st-bank-acct-name" maxlength="150" value="' + UI.esc(data.bank_account_name || '') + '"></div>' +
      '<div class="field"><label for="st-bank-acct-no">Account number</label><input class="input" id="st-bank-acct-no" maxlength="60" value="' + UI.esc(data.bank_account_number || '') + '"></div>' +
      '<div class="field"><label for="st-bank-branch">Branch</label><input class="input" id="st-bank-branch" maxlength="120" value="' + UI.esc(data.bank_branch || '') + '"></div>' +
      '<div class="field span-2"><label for="st-bank-instr">Instructions for the customer</label><textarea class="input" id="st-bank-instr" maxlength="500" rows="3">' + UI.esc(data.bank_transfer_instructions || '') + '</textarea></div>' +
      '</div></div></div>' +

      '<div class="btn-row" style="margin-top:14px">' +
      '<button class="btn primary" type="submit">Save settings</button>' +
      '<a class="btn secondary" href="#analytics">Open sales analytics</a>' +
      '</div></form>';

    var form = container.querySelector('#st-form');
    var errorBox = container.querySelector('#st-error');
    var logoInput = form.querySelector('#st-logo');
    var logoFile = form.querySelector('#st-logo-file');
    var logoClear = form.querySelector('#st-logo-clear');
    var logoPreview = form.querySelector('#st-logo-preview');

    function paintLogo() {
      var value = logoInput.value;
      var hasLogo = Boolean(value);
      if (logoPreview) {
        logoPreview.innerHTML = hasLogo ? '<img src="' + UI.esc(value) + '" alt="Pharmacy logo preview">' : '';
        logoPreview.classList.toggle('hidden', !hasLogo);
      }
      if (logoClear) logoClear.classList.toggle('hidden', !hasLogo);
    }

    if (logoFile) {
      logoFile.addEventListener('change', function () {
        var file = logoFile.files && logoFile.files[0];
        if (!file) return;
        errorBox.classList.add('hidden');
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
          logoFile.value = '';
          errorBox.textContent = 'Choose a PNG, JPG or WebP logo image.';
          errorBox.classList.remove('hidden');
          return;
        }
        if (file.size > 1024 * 1024) {
          logoFile.value = '';
          errorBox.textContent = 'The logo image must be 1 MB or smaller.';
          errorBox.classList.remove('hidden');
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          logoInput.value = String(reader.result || '');
          paintLogo();
        };
        reader.onerror = function () {
          errorBox.textContent = 'The logo file could not be read. Choose it again.';
          errorBox.classList.remove('hidden');
        };
        reader.readAsDataURL(file);
      });
    }

    if (logoClear) {
      logoClear.addEventListener('click', function () {
        logoInput.value = '';
        if (logoFile) logoFile.value = '';
        paintLogo();
      });
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      errorBox.classList.add('hidden');
      var button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Saving…';

      try {
        await UI.api('/api/settings', {
          method: 'PUT',
          body: {
            name: form.querySelector('#st-name').value,
            address: form.querySelector('#st-address').value,
            phone: form.querySelector('#st-phone').value,
            email: form.querySelector('#st-email').value,
            tin: form.querySelector('#st-tin').value,
            vat_number: form.querySelector('#st-vat-number').value,
            vat_registered: form.querySelector('#st-vat-on').checked,
            vat_rate: form.querySelector('#st-vat-rate').value,
            expiry_alert_days: form.querySelector('#st-days').value,
            logo_path: logoInput.value,
            receipt_header: form.querySelector('#st-header').value,
            receipt_footer: form.querySelector('#st-footer').value,
            bank_name: form.querySelector('#st-bank-name').value,
            bank_account_name: form.querySelector('#st-bank-acct-name').value,
            bank_account_number: form.querySelector('#st-bank-acct-no').value,
            bank_branch: form.querySelector('#st-bank-branch').value,
            bank_transfer_instructions: form.querySelector('#st-bank-instr').value,
            delivery_enabled: form.querySelector('#st-delivery-on').checked,
            delivery_fee: form.querySelector('#st-delivery-fee').value,
            free_delivery_threshold: form.querySelector('#st-delivery-free').value,
            min_order_amount: form.querySelector('#st-delivery-min').value,
          },
        });
        UI.toast('Settings saved.');
        window.BiftuViews.settings(container);
      } catch (err) {
        var detail = err.data && err.data.errors && err.data.errors[0];
        errorBox.textContent = (detail && detail.message) || err.message;
        errorBox.classList.remove('hidden');
        button.disabled = false;
        button.textContent = 'Save settings';
      }
    });
  };
})();
