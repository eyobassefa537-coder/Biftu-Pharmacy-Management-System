/* Suppliers: records and contact details. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  window.BiftuViews.suppliers = async function (container) {
    var state = { q: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="sp-q" type="search" placeholder="Search supplier, contact or phone">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<div class="btn-row">' +
      (UI.can('suppliers.manage') ? '<button class="btn primary" type="button" id="sp-add">Add supplier</button>' : '') +
      '</div></div>' +
      '<div class="card"><div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Supplier</th><th>Contact</th><th>Phone</th><th>Email</th><th class="text-right">Purchases</th>' +
      '<th class="text-right">Total cost</th><th>State</th><th></th>' +
      '</tr></thead><tbody id="sp-body"><tr><td colspan="8" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="sp-pager"></div></div>';

    var body = container.querySelector('#sp-body');
    var pagerBox = container.querySelector('#sp-pager');

    if (container.querySelector('#sp-add')) {
      container.querySelector('#sp-add').addEventListener('click', function () {
        openForm();
      });
    }

    var search = container.querySelector('#sp-q');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });

    async function load() {
      var params = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.q) params.set('q', state.q);
      try {
        var result = await UI.api('/api/suppliers?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="8" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      body.innerHTML = result.data.length
        ? result.data
            .map(function (s) {
              return (
                '<tr><td><div class="name">' + UI.esc(s.name) + '</div>' +
                '<div class="sub">' + UI.esc(s.address || '') + '</div></td>' +
                '<td>' + UI.esc(s.contact_person || '—') + '</td>' +
                '<td class="nowrap">' + UI.esc(s.phone || '—') + '</td>' +
                '<td>' + UI.esc(s.email || '—') + '</td>' +
                '<td class="text-right">' + s.purchase_count + '</td>' +
                '<td class="text-right">' + UI.money(s.purchase_total) + '</td>' +
                '<td>' + UI.badge(s.is_active ? 'active' : 'inactive') + '</td>' +
                '<td><div class="tbl-actions">' +
                (UI.can('suppliers.manage')
                  ? '<button class="btn secondary small" type="button" data-edit="' + s.id + '">Edit</button>'
                  : '') +
                '</div></td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="8" class="empty">No supplier yet.</td></tr>';

      pagerBox.innerHTML = '';
      pagerBox.appendChild(
        UI.pager(result, function (page) {
          state.page = page;
          load();
        })
      );

      body.querySelectorAll('[data-edit]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var res = await UI.api('/api/suppliers/' + btn.getAttribute('data-edit'));
          openForm(res.data);
        });
      });
    }

    function openForm(supplier) {
      var isEdit = Boolean(supplier);
      var s = supplier || {};
      var modal = UI.openModal({
        title: isEdit ? 'Edit supplier' : 'Add supplier',
        body:
          '<div class="form-error hidden" id="sp-error"></div>' +
          '<div class="form-grid">' +
          '<div class="field span-2"><label for="s-name">Name *</label><input class="input" id="s-name" maxlength="150" value="' + UI.esc(s.name) + '"></div>' +
          '<div class="field"><label for="s-contact">Contact person</label><input class="input" id="s-contact" maxlength="120" value="' + UI.esc(s.contact_person) + '"></div>' +
          '<div class="field"><label for="s-phone">Phone</label><input class="input" id="s-phone" maxlength="40" value="' + UI.esc(s.phone) + '"></div>' +
          '<div class="field"><label for="s-email">Email</label><input class="input" id="s-email" maxlength="120" value="' + UI.esc(s.email) + '"></div>' +
          '<div class="field"><label for="s-address">Address</label><input class="input" id="s-address" maxlength="255" value="' + UI.esc(s.address) + '"></div>' +
          '<div class="field span-2"><label for="s-notes">Notes</label><textarea class="input" id="s-notes" maxlength="500">' + UI.esc(s.notes) + '</textarea></div>' +
          '</div>',
        footer:
          '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
          '<button class="btn primary" type="button" data-act="save">' + (isEdit ? 'Save changes' : 'Add supplier') + '</button>',
      });

      var errorBox = modal.querySelector('#sp-error');
      modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
      modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
        var btn = modal.querySelector('[data-act="save"]');
        btn.disabled = true;
        try {
          var payload = {
            name: modal.querySelector('#s-name').value,
            contact_person: modal.querySelector('#s-contact').value,
            phone: modal.querySelector('#s-phone').value,
            email: modal.querySelector('#s-email').value,
            address: modal.querySelector('#s-address').value,
            notes: modal.querySelector('#s-notes').value,
          };
          if (isEdit) {
            await UI.api('/api/suppliers/' + s.id, { method: 'PUT', body: payload });
            UI.toast('Supplier updated.');
          } else {
            await UI.api('/api/suppliers', { method: 'POST', body: payload });
            UI.toast('Supplier added.');
          }
          UI.closeModal();
          load();
        } catch (err) {
          btn.disabled = false;
          errorBox.textContent = (err.data.errors && err.data.errors[0] && err.data.errors[0].message) || err.message;
          errorBox.classList.remove('hidden');
        }
      });
    }

    load();
  };
})();
