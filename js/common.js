/*
 * common.js — small helpers shared by the user page and the admin panel.
 * Includes the DOM builder `LUC.el` (builds elements with textContent only,
 * so page text can never be interpreted as HTML).
 */
(function (root) {
  'use strict';
  var LUC = root.LUC = root.LUC || {};
  var S = LUC.S;

  // ---- DOM builder ------------------------------------------------------
  LUC.el = function (tag, props) {
    var node = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'on') Object.keys(v).forEach(function (ev) { node.addEventListener(ev, v[ev]); });
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { node.dataset[d] = String(v[d]); });
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') node[k] = v;
      else {
        if (/^on/i.test(k)) return;               // never allow inline handlers
        node.setAttribute(k, v === true ? '' : String(v));
      }
    });
    var kids = Array.prototype.slice.call(arguments, 2);
    (function add(list) {
      list.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        if (Array.isArray(c)) return add(c);
        node.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
      });
    })(kids);
    return node;
  };

  LUC.clear = function (node) { while (node.firstChild) node.removeChild(node.firstChild); };

  // Keyed table update: rows whose signature did not change are KEPT (same DOM node), only
  // changed/new rows are built, stale rows removed, order fixed in place. Nothing is cleared,
  // so the page never jumps. If the page is scrolled down, the first visible row is pinned
  // so rows added/removed above it do not move what the person is looking at.
  LUC.syncRows = function (body, items, keyFn, sigFn, buildFn, emptyRow) {
    var old = body._rows || {}, next = {}, order = [], win = root, y = win.pageYOffset || 0;
    var anchor = null, anchorTop = 0, kids = body.children, i, k, r;
    if (y > 0) {
      for (i = 0; i < kids.length; i++) {
        r = kids[i].getBoundingClientRect();
        if (r.bottom > 0) { anchor = kids[i]; anchorTop = r.top; break; }
      }
    }
    items.forEach(function (it) {
      k = keyFn(it); var sig = sigFn(it), e = old[k], tr;
      if (e && e.sig === sig) tr = e.tr; else tr = buildFn(it);
      next[k] = { sig: sig, tr: tr }; order.push(tr);
    });
    if (!order.length && emptyRow) order.push(emptyRow);
    var keep = new Set(order);
    Array.prototype.slice.call(body.children).forEach(function (c) { if (!keep.has(c)) body.removeChild(c); });
    var cursor = body.firstChild;
    order.forEach(function (tr) {
      if (tr === cursor) cursor = cursor.nextSibling; else body.insertBefore(tr, cursor);
    });
    body._rows = next;
    if (anchor && anchor.parentNode === body && win.scrollBy) {
      var d = anchor.getBoundingClientRect().top - anchorTop;
      if (d) win.scrollBy(0, d);
    }
  };

  // ---- firebase -----------------------------------------------------------
  LUC.initFirebase = function (needAuth) {
    var cfg = root.LUC_FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || !cfg.projectId || /PASTE/i.test(cfg.apiKey + cfg.projectId)) {
      var e = new Error('Firebase is not configured yet.'); e.code = 'config-missing'; throw e;
    }
    if (!root.firebase) { var e2 = new Error('Firebase SDK did not load.'); e2.code = 'sdk-missing'; throw e2; }
    if (!root.firebase.apps.length) root.firebase.initializeApp(cfg);
    LUC.db = root.firebase.firestore();
    if (needAuth) LUC.auth = root.firebase.auth();
  };

  // ---- formatting ---------------------------------------------------------
  LUC.money = function (n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); };
  LUC.dateTime = function (d) {
    if (!d) return '—';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', hourCycle: 'h23', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(d);
  };

  LUC.applyEventName = function (name, suffix) {
    document.title = suffix ? name + ' — ' + suffix : name;
    var nodes = document.querySelectorAll('[data-event-name]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = name;
  };

  // The line under the event name (e.g. "26 & 27 June 2027"). Hidden when empty.
  LUC.applyEventDate = function (text) {
    var n = document.getElementById('eventDate');
    if (!n) return;
    n.textContent = text || '';
    n.hidden = !text;
  };

  LUC.friendlyError = function (err) {
    var c = err && err.code ? String(err.code) : '';
    if (c === 'permission-denied') return 'Not allowed. Registration may have just closed, prices may have changed, or you are not an admin.';
    if (c === 'unavailable' || c === 'deadline-exceeded' || /network/i.test(c)) return 'No internet connection. Please check your network and try again.';
    if (c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found' || c === 'auth/invalid-email') return 'Wrong email or password.';
    if (c === 'auth/too-many-requests') return 'Too many attempts. Please wait a few minutes and try again.';
    if (c === 'auth/network-request-failed') return 'No internet connection. Please try again.';
    if (c === 'config-missing') return 'The app is not set up yet (Firebase config is missing).';
    if (c === 'aborted' || c === 'failed-precondition') return 'Many people are registering right now. Please wait a few seconds and press Submit again.';
    if (c === 'not-ready') return 'The system is not ready yet. Please contact the admin.';
    return 'Something went wrong. Please try again.';
  };
})(typeof self !== 'undefined' ? self : this);
