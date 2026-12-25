/*
 * csv.js — full-backup CSV export + safe import.
 *
 * Export has ONE file with every live registration AND everything in the
 * recycle bin ("Deleted" = Yes/No, "Deleted At"). Categories are dynamic, so
 * each category found in the data gets its own "<name> Tickets" / "<name> Amount"
 * columns. Text cells are protected against spreadsheet-formula injection.
 */
(function (root, factory) {
  var isNode = (typeof require === 'function' && typeof module === 'object');
  var S = isNode ? require('./sanitize.js') : root.LUC.S;
  var L = isNode ? require('./logic.js') : root.LUC.logic;
  var api = factory(S, L);
  if (isNode) module.exports = api;
  else { root.LUC = root.LUC || {}; root.LUC.csv = api; }
})(typeof self !== 'undefined' ? self : this, function (S, L) {
  'use strict';

  var MAX_ROWS = 5000;
  var MAX_ITEMS_PER_ROW = 20;
  var TICKETS_SUFFIX = ' Tickets';
  var AMOUNT_SUFFIX = ' Amount';

  // ---- low level CSV ---------------------------------------------------
  function quote(cell) {
    var s = String(cell === null || cell === undefined ? '' : cell);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) {
    return rows.map(function (r) { return r.map(quote).join(','); }).join('\r\n') + '\r\n';
  }

  function parseCSV(text) {
    text = String(text || '');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var rows = [], row = [], cell = '', inQ = false, i = 0, n = text.length;
    while (i < n) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
          inQ = false; i++; continue;
        }
        cell += ch; i++; continue;
      }
      if (ch === '"' && cell === '') { inQ = true; i++; continue; }
      if (ch === ',') { row.push(cell); cell = ''; i++; continue; }
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; i++;
        if (!(row.length === 1 && row[0] === '')) rows.push(row);
        row = []; continue;
      }
      cell += ch; i++;
    }
    if (inQ) throw new Error('The file has an unclosed quote ("). It may be damaged.');
    if (cell !== '' || row.length) { row.push(cell); if (!(row.length === 1 && row[0] === '')) rows.push(row); }
    return rows;
  }

  // ---- dates (shown in India time so the CSV matches what staff see) ----
  var IST_OFFSET = '+05:30';
  function fmtStamp(date) {
    if (!date) return '';
    var p = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(date).reduce(function (a, x) { a[x.type] = x.value; return a; }, {});
    return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ':' + p.second;
  }
  function parseStamp(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m) return null;
    var d = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + IST_OFFSET);
    return isNaN(d.getTime()) ? null : d;
  }

  // ---- export ------------------------------------------------------------
  function buildBackup(regs, eventName) {
    var sorted = regs.slice().sort(function (a, b) { return a.tokenNum - b.tokenNum; });
    var catNames = [];
    sorted.forEach(function (r) {
      r.items.forEach(function (i) { if (catNames.indexOf(i.name) === -1) catNames.push(i.name); });
    });
    var head = ['Event', 'Token', 'Name', 'Tab Team', 'Categories', 'Ticket Count', 'Amount', 'Status', 'Registered At', 'Deleted', 'Deleted At'];
    catNames.forEach(function (c) { head.push(c + TICKETS_SUFFIX, c + AMOUNT_SUFFIX); });
    var out = [head.map(S.csvSafe)];
    sorted.forEach(function (r) {
      var row = [
        S.csvSafe(eventName), L.tokenLabel(r.tokenNum), S.csvSafe(r.name), S.csvSafe(r.tabTeam),
        S.csvSafe(r.items.map(function (i) { return i.name; }).join(', ')),
        r.ticketCount, r.amount, r.status, fmtStamp(r.createdAt),
        r.deleted ? 'Yes' : 'No', r.deleted ? fmtStamp(r.deletedAt) : ''
      ];
      catNames.forEach(function (c) {
        var q = 0, a = 0, hit = false;
        r.items.forEach(function (i) { if (i.name === c) { hit = true; q += i.qty; a += i.qty * i.price; } });
        row.push(hit ? q : '', hit ? a : '');
      });
      out.push(row);
    });
    return toCSV(out);
  }

  // ---- import ------------------------------------------------------------
  function slug(name) { return (String(name).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20)) || 'cat'; }

  /**
   * Returns { rows:[...valid rows], errors:[strings], maxToken, total }.
   * Nothing is trusted: every field is cleaned & range-checked, bad rows are
   * skipped and reported, never silently half-imported.
   */
  function parseBackup(text, config) {
    var res = { rows: [], errors: [], maxToken: 0, total: 0 };
    var table = parseCSV(text);
    if (table.length < 2) { res.errors.push('The file has no data rows.'); return res; }
    if (table.length - 1 > MAX_ROWS) { res.errors.push('Too many rows (limit ' + MAX_ROWS + ').'); return res; }

    var headers = table[0].map(function (h) { return S.csvUnsafe(String(h)).trim(); });
    var idx = {};
    headers.forEach(function (h, i) { var k = h.toLowerCase(); if (!(k in idx)) idx[k] = i; });
    if (!('token' in idx) || !('name' in idx)) {
      res.errors.push('This does not look like a backup from this app (needs "Token" and "Name" columns).');
      return res;
    }
    // category columns
    var cats = [];
    headers.forEach(function (h, i) {
      if (h.length > TICKETS_SUFFIX.length && h.slice(-TICKETS_SUFFIX.length) === TICKETS_SUFFIX) {
        var name = S.cleanCategoryName(h.slice(0, -TICKETS_SUFFIX.length));
        var ai = headers.indexOf(h.slice(0, -TICKETS_SUFFIX.length) + AMOUNT_SUFFIX);
        if (name && ai !== -1) cats.push({ name: name, ti: i, ai: ai });
      }
    });
    var byName = {};
    ((config && config.categories) || []).forEach(function (c) { byName[c.name.toLowerCase()] = c.id; });

    function get(row, key) { return key in idx && idx[key] < row.length ? row[idx[key]] : ''; }
    var seen = {};

    for (var r = 1; r < table.length; r++) {
      var row = table[r], line = r + 1;
      res.total++;
      var token = S.toInt(String(get(row, 'token')).trim(), 1, 999999);
      if (token === null) { res.errors.push('Row ' + line + ': invalid token.'); continue; }
      if (seen[token]) { res.errors.push('Row ' + line + ': token ' + L.tokenLabel(token) + ' appears twice in the file (skipped).'); continue; }
      var name = S.cleanName(S.csvUnsafe(get(row, 'name')));
      if (!name) { res.errors.push('Row ' + line + ': name is empty.'); continue; }

      var items = [], bad = false;
      if (cats.length) {
        cats.forEach(function (c) {
          var qs = String(row[c.ti] === undefined ? '' : row[c.ti]).trim();
          if (qs === '') return;
          var qty = S.toInt(qs, 1, 100000);
          var amt = S.toInt(String(row[c.ai] === undefined ? '' : row[c.ai]).trim(), 0, 1000000000);
          if (qty === null || amt === null || amt % qty !== 0) { bad = true; return; }
          items.push({ id: byName[c.name.toLowerCase()] || ('imp_' + slug(c.name)), name: c.name, price: amt / qty, qty: qty });
        });
      } else {
        var qty2 = S.toInt(String(get(row, 'ticket count')).trim(), 1, 100000);
        var amt2 = S.toInt(String(get(row, 'amount')).trim(), 0, 1000000000);
        var nm = S.cleanCategoryName(S.csvUnsafe(get(row, 'categories')).split(',')[0]) || 'Imported';
        if (qty2 === null || amt2 === null || amt2 % qty2 !== 0) bad = true;
        else items.push({ id: byName[nm.toLowerCase()] || ('imp_' + slug(nm)), name: nm, price: amt2 / qty2, qty: qty2 });
      }
      if (bad || !items.length || items.length > MAX_ITEMS_PER_ROW) {
        res.errors.push('Row ' + line + ': ticket/amount columns are missing or inconsistent.'); continue;
      }

      var st = String(get(row, 'status')).trim().toLowerCase();
      var status = st === 'given' ? 'Given' : (st === 'pending' || st === '') ? 'Pending' : null;
      if (status === null) { res.errors.push('Row ' + line + ': status must be Given or Pending.'); continue; }

      var del = String(get(row, 'deleted')).trim().toLowerCase();
      if (del !== '' && del !== 'yes' && del !== 'no') { res.errors.push('Row ' + line + ': "Deleted" must be Yes or No.'); continue; }
      var deleted = del === 'yes';

      var created = parseStamp(get(row, 'registered at')) || new Date();
      var deletedAt = deleted ? (parseStamp(get(row, 'deleted at')) || new Date()) : null;

      seen[token] = true;
      if (token > res.maxToken) res.maxToken = token;
      res.rows.push({ tokenNum: token, name: name, tabTeam: S.cleanName(S.csvUnsafe(get(row, 'tab team'))), items: items, status: status, createdAt: created, deleted: deleted, deletedAt: deletedAt });
    }
    return res;
  }

  return { toCSV: toCSV, parseCSV: parseCSV, buildBackup: buildBackup, parseBackup: parseBackup, fmtStamp: fmtStamp, parseStamp: parseStamp };
});
