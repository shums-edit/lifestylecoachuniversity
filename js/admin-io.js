/*
 * admin-io.js — Export CSV (full backup: live + recycle bin) and Import CSV.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC, A = LUC.A, L = LUC.logic, ui = LUC.ui, $ = A.$;
  var MAX_FILE = 2 * 1024 * 1024;

  function fileStamp() {
    return LUC.csv.fmtStamp(new Date()).replace(/[: ]/g, '-').replace(/-\d\d$/, '');   // 2026-12-19-11-24
  }
  function fileSlug(name) { return (String(name).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'registrations').slice(0, 50); }

  // Builds the CSV for EVERY registration (live and in the bin) and downloads it.
  A.downloadBackup = function (tag) {
    var eventName = A.config ? A.config.eventName : 'Registration';
    var text = '\uFEFF' + LUC.csv.buildBackup(A.regs, eventName);      // BOM so Excel reads Hindi names correctly
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = root.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = fileSlug(eventName) + '-' + (tag || 'backup') + '-' + fileStamp() + '.csv';
    a.rel = 'noopener'; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { root.URL.revokeObjectURL(url); }, 4000);
    return text;
  };

  async function doImport(file) {
    if (!file) return;
    if (file.size > MAX_FILE) return ui.toast('That file is too large (limit 2 MB).', 'error');
    if (!/\.csv$/i.test(file.name)) return ui.toast('Please choose a .csv file.', 'error');
    var text;
    try { text = await file.text(); } catch (e) { return ui.toast('Could not read that file.', 'error'); }

    var res;
    try { res = LUC.csv.parseBackup(text, A.config); }
    catch (e) { return ui.alert('Cannot import', e.message || 'The file could not be read.'); }
    if (!res.rows.length) {
      return ui.alert('Nothing to import', res.errors.length ? res.errors.slice(0, 8) : ['The file has no usable rows.']);
    }

    var existing = {}; A.regs.forEach(function (r) { existing[r.id] = true; });
    var overwrites = res.rows.filter(function (r) { return existing[String(r.tokenNum)]; }).length;
    var inBin = res.rows.filter(function (r) { return r.deleted; }).length;
    var lines = [
      res.rows.length + ' registration' + (res.rows.length === 1 ? '' : 's') + ' will be imported (' + (res.rows.length - inBin) + ' live, ' + inBin + ' into the recycle bin).',
      overwrites ? overwrites + ' already exist with the same token and will be replaced.' : 'None replace existing tokens.',
      'Token counter will move up to ' + L.tokenLabel(res.maxToken) + ' if it is lower.'
    ];
    if (res.errors.length) {
      lines.push('', res.errors.length + ' row' + (res.errors.length === 1 ? '' : 's') + ' skipped:');
      res.errors.slice(0, 6).forEach(function (m) { lines.push('• ' + m); });
      if (res.errors.length > 6) lines.push('• …and ' + (res.errors.length - 6) + ' more');
    }
    var go = await ui.confirm(lines.join('\n'), { title: 'Import CSV', yes: 'Import', no: 'Cancel' });
    if (!go) return;

    var TS = root.firebase.firestore.Timestamp;
    await A.safeWrite(async function () {
      await A.batchRun(res.rows, function (b, r) {
        var total = 0, amount = 0;
        r.items.forEach(function (i) { total += i.qty; amount += i.qty * i.price; });
        b.set(A.regRef(String(r.tokenNum)), {
          tokenNum: r.tokenNum, name: r.name, tabTeam: r.tabTeam || '', items: r.items, ticketCount: total, amount: amount, status: r.status,
          createdAt: TS.fromDate(r.createdAt), deleted: r.deleted, deletedAt: r.deletedAt ? TS.fromDate(r.deletedAt) : null
        });
      });
      // never let the counter fall behind imported tokens (prevents duplicate token numbers)
      var cRef = LUC.db.doc('meta/counter');
      var cur = await cRef.get();
      var curVal = cur.exists ? Number(cur.data().value) || 0 : 0;
      if (res.maxToken > curVal) await cRef.set({ value: res.maxToken });
    }, 'Imported ' + res.rows.length + ' registration' + (res.rows.length === 1 ? '' : 's') + '.');
  }

  function bind() {
    $('btnExport').addEventListener('click', function () {
      if (!A.regs.length) return ui.toast('There is nothing to export yet.', 'error');
      try { A.downloadBackup('backup'); ui.toast('CSV downloaded (includes the recycle bin).', 'success'); }
      catch (e) { if (root.console) root.console.error(e); ui.toast('Could not create the CSV.', 'error'); }
    });
    $('btnImport').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', async function (e) {
      var f = e.target.files && e.target.files[0];
      try { await doImport(f); } finally { e.target.value = ''; }
    });
  }

  A.doImport = doImport;
  bind();
})(typeof self !== 'undefined' ? self : this);
