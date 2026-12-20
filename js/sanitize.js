/*
 * sanitize.js — every piece of text that enters or leaves the app goes through here.
 *
 * Rules of the app:
 *  1. User/admin text is cleaned here BEFORE it is saved or exported.
 *  2. User text is only ever put on the page with textContent (never innerHTML),
 *     so even if something slipped through it could not run as HTML/JS.
 *  3. CSV cells that could be read as spreadsheet formulas are neutralised.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.LUC = root.LUC || {}; root.LUC.S = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // control chars, zero-width chars, bidi-override chars, BOM, soft hyphen
  var INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\uFFF9-\uFFFB]/g;

  function cleanText(value, max) {
    if (value === null || value === undefined) return '';
    var s = String(value);
    try { s = s.normalize('NFC'); } catch (e) { /* ignore */ }
    s = s.replace(INVISIBLE, '')
         .replace(/[<>]/g, '')          // no tag characters at all
         .replace(/\s+/g, ' ')
         .trim();
    if (max && s.length > max) s = Array.from(s).slice(0, max).join('').trim();
    return s;
  }

  var cleanName = function (v) { return cleanText(v, 80); };
  var cleanCategoryName = function (v) { return cleanText(v, 40); };
  var cleanEventName = function (v) { return cleanText(v, 80); };

  // Strict whole-number parser: "12" ok, "1e3" / "1.5" / "-3" / "" / " 7x" rejected.
  function toInt(value, min, max) {
    var n;
    if (typeof value === 'number') {
      if (!Number.isInteger(value)) return null;
      n = value;
    } else {
      var s = String(value === null || value === undefined ? '' : value).trim();
      if (!/^\d{1,9}$/.test(s)) return null;
      n = parseInt(s, 10);
    }
    if (n < min || n > max) return null;
    return n;
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
  }

  // ids we generate ourselves: letters, digits, _ and - only
  function isSafeId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id); }

  // --- CSV formula-injection guard -------------------------------------
  // A cell starting with = + - @ (or tab/CR) can run as a formula in Excel/Sheets.
  // We prefix a single quote on export and remove exactly one on import.
  function csvSafe(value) {
    var t = String(value === null || value === undefined ? '' : value);
    return /^'*[=+\-@\t\r]/.test(t) ? "'" + t : t;
  }
  function csvUnsafe(value) {
    var t = String(value === null || value === undefined ? '' : value);
    return /^'+[=+\-@\t\r]/.test(t) ? t.slice(1) : t;
  }

  return {
    cleanText: cleanText, cleanName: cleanName, cleanCategoryName: cleanCategoryName,
    cleanEventName: cleanEventName, toInt: toInt, escapeHtml: escapeHtml,
    isSafeId: isSafeId, csvSafe: csvSafe, csvUnsafe: csvUnsafe
  };
});
