/*
 * admin.js — admin core: sign-in, access check, live data, tabs, idle logout.
 * The other admin-*.js files plug into `LUC.A` (events: 'regs', 'config').
 */
(function (root) {
  'use strict';
  var LUC = root.LUC, L = LUC.logic, el = LUC.el, ui = LUC.ui;
  var $ = function (id) { return document.getElementById(id); };

  var A = LUC.A = {
    regs: [],               // every registration, live + recycle bin (normalised)
    config: null,           // normalised event settings
    ready: { regs: false, config: false },
    subs: { regs: [], config: [] },
    unsub: []
  };

  A.on = function (evt, fn) { A.subs[evt].push(fn); };
  A.emit = function (evt) { A.subs[evt].forEach(function (fn) { try { fn(); } catch (e) { if (root.console) root.console.error(e); } }); };
  A.$ = $;

  A.regRef = function (id) { return LUC.db.doc('registrations/' + id); };

  // run many writes in chunks (Firestore allows 500 per batch)
  A.batchRun = async function (items, fn) {
    for (var i = 0; i < items.length; i += 400) {
      var b = LUC.db.batch();
      items.slice(i, i + 400).forEach(function (x) { fn(b, x); });
      await b.commit();
    }
  };

  // Yes/No popup, then the security PIN. Resolves true only if both pass.
  A.guard = async function (message, pinReason) {
    var yes = await ui.confirm(message, { danger: true, yes: 'Yes, continue', no: 'No', title: 'Are you sure?' });
    if (!yes) return false;
    return LUC.pin.require(pinReason || 'Enter your security PIN to continue.');
  };

  A.safeWrite = async function (fn, okMsg) {
    try { await fn(); if (okMsg) ui.toast(okMsg, 'success'); return true; }
    catch (e) { if (root.console) root.console.error(e); ui.toast(LUC.friendlyError(e), 'error'); return false; }
  };

  // ------------------------------------------------------------------ screens
  var loginNotice = '';      // survives the sign-out event that follows a rejected login
  function showLogin(msg) {
    teardown();
    if (msg) loginNotice = msg;
    $('appView').hidden = true; $('loginView').hidden = false;
    $('loginError').textContent = loginNotice;
    $('loginBtn').disabled = false; $('loginBtn').textContent = 'Sign in';
    LUC.applyEventName('Admin', 'Admin');
  }
  function showApp() { $('loginView').hidden = true; $('appView').hidden = false; }

  function teardown() {
    A.unsub.forEach(function (u) { try { u(); } catch (e) { /* ignore */ } });
    A.unsub = []; A.regs = []; A.config = null; A.ready = { regs: false, config: false };
    stopIdle();
  }

  // ------------------------------------------------------------------ auth
  // "Forgot password?": Firebase emails a reset link. The answer is always the same message,
  // so this screen can never be used to find out which emails are admins.
  var resetBusy = false;
  async function forgotPassword() {
    if (resetBusy) return;
    var email = String($('loginEmail').value || '').trim();
    $('loginError').textContent = ''; $('loginInfo').hidden = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $('loginError').textContent = 'Type your email in the Email box above first, then tap "Forgot password?" again.';
      $('loginEmail').focus(); return;
    }
    resetBusy = true; var btn = $('forgotBtn'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await LUC.auth.sendPasswordResetEmail(email);
      $('loginInfo').textContent = 'If this email has an admin account, a password reset link has been sent to it. Check your inbox (and the Spam folder), open the link, choose a new password, then sign in here.';
      $('loginInfo').hidden = false;
    } catch (err) {
      var c = err && err.code ? String(err.code) : '';
      if (c === 'auth/user-not-found' || c === 'auth/invalid-email') {       // same answer on purpose
        $('loginInfo').textContent = 'If this email has an admin account, a password reset link has been sent to it. Check your inbox (and the Spam folder), open the link, choose a new password, then sign in here.';
        $('loginInfo').hidden = false;
      } else {
        if (root.console) root.console.error(err);
        $('loginError').textContent = LUC.friendlyError(err);
      }
    }
    var left = 60;                                                           // 60-second wait between sends
    (function tick() {
      if (left <= 0) { resetBusy = false; btn.disabled = false; btn.textContent = 'Forgot password?'; return; }
      btn.textContent = 'Send again in ' + left + 's'; left--; setTimeout(tick, 1000);
    })();
  }

  function bindLogin() {
    $('loginForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      var email = String($('loginEmail').value || '').trim();
      var pw = String($('loginPassword').value || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !pw) { $('loginError').textContent = 'Enter your email and password.'; return; }
      loginNotice = '';
      $('loginError').textContent = ''; $('loginInfo').hidden = true;
      $('loginBtn').disabled = true; $('loginBtn').textContent = 'Signing in…';
      try { await LUC.auth.signInWithEmailAndPassword(email, pw); }
      catch (err) {
        if (root.console) root.console.error(err);
        showLogin(LUC.friendlyError(err));
      }
    });
    $('forgotBtn').addEventListener('click', forgotPassword);
    $('pwToggle').addEventListener('click', function () {
      var pw = $('loginPassword'), show = pw.type === 'password';
      pw.type = show ? 'text' : 'password';
      this.textContent = show ? 'Hide' : 'Show';
      this.setAttribute('aria-pressed', String(show));
      this.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    $('logoutBtn').addEventListener('click', function () { LUC.auth.signOut(); });
  }

  // Only accounts listed in the Firestore rules can read admin/pin.
  async function verifyAdmin() {
    try { await LUC.db.doc('admin/pin').get(); return true; }
    catch (e) { return !(e && e.code === 'permission-denied') && 'error'; }
  }

  // First run: create default settings + token counter (the form stays CLOSED until you enable it).
  async function bootstrap() {
    var cfgRef = LUC.db.doc('public/config'), cRef = LUC.db.doc('meta/counter');
    var cfg = await cfgRef.get();
    if (!cfg.exists) {
      await cfgRef.set({
        eventName: 'Lifestyle University Coach 5.0',
        registrationOpen: false,
        tabTeamEnabled: true,
        tabTeamLabel: 'Tab Team Name',
        categories: { c_general: { name: 'General', price: 600, order: 1 } }
      });
    }
    var c = await cRef.get();
    if (!c.exists) await cRef.set({ value: 0 });
  }

  async function enter(user) {
    var v = await verifyAdmin();
    if (v === 'error') { LUC.auth.signOut(); return showLogin('Could not verify your access. Check your connection and try again.'); }
    if (v !== true) { await LUC.auth.signOut(); return showLogin('This account is not an admin of this app.'); }
    try { await bootstrap(); }
    catch (e) { if (root.console) root.console.error(e); LUC.auth.signOut(); return showLogin(LUC.friendlyError(e)); }
    showApp();
    startIdle();

    A.unsub.push(LUC.db.doc('public/config').onSnapshot(function (snap) {
      A.config = snap.exists ? L.normalizeConfig(snap.data()) : null;
      A.ready.config = true;
      if (A.config) LUC.applyEventName(A.config.eventName, 'Admin');
      A.emit('config');
    }, function (e) { ui.toast(LUC.friendlyError(e), 'error'); }));

    A.unsub.push(LUC.db.collection('registrations').onSnapshot(function (snap) {
      A.regs = snap.docs.map(function (d) { return L.normalizeReg(d.id, d.data()); });
      var first = !A.ready.regs;
      A.ready.regs = true;
      A.emit('regs');
      if (first) autoPurge();
    }, function (e) { ui.toast(LUC.friendlyError(e), 'error'); }));
  }

  // recycle-bin items older than 15 days are removed automatically
  async function autoPurge() {
    var old = L.expiredBin(A.regs);
    if (!old.length) return;
    await A.safeWrite(function () { return A.batchRun(old, function (b, r) { b.delete(A.regRef(r.id)); }); });
  }

  // ------------------------------------------------------------------ tabs
  function bindTabs() {
    var tabs = document.querySelectorAll('.tab');
    Array.prototype.forEach.call(tabs, function (t) {
      t.addEventListener('click', function () {
        Array.prototype.forEach.call(tabs, function (x) {
          var on = x === t;
          x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on));
          $('tab-' + x.dataset.tab).hidden = !on;
        });
      });
    });
  }

  // ------------------------------------------------------------------ idle logout (shared counter laptops)
  var idleTimer = null, IDLE_MS = 30 * 60 * 1000;
  function bump() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { if (LUC.auth.currentUser) { LUC.auth.signOut(); } }, IDLE_MS);
  }
  var idleEvents = ['click', 'keydown', 'touchstart', 'mousemove'];
  function startIdle() { bump(); idleEvents.forEach(function (e) { document.addEventListener(e, bump, { passive: true }); }); }
  function stopIdle() {
    if (idleTimer) clearTimeout(idleTimer); idleTimer = null;
    idleEvents.forEach(function (e) { document.removeEventListener(e, bump); });
  }

  // ------------------------------------------------------------------ start
  A.start = function () {
    bindLogin(); bindTabs();
    try { LUC.initFirebase(true); }
    catch (err) {
      $('loginView').hidden = false;
      $('loginForm').hidden = true;
      $('loginView').appendChild(el('div', { class: 'login-card' },
        el('h1', { text: 'Setup needed' }),
        el('p', { text: err.code === 'config-missing'
          ? 'Paste your Firebase config into js/firebase-config.js, then reload this page.'
          : 'The page could not start. Please reload.' })));
      return;
    }
    LUC.auth.onAuthStateChanged(function (user) { if (user) enter(user); else showLogin(); });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', A.start);
  else A.start();
})(typeof self !== 'undefined' ? self : this);
