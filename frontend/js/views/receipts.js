/* Bank transfer receipts: view, preview, download, approve and reject. */
(function () {
  var UI = window.BiftuUI;
  window.BiftuViews = window.BiftuViews || {};

  window.BiftuViews.receipts = async function (container) {
    var state = { status: '', q: '', page: 1 };

    container.innerHTML =
      '<div class="toolbar">' +
      '<div class="search"><input class="input" id="rcpt-q" type="search" placeholder="Search order, customer, phone or reference">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div>' +
      '<select class="input" id="rcpt-status">' +
      '<option value="">All receipts</option>' +
      '<option value="submitted">Pending</option>' +
      '<option value="verified">Approved</option>' +
      '<option value="rejected">Rejected</option>' +
      '</select>' +
      '<span class="muted small" id="rcpt-summary"></span></div>' +
      '<div class="card"><div class="card-head"><h3>Bank transfer receipts</h3><div class="spacer"></div>' +
      '<span class="muted small">Customers upload these receipts. Approving a receipt marks the order as paid.</span></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>Submitted</th><th>Customer</th><th>Order</th><th>Reference</th><th class="text-right">Amount</th>' +
      '<th>Status</th><th></th>' +
      '</tr></thead><tbody id="rcpt-body"><tr><td colspan="7" class="empty">Loading…</td></tr></tbody></table></div>' +
      '<div id="rcpt-pager"></div></div>';

    var body = container.querySelector('#rcpt-body');
    var pagerBox = container.querySelector('#rcpt-pager');
    var summary = container.querySelector('#rcpt-summary');
    var search = container.querySelector('#rcpt-q');
    var timer = null;

    search.addEventListener('input', function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = search.value.trim();
        state.page = 1;
        load();
      }, 250);
    });
    container.querySelector('#rcpt-status').addEventListener('change', function (e) {
      state.status = e.target.value;
      state.page = 1;
      load();
    });

    function fileUrl(p, download) {
      return '/api/orders/' + p.order_id + '/payment-proofs/' + p.id + '/file' + (download ? '?download=1' : '');
    }

    async function openDetail(p) {
      try {
        var res = await UI.api('/api/orders/' + p.order_id);
        var o = res.data;
        var isImage = p.mime_type && p.mime_type.indexOf('image/') === 0;
        var preview = p.has_file
          ? (isImage
              ? '<img src="' + fileUrl(p, false) + '" alt="Receipt" style="max-width:100%;max-height:320px;border-radius:8px;border:1px solid var(--line)">'
              : '<a class="btn secondary small" href="' + fileUrl(p, false) + '" target="_blank" rel="noopener">Open PDF receipt</a>')
          : '<p class="muted small">No file attached.</p>';
        var modal = UI.openModal({
          title: 'Receipt ' + p.bank_reference,
          className: 'wide',
          body:
            '<div class="grid three-col">' +
            '<div class="mini-stat"><div class="label">Status</div><div class="value">' + UI.badge(p.status) + '</div>' +
            '<div class="note">' + UI.formatDate(p.created_at, true) + '</div></div>' +
            '<div class="mini-stat"><div class="label">Customer</div><div class="value small">' + UI.esc(p.customer_name) + '</div>' +
            '<div class="note">' + UI.esc(p.customer_phone || '') + '</div></div>' +
            '<div class="mini-stat"><div class="label">Order</div><div class="value small">' + UI.esc(o.order_no) + '</div>' +
            '<div class="note">Total ' + UI.money(o.total) + ' ETB</div></div>' +
            '</div>' +
            '<div class="section-title"><h2>Receipt details</h2></div>' +
            '<div class="form-grid">' +
            '<div class="stat-line"><span>Transaction reference</span><strong>' + UI.esc(p.bank_reference) + '</strong></div>' +
            '<div class="stat-line"><span>Transferred amount</span><strong>' + UI.money(p.amount) + ' ETB</strong></div>' +
            '<div class="stat-line"><span>Order amount</span><strong>' + UI.money(o.total) + ' ETB</strong></div>' +
            '<div class="stat-line"><span>File</span><strong>' + UI.esc(p.original_name || '—') + '</strong></div>' +
            (p.description ? '<div class="stat-line"><span>Description</span><strong>' + UI.esc(p.description) + '</strong></div>' : '') +
            (p.verified_at ? '<div class="stat-line"><span>Verified</span><strong>' + UI.formatDate(p.verified_at, true) + (p.verified_by_name ? ' by ' + UI.esc(p.verified_by_name) : '') + '</strong></div>' : '') +
            (p.staff_note ? '<div class="stat-line"><span>Staff note</span><strong>' + UI.esc(p.staff_note) + '</strong></div>' : '') +
            '</div>' +
            '<div class="section-title"><h2>Preview</h2></div>' +
            '<div style="margin-bottom:8px">' + preview + '</div>' +
            (p.has_file ? '<div class="btn-row"><a class="btn secondary small" href="' + fileUrl(p, true) + '" target="_blank" rel="noopener">Download original</a></div>' : ''),
          footer:
            '<button class="btn secondary" type="button" data-act="close">Close</button>' +
            (p.status === 'submitted'
              ? '<button class="btn primary small" type="button" data-verify="' + p.id + '">Approve receipt</button>' +
                '<button class="btn danger small" type="button" data-reject="' + p.id + '">Reject receipt</button>'
              : ''),
        });
        modal.querySelector('[data-act="close"]').addEventListener('click', UI.closeModal);

        if (p.status === 'submitted') {
          var verifyBtn = modal.querySelector('[data-verify]');
          var rejectBtn = modal.querySelector('[data-reject]');
          if (verifyBtn) {
            verifyBtn.addEventListener('click', async function () {
              if (!(await UI.confirm('Approve this payment? Check the receipt in your bank account first.', 'Approve payment'))) return;
              verifyBtn.disabled = true;
              try {
                await UI.api('/api/orders/' + p.order_id + '/payment-proofs/' + p.id + '/verify', { method: 'POST', body: {} });
                UI.toast('Payment verified.');
                UI.closeModal();
                load();
              } catch (err) {
                verifyBtn.disabled = false;
                UI.toast(err.message, 'error');
              }
            });
          }
          if (rejectBtn) {
            rejectBtn.addEventListener('click', async function () {
              var note = window.prompt('Reason for rejecting this payment (shown to the customer):');
              if (note === null) return;
              note = note.trim();
              if (!note) {
                UI.toast('Enter the reason for rejection.', 'error');
                return;
              }
              rejectBtn.disabled = true;
              try {
                await UI.api('/api/orders/' + p.order_id + '/payment-proofs/' + p.id + '/reject', { method: 'POST', body: { note: note } });
                UI.toast('Payment proof rejected.');
                UI.closeModal();
                load();
              } catch (err) {
                rejectBtn.disabled = false;
                UI.toast(err.message, 'error');
              }
            });
          }
        }
      } catch (err) {
        UI.toast(err.message, 'error');
      }
    }

    async function load() {
      body.innerHTML = '<tr><td colspan="7" class="empty">Loading…</td></tr>';
      var query = new URLSearchParams({ page: state.page, limit: 20 });
      if (state.status) query.set('status', state.status);
      if (state.q) query.set('q', state.q);
      try {
        var result = await UI.api('/api/orders/payment-proofs?' + query.toString());
      } catch (err) {
        body.innerHTML = '<tr><td colspan="7" class="empty">' + UI.esc(err.message) + '</td></tr>';
        return;
      }
      var rows = result.data || [];
      summary.textContent = result.total + ' receipt(s)';
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="7" class="empty">No receipt for this filter.</td></tr>';
        pagerBox.innerHTML = '';
        return;
      }
      body.innerHTML = rows
        .map(function (p) {
          var isImage = p.mime_type && p.mime_type.indexOf('image/') === 0;
          return (
            '<tr>' +
            '<td class="nowrap">' + UI.formatDate(p.created_at, true) + '</td>' +
            '<td class="name">' + UI.esc(p.customer_name) + '<div class="small muted">' + UI.esc(p.customer_phone || '') + '</div></td>' +
            '<td class="nowrap"><strong>' + UI.esc(p.order_no) + '</strong><div class="small muted">' + UI.money(p.order_total) + ' ETB</div></td>' +
            '<td>' + UI.esc(p.bank_reference) + (p.description ? '<div class="small muted">' + UI.esc(p.description) + '</div>' : '') + '</td>' +
            '<td class="text-right nowrap">' + UI.money(p.amount) + ' ETB</td>' +
            '<td>' + UI.badge(p.status) + (p.verified_at ? '<div class="small muted">' + UI.formatDate(p.verified_at, true) + '</div>' : '') + '</td>' +
            '<td><button class="btn secondary small" type="button" data-open="' + p.id + '">View</button>' +
            (isImage ? '' : '') +
            '</td>' +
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
      body.querySelectorAll('[data-open]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = Number(btn.getAttribute('data-open'));
          var p = rows.find(function (row) { return Number(row.id) === id; });
          if (p) openDetail(p);
        });
      });
    }

    await load();
  };
})();