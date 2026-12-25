/*
 * logic.js — pure functions (no page, no database). Easy to test.
 * Handles: normalising data read from the database, stats, filters, sorting,
 * recycle-bin timing.
 */
(function (root, factory) {
  var S = (typeof require === 'function' && typeof module === 'object') ? require('./sanitize.js') : root.LUC.S;
  var api = factory(S);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.LUC = root.LUC || {}; root.LUC.logic = api; }
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  var DAY = 24 * 60 * 60 * 1000;
  var BIN_DAYS = 15;

  function toDate(v) {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    if (typeof v.toDate === 'function') { try { return v.toDate(); } catch (e) { return null; } }
    return null;
  }

  function tokenLabel(n) {
    var s = String(n);
    while (s.length < 4) s = '0' + s;
    return s;
  }

  // ---- event settings (public/config) ---------------------------------
  function normalizeConfig(d) {
    d = d || {};
    var map = d.categories && typeof d.categories === 'object' ? d.categories : {};
    var cats = [];
    Object.keys(map).forEach(function (id) {
      var c = map[id];
      if (!c || typeof c !== 'object' || !S.isSafeId(id)) return;
      var name = S.cleanCategoryName(c.name);
      var price = c.price;
      if (!name || !Number.isInteger(price) || price < 0) return;
      cats.push({ id: id, name: name, price: price, order: Number(c.order) || 0 });
    });
    cats.sort(function (a, b) { return a.order - b.order || a.name.localeCompare(b.name); });
    return {
      eventName: S.cleanEventName(d.eventName) || 'Registration',
      eventDate: S.cleanText(d.eventDate, 60),
      tabTeamEnabled: d.tabTeamEnabled !== false,            // missing = on
      tabTeamLabel: S.cleanCategoryName(d.tabTeamLabel) || 'Tab Team Name',
      registrationOpen: d.registrationOpen === true,
      categories: cats
    };
  }

  // ---- one registration read from the database ------------------------
  function normalizeReg(id, d) {
    d = d || {};
    var items = [];
    (Array.isArray(d.items) ? d.items : []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var qty = Number(it.qty), price = Number(it.price);
      if (!Number.isInteger(qty) || qty < 1 || !Number.isInteger(price) || price < 0) return;
      items.push({ id: String(it.id || ''), name: S.cleanCategoryName(it.name) || 'Unknown', price: price, qty: qty });
    });
    var tickets = 0, amount = 0;
    items.forEach(function (it) { tickets += it.qty; amount += it.qty * it.price; });
    var tokenNum = Number(d.tokenNum);
    if (!Number.isInteger(tokenNum)) tokenNum = parseInt(id, 10) || 0;
    return {
      id: String(id),
      tokenNum: tokenNum,
      name: S.cleanName(d.name) || '(no name)',
      tabTeam: S.cleanName(d.tabTeam),
      items: items,
      ticketCount: tickets,
      amount: amount,
      status: d.status === 'Given' ? 'Given' : 'Pending',
      createdAt: toDate(d.createdAt) || new Date(),
      deleted: d.deleted === true,
      deletedAt: toDate(d.deletedAt)
    };
  }

  function summarizeItems(items) {
    return items.map(function (i) { return i.name + ' × ' + i.qty; });
  }

  // ---- stats (live registrations only) --------------------------------
  function computeStats(regs) {
    var st = { count: 0, given: 0, pending: 0, ticketsGiven: 0, ticketsAll: 0, expected: 0, collected: 0, byCategoryGiven: {} };
    regs.forEach(function (r) {
      if (r.deleted) return;
      st.count++;
      st.ticketsAll += r.ticketCount;
      st.expected += r.amount;
      if (r.status === 'Given') {
        st.given++;
        st.collected += r.amount;
        st.ticketsGiven += r.ticketCount;
        r.items.forEach(function (i) { st.byCategoryGiven[i.name] = (st.byCategoryGiven[i.name] || 0) + i.qty; });
      } else st.pending++;
    });
    return st;
  }

  // ---- filters ----------------------------------------------------------
  // f = { name, token, status:'all'|'Given'|'Pending', tickets:'' | number-string, exact:bool, category:'' , sort:'desc'|'asc' }
  function matches(r, f, skipStatus) {
    if (f.name) {
      if (r.name.toLowerCase().indexOf(S.cleanText(f.name).toLowerCase()) === -1) return false;
    }
    if (f.token) {
      var q = String(f.token).replace(/\D/g, '');
      if (q) {
        if (String(r.tokenNum).indexOf(q) === -1 && tokenLabel(r.tokenNum).indexOf(q) === -1) return false;
      }
    }
    if (!skipStatus && f.status && f.status !== 'all' && r.status !== f.status) return false;
    var t = S.toInt(f.tickets, 0, 1000000);
    if (f.tickets !== '' && f.tickets !== null && f.tickets !== undefined && t !== null) {
      if (f.exact ? r.ticketCount !== t : r.ticketCount > t) return false;
    }
    if (f.tabTeam && r.tabTeam !== f.tabTeam) return false;
    if (f.category) {
      if (!r.items.some(function (i) { return i.name === f.category; })) return false;
    }
    return true;
  }

  function sortRegs(list, dir) {
    var m = dir === 'asc' ? 1 : -1;
    return list.slice().sort(function (a, b) { return m * (a.tokenNum - b.tokenNum); });
  }

  function applyFilters(regs, f) {
    return sortRegs(regs.filter(function (r) { return !r.deleted && matches(r, f, false); }), f.sort);
  }

  function statusCounts(regs, f) {
    var c = { all: 0, Given: 0, Pending: 0 };
    regs.forEach(function (r) {
      if (r.deleted || !matches(r, f, true)) return;
      c.all++; c[r.status]++;
    });
    return c;
  }

  function tabTeamNames(regs) {
    var seen = {}, out = [];
    regs.forEach(function (r) { if (r.tabTeam && !seen[r.tabTeam]) { seen[r.tabTeam] = 1; out.push(r.tabTeam); } });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  function categoryNames(regs) {
    var seen = {}, out = [];
    regs.forEach(function (r) {
      r.items.forEach(function (i) { if (!seen[i.name]) { seen[i.name] = 1; out.push(i.name); } });
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  // ---- recycle bin ------------------------------------------------------
  function daysLeft(deletedAt, now) {
    if (!deletedAt) return BIN_DAYS;
    var used = Math.floor(((now || new Date()).getTime() - deletedAt.getTime()) / DAY);
    return Math.max(0, BIN_DAYS - Math.max(0, used));
  }
  function expiredBin(regs, now) {
    now = now || new Date();
    return regs.filter(function (r) {
      return r.deleted && r.deletedAt && (now.getTime() - r.deletedAt.getTime()) >= BIN_DAYS * DAY;
    });
  }

  return {
    BIN_DAYS: BIN_DAYS, toDate: toDate, tokenLabel: tokenLabel,
    normalizeConfig: normalizeConfig, normalizeReg: normalizeReg, summarizeItems: summarizeItems,
    computeStats: computeStats, matches: matches, applyFilters: applyFilters, statusCounts: statusCounts,
    sortRegs: sortRegs, categoryNames: categoryNames, tabTeamNames: tabTeamNames, daysLeft: daysLeft, expiredBin: expiredBin
  };
});
