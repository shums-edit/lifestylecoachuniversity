/*
 * admin-regs.js — Registrations tab: stats, filters, sortable table,
 * Given/Pending toggle, per-row Time button, delete-to-recycle-bin, bulk actions.
 * Filters live in static HTML and only <tbody> is re-drawn, so typing in a
 * filter box never loses focus.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC, A = LUC.A, L = LUC.logic, S = LUC.S, el = LUC.el, ui = LUC.ui, $ = A.$;

  var F = { name: '', token: '', status: 'all', tickets: '', exact: false, category: '', tabTeam: '', sort: 'desc' };
  var selected = {};          // id → true
  var timeShown = {};         // id → true
  var shown = [];             // currently displayed (filtered) registrations

  function srv() { return root.firebase.firestore.FieldValue.serverTimestamp(); }

  // ---------------------------------------------------------------- stats
  function renderStats() {
    var st = L.computeStats(A.regs);
    $('stCount').textContent = String(st.count);
    $('stTickets').textContent = String(st.ticketsGiven);
    $('stExpected').textContent = LUC.money(st.expected);
    $('stCollected').textContent = LUC.money(st.collected);
    var ul = $('stBreakdown'); LUC.clear(ul);
    Object.keys(st.byCategoryGiven).sort().forEach(function (name) {
      ul.appendChild(el('li', {}, el('span', { text: name }), el('b', { text: String(st.byCategoryGiven[name]) })));
    });
    if (!ul.firstChild) ul.appendChild(el('li', { class: 'muted', text: 'None given yet' }));
    $('binBadge').textContent = String(A.regs.filter(function (r) { return r.deleted; }).length);
  }

  function renderCategoryFilter() {
    var sel = $('fCategory'), names = L.categoryNames(A.regs.filter(function (r) { return !r.deleted; }));
    var cur = F.category;
    LUC.clear(sel);
    sel.appendChild(el('option', { value: '', text: 'All categories' }));
    names.forEach(function (n) { sel.appendChild(el('option', { value: n, text: n })); });
    if (cur && names.indexOf(cur) === -1) { F.category = ''; cur = ''; }
    sel.value = cur;
  }

  function renderTabFilter() {
    var sel = $('fTab'), names = L.tabTeamNames(A.regs.filter(function (r) { return !r.deleted; }));
    var cur = F.tabTeam;
    LUC.clear(sel);
    sel.appendChild(el('option', { value: '', text: 'All' }));
    names.forEach(function (n) { sel.appendChild(el('option', { value: n, text: n })); });
    if (cur && names.indexOf(cur) === -1) { F.tabTeam = ''; cur = ''; }
    sel.value = cur;
    var label = A.config ? A.config.tabTeamLabel : 'Tab Team';
    $('fTabLabel').textContent = label;
    Array.prototype.forEach.call(document.querySelectorAll('.th-tab'), function (th) { th.textContent = label; });
  }

  function renderStatusOptions() {
    var c = L.statusCounts(A.regs, F), sel = $('fStatus');
    var labels = { all: 'All (' + c.all + ')', Given: 'Given (' + c.Given + ')', Pending: 'Pending (' + c.Pending + ')' };
    Array.prototype.forEach.call(sel.options, function (o) { o.textContent = labels[o.value]; });
    sel.value = F.status;
  }

  // ---------------------------------------------------------------- table
  function renderTable() {
    shown = L.applyFilters(A.regs, F);
    // drop selections that no longer exist / are hidden
    var ids = {}; shown.forEach(function (r) { ids[r.id] = true; });
    Object.keys(selected).forEach(function (id) { if (!ids[id]) delete selected[id]; });

    var body = $('regBody'); LUC.clear(body);
    if (!shown.length) {
      body.appendChild(el('tr', {}, el('td', { colspan: '10', class: 'empty', text: A.ready.regs ? 'No registrations match.' : 'Loading…' })));
    }
    shown.forEach(function (r) {
      var cb = el('input', { type: 'checkbox', checked: !!selected[r.id], 'aria-label': 'Select token ' + L.tokenLabel(r.tokenNum),
        on: { change: function (e) { if (e.target.checked) selected[r.id] = true; else delete selected[r.id]; syncBulk(); } } });
      var statusBtn = el('button', { type: 'button', class: 'pill ' + (r.status === 'Given' ? 'given' : 'pending'),
        title: 'Click to change', text: r.status,
        on: { click: function () { toggleStatus(r, statusBtn); } } });
      var timeCell = timeShown[r.id]
        ? el('span', { class: 'time-text', text: LUC.dateTime(r.createdAt) })
        : el('button', { type: 'button', class: 'btn ghost small', text: 'Time',
            on: { click: function () { timeShown[r.id] = true; renderTable(); } } });
      body.appendChild(el('tr', {},
        el('td', { class: 'sel' }, cb),
        el('td', { class: 'tok', text: L.tokenLabel(r.tokenNum) }),
        el('td', { class: 'nm', text: r.name }),
        el('td', { class: 'nm', text: r.tabTeam }),
        el('td', {}, r.items.map(function (i) { return el('div', { class: 'cat-line', text: i.name + ' × ' + i.qty }); })),
        el('td', { class: 'num', text: String(r.ticketCount) }),
        el('td', { class: 'num', text: LUC.money(r.amount) }),
        el('td', {}, statusBtn),
        el('td', {}, timeCell),
        el('td', {}, el('button', { type: 'button', class: 'btn ghost small', text: 'Delete', 'aria-label': 'Delete token ' + L.tokenLabel(r.tokenNum),
          on: { click: function () { deleteOne(r); } } }))));
    });
    $('resultLine').textContent = A.ready.regs ? ('Showing ' + shown.length + ' of ' + L.computeStats(A.regs).count + ' registrations') : '';
    syncBulk();
  }

  function syncBulk() {
    var n = Object.keys(selected).length;
    ['bulkGiven', 'bulkPending', 'bulkDelete'].forEach(function (id) { $(id).disabled = n === 0; });
    $('bulkDelete').textContent = n ? 'Delete selected (' + n + ')' : 'Delete selected';
    var all = $('selAll');
    all.checked = shown.length > 0 && n === shown.length;
    all.indeterminate = n > 0 && n < shown.length;
  }

  function renderAll() {
    renderStats(); renderCategoryFilter(); renderTabFilter(); renderStatusOptions(); renderTable();
  }

  // ---------------------------------------------------------------- actions
  async function toggleStatus(r, btn) {
    btn.disabled = true;
    var next = r.status === 'Given' ? 'Pending' : 'Given';
    var ok = await A.safeWrite(function () { return A.regRef(r.id).update({ status: next }); });
    if (!ok) btn.disabled = false;
  }

  async function deleteOne(r) {
    var yes = await ui.confirm('Move token ' + L.tokenLabel(r.tokenNum) + ' (' + r.name + ') to the recycle bin?', { yes: 'Yes, delete', no: 'No' });
    if (!yes) return;
    delete selected[r.id];
    await A.safeWrite(function () { return A.regRef(r.id).update({ deleted: true, deletedAt: srv() }); }, 'Moved to recycle bin.');
  }

  function pickedRegs() { return shown.filter(function (r) { return selected[r.id]; }); }

  async function bulkStatus(status) {
    var list = pickedRegs().filter(function (r) { return r.status !== status; });
    if (!list.length) return;
    await A.safeWrite(function () { return A.batchRun(list, function (b, r) { b.update(A.regRef(r.id), { status: status }); }); },
      list.length + ' marked ' + status + '.');
  }

  async function bulkDelete() {
    var list = pickedRegs();
    if (!list.length) return;
    var yes = await ui.confirm('Move ' + list.length + ' selected registration' + (list.length === 1 ? '' : 's') + ' to the recycle bin?', { yes: 'Yes, delete', no: 'No' });
    if (!yes) return;
    selected = {};
    await A.safeWrite(function () { return A.batchRun(list, function (b, r) { b.update(A.regRef(r.id), { deleted: true, deletedAt: srv() }); }); },
      list.length + ' moved to recycle bin.');
  }

  // ---------------------------------------------------------------- wiring
  function bind() {
    function on(id, ev, fn) { $(id).addEventListener(ev, fn); }
    on('fName', 'input', function (e) { F.name = e.target.value; renderStatusOptions(); renderTable(); });
    on('fToken', 'input', function (e) { F.token = e.target.value; renderStatusOptions(); renderTable(); });
    on('fStatus', 'change', function (e) { F.status = e.target.value; renderTable(); });
    on('fTab', 'change', function (e) { F.tabTeam = e.target.value; renderStatusOptions(); renderTable(); });
    on('fCategory', 'change', function (e) { F.category = e.target.value; renderStatusOptions(); renderTable(); });
    on('fTickets', 'input', function (e) { F.tickets = e.target.value; renderStatusOptions(); renderTable(); });
    on('fExact', 'change', function (e) {
      F.exact = e.target.checked; $('fExactLabel').textContent = F.exact ? 'Exactly' : 'At most';
      renderStatusOptions(); renderTable();
    });
    on('fSort', 'change', function (e) { F.sort = e.target.value === 'asc' ? 'asc' : 'desc'; renderTable(); });
    on('fReset', 'click', function () {
      F = { name: '', token: '', status: 'all', tickets: '', exact: false, category: '', tabTeam: '', sort: 'desc' };
      $('fName').value = ''; $('fToken').value = ''; $('fTickets').value = ''; $('fExact').checked = false;
      $('fExactLabel').textContent = 'At most'; $('fSort').value = 'desc';
      renderAll();
    });
    on('selAll', 'change', function (e) {
      selected = {};
      if (e.target.checked) shown.forEach(function (r) { selected[r.id] = true; });
      renderTable();
    });
    on('bulkGiven', 'click', function () { bulkStatus('Given'); });
    on('bulkPending', 'click', function () { bulkStatus('Pending'); });
    on('bulkDelete', 'click', bulkDelete);
    A.on('regs', renderAll);
    A.on('config', renderTabFilter);
  }

  A.filters = F;            // exposed for tests
  A.renderRegs = renderAll;
  bind();
})(typeof self !== 'undefined' ? self : this);
