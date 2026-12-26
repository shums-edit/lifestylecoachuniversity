/*
 * admin-bin.js — Recycle Bin tab + "Clean All Data".
 * Anything permanent (delete forever, empty bin, clean all) = Yes/No popup, then the security PIN.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC, A = LUC.A, L = LUC.logic, el = LUC.el, ui = LUC.ui, $ = A.$;
  var selected = {};
  var shown = [];

  function binList() {
    return A.regs.filter(function (r) { return r.deleted; })
      .sort(function (a, b) { return (b.deletedAt ? b.deletedAt.getTime() : 0) - (a.deletedAt ? a.deletedAt.getTime() : 0); });
  }

  function buildRow(r) {
    var cb = el('input', { type: 'checkbox', checked: !!selected[r.id], 'aria-label': 'Select token ' + L.tokenLabel(r.tokenNum),
      on: { change: function (e) { if (e.target.checked) selected[r.id] = true; else delete selected[r.id]; sync(); } } });
    var left = L.daysLeft(r.deletedAt);
    return el('tr', {},
      el('td', { class: 'sel' }, cb),
      el('td', { class: 'tok', text: L.tokenLabel(r.tokenNum) }),
      el('td', { class: 'nm', text: r.name }),
      el('td', { class: 'nm', text: r.tabTeam }),
      el('td', {}, r.items.map(function (i) { return el('div', { class: 'cat-line', text: i.name + ' × ' + i.qty }); })),
      el('td', { class: 'num', text: String(r.ticketCount) }),
      el('td', { class: 'num', text: LUC.money(r.amount) }),
      el('td', { text: LUC.dateTime(r.deletedAt) }),
      el('td', { text: left + (left === 1 ? ' day' : ' days') }),
      el('td', { class: 'row-actions' },
        el('button', { type: 'button', class: 'btn ghost small', text: 'Restore', on: { click: function () { restore([r]); } } }),
        el('button', { type: 'button', class: 'btn danger small', text: 'Delete forever', on: { click: function () { forever([r], false); } } })));
  }

  function render() {
    shown = binList();
    var ids = {}; shown.forEach(function (r) { ids[r.id] = true; });
    Object.keys(selected).forEach(function (id) { if (!ids[id]) delete selected[id]; });
    var body = $('binBody');
    var emptyRow = shown.length ? null : el('tr', {}, el('td', { colspan: '10', class: 'empty', text: 'The recycle bin is empty.' }));
    LUC.syncRows(body, shown, function (r) { return r.id; }, function (r) {
      return JSON.stringify([r.tokenNum, r.name, r.tabTeam, r.items, r.ticketCount, r.amount, !!selected[r.id],
        r.deletedAt ? r.deletedAt.getTime() : 0, L.daysLeft(r.deletedAt)]);
    }, buildRow, emptyRow);
    sync();
  }

  function sync() {
    var n = Object.keys(selected).length;
    $('binRestore').disabled = n === 0; $('binDelete').disabled = n === 0;
    $('binEmpty').disabled = shown.length === 0;
    var all = $('binSelAll');
    all.checked = shown.length > 0 && n === shown.length;
    all.indeterminate = n > 0 && n < shown.length;
  }

  function picked() { return shown.filter(function (r) { return selected[r.id]; }); }

  async function restore(list) {
    if (!list.length) return;
    list.forEach(function (r) { delete selected[r.id]; });
    await A.safeWrite(function () { return A.batchRun(list, function (b, r) { b.update(A.regRef(r.id), { deleted: false, deletedAt: null }); }); },
      list.length + ' restored.');
  }

  async function forever(list, isAll) {
    if (!list.length) return;
    var what = isAll ? 'EVERYTHING in the recycle bin (' + list.length + ')' : list.length + ' registration' + (list.length === 1 ? '' : 's');
    var ok = await A.guard('Permanently delete ' + what + '?\nThis cannot be undone.', 'Enter the security PIN to permanently delete.');
    if (!ok) return;
    list.forEach(function (r) { delete selected[r.id]; });
    await A.safeWrite(function () { return A.batchRun(list, function (b, r) { b.delete(A.regRef(r.id)); }); },
      list.length + ' permanently deleted.');
  }

  // Clean All Data: downloads a backup CSV first, deletes everything (live + bin), and
  // resets the token counter so the next event starts again from 0001.
  async function cleanAll() {
    var total = A.regs.length;
    var ok = await A.guard('Delete ALL data — every registration and everything in the recycle bin (' + total + ' in total) — and restart token numbers from 0001?\n\nA backup CSV will be downloaded first.',
      'Enter the security PIN to clean all data.');
    if (!ok) return;
    try { if (total) A.downloadBackup('before-clean'); }
    catch (e) { if (root.console) root.console.error(e); ui.toast('Could not create the backup file, so nothing was deleted.', 'error'); return; }
    selected = {};
    var done = await A.safeWrite(async function () {
      await A.batchRun(A.regs.slice(), function (b, r) { b.delete(A.regRef(r.id)); });
      await LUC.db.doc('meta/counter').set({ value: 0 });
    }, 'All data cleaned. Next token will be 0001.');
    return done;
  }

  function bind() {
    $('binSelAll').addEventListener('change', function (e) {
      selected = {}; if (e.target.checked) shown.forEach(function (r) { selected[r.id] = true; }); render();
    });
    $('binRestore').addEventListener('click', function () { restore(picked()); });
    $('binDelete').addEventListener('click', function () { forever(picked(), false); });
    $('binEmpty').addEventListener('click', function () { forever(shown.slice(), true); });
    $('btnClean').addEventListener('click', cleanAll);
    A.on('regs', render);
  }

  A.cleanAll = cleanAll;
  bind();
})(typeof self !== 'undefined' ? self : this);
