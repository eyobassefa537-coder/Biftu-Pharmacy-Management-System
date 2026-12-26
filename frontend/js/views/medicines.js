/* Medicine catalog: list, search, add, edit, enable and disable. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  var UNITS = ['Tablet', 'Capsule', 'Bottle', 'Box', 'Tube', 'Sachet', 'Ampoule', 'Vial', 'Piece', 'ml', 'g'];

  function optionList(items, selected, emptyLabel) {
    var html = '<option value="">' + UI.esc(emptyLabel) + '</option>';
    items.forEach(function (item) {
      html +=
        '<option value="' + item.id + '"' + (String(item.id) === String(selected) ? ' selected' : '') + '>' +
        UI.esc(item.name) + '</option>';
    });
    return html;
  }

  function unitOptions(selected) {
    return UNITS.map(function (unit) {
      return '<option value="' + unit + '"' + (unit === selected ? ' selected' : '') + '>' + unit + '</option>';
    }).join('');
  }

  window.BiftuViews.medicines = async function (container) {
    var state = {
      q: '',
      category: '',
      active: '1',
      stock: '',
      page: 1,
      categories: [],
      manufacturers: [],
    };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="med-search" type="search" placeholder="Search name, generic, brand, code or barcode">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="med-category"><option value="">All categories</option></select>' +
      '<select class="input" id="med-status">' +
      '<option value="1">Active only</option><option value="0">Disabled only</option><option value="">All records</option>' +
      '</select>' +
      '<select class="input" id="med-stock">' +
      '<option value="">Any stock</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="expired">Has expired stock</option>' +
      '</select>' +
      '<div class="btn-row" id="med-buttons"></div>' +
      '</div>' +
      '<div class="card"><div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Image</th><th>Code</th><th>Medicine</th><th>Category</th><th>Form</th><th>Price</th><th>Stock</th><th>Status</th><th></th>' +
      '</tr></thead><tbody id="med-body"><tr><td colspan="9" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="med-pager"></div></div>';

    var body = container.querySelector('#med-body');
    var pagerBox = container.querySelector('#med-pager');
    var buttons = container.querySelector('#med-buttons');

    if (UI.can('medicines.manage')) {
      buttons.innerHTML =
        '<button class="btn primary" type="button" id="med-add">Add medicine</button>' +
        '<button class="btn secondary" type="button" id="med-cats">Categories</button>' +
        '<button class="btn secondary" type="button" id="med-mans">Manufacturers</button>' +
        '<button class="btn secondary" type="button" id="med-org">Organize images</button>';
      buttons.querySelector('#med-add').addEventListener('click', function () {
        openForm();
      });
      buttons.querySelector('#med-cats').addEventListener('click', openCategories);
      buttons.querySelector('#med-mans').addEventListener('click', openManufacturers);
      buttons.querySelector('#med-org').addEventListener('click', async function () {
        try {
          var res = await UI.api('/api/medicines/images/organize', { method: 'POST' });
          UI.toast('Organized ' + (res.data.updated || 0) + ' medicine image(s).');
          load();
        } catch (err) {
          UI.toast(err.message, 'error');
        }
      });
    }

    var search = container.querySelector('#med-search');
    var timer = null;
    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });

    container.querySelector('#med-category').addEventListener('change', function (event) {
      state.category = event.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#med-status').addEventListener('change', function (event) {
      state.active = event.target.value;
      state.page = 1;
      load();
    });
    container.querySelector('#med-stock').addEventListener('change', function (event) {
      state.stock = event.target.value;
      state.page = 1;
      load();
    });

    async function loadMeta() {
      try {
        var results = await Promise.all([
          UI.api('/api/medicines/meta/categories'),
          UI.api('/api/medicines/meta/manufacturers'),
        ]);
        state.categories = results[0].data;
        state.manufacturers = results[1].data;
        var select = container.querySelector('#med-category');
        var current = select.value;
        select.innerHTML = '<option value="">All categories</option>' + state.categories
          .map(function (c) {
            return '<option value="' + c.id + '">' + UI.esc(c.name) + '</option>';
          })
          .join('');
        select.value = current;
      } catch (err) {
        UI.toast(err.message, 'error');
      }
    }

    async function load() {
      body.innerHTML = '<tr><td colspan="9" class="empty">Loading…</td></tr>';
      var params = new URLSearchParams({ page: state.page, limit: 15 });
      if (state.q) params.set('q', state.q);
      if (state.category) params.set('category', state.category);
      if (state.active !== '') params.set('active', state.active);
      if (state.stock) params.set('stock', state.stock);

      try {
        var result = await UI.api('/api/medicines?' + params.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="9" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }

      if (result.data.length === 0) {
        body.innerHTML = '<tr><td colspan="9" class="empty">No medicine matches. Change the search or add a medicine.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }

      body.innerHTML = result.data
        .map(function (med) {
          var actions = '';
          if (UI.can('medicines.view')) {
            actions += '<button class="btn secondary small" type="button" data-detail="' + med.id + '">View</button>';
          }
          if (UI.can('medicines.manage')) {
            actions += '<button class="btn secondary small" type="button" data-edit="' + med.id + '">Edit</button>';
            actions +=
              '<button class="btn ghost small" type="button" data-toggle="' + med.id + '" data-active="' + med.is_active + '">' +
              (med.is_active ? 'Disable' : 'Enable') + '</button>';
          }
          return (
            '<tr>' +
            '<td>' + UI.medicineImage(med) + '</td>' +
            '<td class="nowrap"><strong>' + UI.esc(med.code) + '</strong></td>' +
            '<td><div class="name">' + UI.esc(med.name) + '</div>' +
            '<div class="sub">' + UI.esc([med.generic_name, med.brand_name].filter(Boolean).join(' · ') || '—') + '</div></td>' +
            '<td>' + UI.esc(med.category_name || '—') + '</td>' +
            '<td class="nowrap">' + UI.esc([med.dosage_form, med.strength].filter(Boolean).join(' ') || '—') + '</td>' +
            '<td class="nowrap">' + UI.money(med.selling_price) + ' ETB</td>' +
            '<td class="nowrap"><strong>' + med.stock_quantity + '</strong> <span class="small muted">' + UI.esc(med.unit) + '</span></td>' +
            '<td>' + UI.badge(med.stock_status) + '</td>' +
            '<td><div class="tbl-actions">' + actions + '</div></td>' +
            '</tr>'
          );
        })
        .join('');

      pagerBox.innerHTML = '';
      pagerBox.appendChild(
        UI.pager(result, function (page) {
          state.page = page;
          load();
        })
      );

      body.querySelectorAll('[data-detail]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openDetail(btn.getAttribute('data-detail'));
        });
      });
      body.querySelectorAll('[data-edit]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var res = await UI.api('/api/medicines/' + btn.getAttribute('data-edit'));
          openForm(res.data);
        });
      });
      body.querySelectorAll('[data-toggle]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var active = btn.getAttribute('data-active') === 'true';
          try {
            await UI.api('/api/medicines/' + btn.getAttribute('data-toggle') + '/status', {
              method: 'PATCH',
              body: { is_active: !active },
            });
            UI.toast(active ? 'Medicine disabled.' : 'Medicine enabled.');
            load();
          } catch (err) {
            UI.toast(err.message, 'error');
          }
        });
      });
    }

    function field(id, label, value, extra) {
      return (
        '<div class="field"><label for="' + id + '">' + label + '</label>' +
        '<input class="input" id="' + id + '" value="' + UI.esc(value === undefined || value === null ? '' : value) + '" ' +
        (extra || '') + '></div>'
      );
    }

    function openForm(med) {
      var isEdit = Boolean(med);
      var m = med || {};
      var bodyHtml =
        '<div class="form-error hidden" id="form-error"></div>' +
        '<div class="form-grid">' +
        field('f-name', 'Name *', m.name, 'maxlength="150"') +
        field('f-code', 'Medicine code', m.code, 'maxlength="40" placeholder="Empty = make one"') +
        field('f-generic', 'Generic name', m.generic_name, 'maxlength="150"') +
        field('f-brand', 'Brand name', m.brand_name, 'maxlength="150"') +
        '<div class="field"><label for="f-category">Category</label><select class="input" id="f-category">' +
        optionList(state.categories, m.category_id, 'No category') + '</select></div>' +
        '<div class="field"><label for="f-manufacturer">Manufacturer</label><select class="input" id="f-manufacturer">' +
        optionList(state.manufacturers, m.manufacturer_id, 'No manufacturer') + '</select></div>' +
        field('f-dosage', 'Dosage form', m.dosage_form, 'maxlength="40" placeholder="Tablet, syrup…"') +
        field('f-strength', 'Strength', m.strength, 'maxlength="40" placeholder="500 mg"') +
        '<div class="field"><label for="f-unit">Unit of measure</label><select class="input" id="f-unit">' +
        unitOptions(m.unit || 'Tablet') + '</select></div>' +
        field('f-barcode', 'Barcode', m.barcode, 'maxlength="60"') +
        field('f-cost', 'Purchase price (ETB)', m.purchase_cost, 'type="number" min="0" step="0.01"') +
        field('f-price', 'Selling price (ETB) *', m.selling_price, 'type="number" min="0" step="0.01"') +
        field('f-min', 'Minimum stock level', m.min_stock_level === undefined ? 10 : m.min_stock_level, 'type="number" min="0" step="1"') +
        '<div class="field"><label for="f-rx">Prescription type</label><select class="input" id="f-rx">' +
        ['otc', 'prescription', 'controlled'].map(function (type) {
          return '<option value="' + type + '"' + (m.prescription_type === type ? ' selected' : '') + '>' +
            (type === 'otc' ? 'Over the counter' : type === 'prescription' ? 'Prescription only' : 'Controlled') +
            '</option>';
        }).join('') + '</select></div>' +
        '<div class="field span-2"><label for="f-desc">Description</label>' +
        '<textarea class="input" id="f-desc" maxlength="500">' + UI.esc(m.description) + '</textarea></div>' +
        '<div class="field span-2"><label for="f-image">Image path (optional)</label>' +
        '<input class="input" id="f-image" value="' + UI.esc(m.image_url || '') + '" maxlength="500" placeholder="Empty = choose or draw one automatically">' +
        '<div class="small muted" style="margin-top:4px">Local files only, for example /images/medicines/paracetamol-500-mg-tablet.jpg.</div></div>' +
        (isEdit
          ? ''
          : '<div class="field"><label for="f-open">Opening stock (optional)</label>' +
            '<input class="input" id="f-open" type="number" min="0" step="1" value="0"></div>' +
            field('f-batch', 'Batch number', '', 'maxlength="60" placeholder="e.g. LOT-001"') +
            field('f-expiry', 'Expiry date', '', 'type="date"')) +
        '</div>';

      var modal = UI.openModal({
        title: isEdit ? 'Edit medicine' : 'Add medicine',
        className: '',
        body: bodyHtml,
        footer:
          '<button class="btn secondary" type="button" data-act="cancel">Cancel</button>' +
          '<button class="btn primary" type="button" data-act="save">' + (isEdit ? 'Save changes' : 'Add medicine') + '</button>',
      });

      var errorBox = modal.querySelector('#form-error');
      function showError(msg) {
        errorBox.textContent = msg;
        errorBox.classList.remove('hidden');
      }

      modal.querySelector('[data-act="cancel"]').addEventListener('click', UI.closeModal);
      modal.querySelector('[data-act="save"]').addEventListener('click', async function () {
        var payload = {
          name: modal.querySelector('#f-name').value,
          code: modal.querySelector('#f-code').value,
          generic_name: modal.querySelector('#f-generic').value,
          brand_name: modal.querySelector('#f-brand').value,
          category_id: modal.querySelector('#f-category').value || null,
          manufacturer_id: modal.querySelector('#f-manufacturer').value || null,
          dosage_form: modal.querySelector('#f-dosage').value,
          strength: modal.querySelector('#f-strength').value,
          unit: modal.querySelector('#f-unit').value,
          barcode: modal.querySelector('#f-barcode').value,
          purchase_cost: modal.querySelector('#f-cost').value || 0,
          selling_price: modal.querySelector('#f-price').value || 0,
          min_stock_level: modal.querySelector('#f-min').value || 0,
          prescription_type: modal.querySelector('#f-rx').value,
          description: modal.querySelector('#f-desc').value,
          image_url: modal.querySelector('#f-image').value,
        };
        if (!isEdit) {
          payload.opening_quantity = modal.querySelector('#f-open').value || 0;
          payload.batch_number = modal.querySelector('#f-batch').value;
          payload.expiry_date = modal.querySelector('#f-expiry').value;
        }
        if (!payload.name.trim()) {
          showError('Enter the medicine name.');
          return;
        }
        if (Number(payload.selling_price) < 0) {
          showError('The selling price cannot be negative.');
          return;
        }
        if (!isEdit && Number(payload.opening_quantity) > 0 && !payload.expiry_date) {
          showError('Give the expiry date for the opening stock.');
          return;
        }

        var saveBtn = modal.querySelector('[data-act="save"]');
        saveBtn.disabled = true;
        try {
          if (isEdit) {
            await UI.api('/api/medicines/' + m.id, { method: 'PUT', body: payload });
            UI.toast('Medicine updated.');
          } else {
            await UI.api('/api/medicines', { method: 'POST', body: payload });
            UI.toast('Medicine added.');
          }
          UI.closeModal();
          await loadMeta();
          load();
        } catch (err) {
          saveBtn.disabled = false;
          var detail = err.data && err.data.errors && err.data.errors[0];
          showError((detail && detail.message) || err.message);
        }
      });
    }

    async function openDetail(id) {
      try {
        var res = await UI.api('/api/medicines/' + id);
        var med = res.data;
        var rows = med.batches.length
          ? med.batches
              .map(function (b) {
                var expired = b.days_to_expiry < 0;
                return (
                  '<tr><td>' + UI.esc(b.batch_number) + '</td>' +
                  '<td class="nowrap">' + UI.formatDate(b.expiry_date) + '</td>' +
                  '<td class="nowrap">' + b.quantity_available + '</td>' +
                  '<td class="nowrap">' + UI.money(b.purchase_price) + '</td>' +
                  '<td class="nowrap">' + UI.money(b.selling_price) + '</td>' +
                  '<td>' + (expired ? UI.badge('expired') : UI.badge(b.status)) + '</td></tr>'
                );
              })
              .join('')
          : '<tr><td colspan="6" class="empty">No batch yet. Receive stock first.</td></tr>';

        UI.openModal({
          title: med.name,
          className: 'wide',
          body:
            '<div class="grid three-col">' +
            '<div class="mini-stat"><div class="label">Code</div><div class="value small">' + UI.esc(med.code) + '</div></div>' +
            '<div class="mini-stat"><div class="label">Stock</div><div class="value">' + med.stock_quantity + ' ' + UI.esc(med.unit) + '</div><div class="note">Minimum ' + med.min_stock_level + '</div></div>' +
            '<div class="mini-stat"><div class="label">Price</div><div class="value">' + UI.money(med.selling_price) + ' ETB</div><div class="note">Cost ' + UI.money(med.purchase_cost) + '</div></div>' +
            '</div>' +
            '<div class="section-title"><h2>Details</h2></div>' +
            '<div class="form-grid">' +
            '<div class="stat-line"><span class="muted">Generic name</span><strong>' + UI.esc(med.generic_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span class="muted">Brand name</span><strong>' + UI.esc(med.brand_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span class="muted">Category</span><strong>' + UI.esc(med.category_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span class="muted">Manufacturer</span><strong>' + UI.esc(med.manufacturer_name || '—') + '</strong></div>' +
            '<div class="stat-line"><span class="muted">Dosage</span><strong>' + UI.esc([med.dosage_form, med.strength].filter(Boolean).join(' ') || '—') + '</strong></div>' +
            '<div class="stat-line"><span class="muted">Barcode</span><strong>' + UI.esc(med.barcode || '—') + '</strong></div>' +
            '</div>' +
            '<div class="section-title"><h2>Batches</h2></div>' +
            '<div class="table-wrap"><table class="data compact"><thead><tr>' +
            '<th>Batch</th><th>Expiry</th><th>Available</th><th>Cost</th><th>Price</th><th>State</th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>',
          footer: '<button class="btn secondary" type="button" data-act="close">Close</button>',
        });
        document.querySelector('.modal [data-act="close"]').addEventListener('click', UI.closeModal);
      } catch (err) {
        UI.toast(err.message, 'error');
      }
    }

    function openCategories() {
      var modal = UI.openModal({
        title: 'Medicine categories',
        body:
          '<div class="field"><label for="cat-name">New category</label>' +
          '<input class="input" id="cat-name" maxlength="80" placeholder="e.g. Antibiotic"></div>' +
          '<div id="cat-list"></div>',
        footer:
          '<button class="btn secondary" type="button" data-act="close">Close</button>' +
          '<button class="btn primary" type="button" data-act="add">Add category</button>',
      });
      modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);

      function paint() {
        modal.querySelector('#cat-list').innerHTML = state.categories.length
          ? state.categories
              .map(function (c) {
                return '<div class="stat-line"><span>' + UI.esc(c.name) + '</span><span class="muted small">' +
                  c.medicine_count + ' medicine(s)</span></div>';
              })
              .join('')
          : '<div class="empty">No category yet.</div>';
      }
      paint();

      modal.querySelector('[data-act="add"]').addEventListener('click', async function () {
        var name = modal.querySelector('#cat-name').value.trim();
        if (!name) return;
        try {
          await UI.api('/api/medicines/meta/categories', { method: 'POST', body: { name: name } });
          modal.querySelector('#cat-name').value = '';
          await loadMeta();
          paint();
          UI.toast('Category added.');
        } catch (err) {
          UI.toast(err.message, 'error');
        }
      });
    }

    function openManufacturers() {
      var modal = UI.openModal({
        title: 'Manufacturers',
        body:
          '<div class="field"><label for="man-name">New manufacturer</label>' +
          '<input class="input" id="man-name" maxlength="150" placeholder="e.g. Cadila Pharmaceuticals"></div>' +
          '<div class="field"><label for="man-country">Country</label>' +
          '<input class="input" id="man-country" maxlength="80" placeholder="e.g. India"></div>' +
          '<div id="man-list"></div>',
        footer:
          '<button class="btn secondary" type="button" data-act="close">Close</button>' +
          '<button class="btn primary" type="button" data-act="add">Add manufacturer</button>',
      });
      modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);

      function paint() {
        modal.querySelector('#man-list').innerHTML = state.manufacturers.length
          ? state.manufacturers
              .map(function (m) {
                return '<div class="stat-line"><span>' + UI.esc(m.name) + '</span><span class="muted small">' +
                  (m.country ? UI.esc(m.country) + ' · ' : '') + m.medicine_count + ' medicine(s)</span></div>';
              })
              .join('')
          : '<div class="empty">No manufacturer yet.</div>';
      }
      paint();

      modal.querySelector('[data-act="add"]').addEventListener('click', async function () {
        var name = modal.querySelector('#man-name').value.trim();
        if (!name) return;
        try {
          await UI.api('/api/medicines/meta/manufacturers', {
            method: 'POST',
            body: { name: name, country: modal.querySelector('#man-country').value },
          });
          modal.querySelector('#man-name').value = '';
          modal.querySelector('#man-country').value = '';
          await loadMeta();
          paint();
          UI.toast('Manufacturer added.');
        } catch (err) {
          UI.toast(err.message, 'error');
        }
      });
    }

    await loadMeta();
    await load();
  };
})();
