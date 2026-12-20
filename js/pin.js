/*
 * pin.js — the security PIN for permanent deletes and "Clean All Data".
 *
 * The PIN is never stored or compared in plain text: only a salted
 * PBKDF2-SHA256 hash is saved in Firestore (admin/pin, readable by admins only).
 * 5 wrong tries lock the prompt for 60 seconds.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC = root.LUC || {};
  var ITER = 150000;
  var fails = 0, lockedUntil = 0;

  function b64(buf) { var s = ''; new Uint8Array(buf).forEach(function (b) { s += String.fromCharCode(b); }); return btoa(s); }
  function unb64(s) { var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

  async function derive(pin, saltBytes, iter) {
    var enc = new TextEncoder();
    var key = await root.crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
    var bits = await root.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, key, 256);
    return b64(bits);
  }

  function same(a, b) {            // constant-time-ish string compare
    if (a.length !== b.length) return false;
    var r = 0; for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return r === 0;
  }

  var pin = LUC.pin = {};
  pin.ref = function () { return LUC.db.doc('admin/pin'); };

  pin.exists = async function () {
    var s = await pin.ref().get();
    return s.exists && !!(s.data() || {}).hash;
  };

  pin.set = async function (newPin) {
    if (!/^\d{4,12}$/.test(newPin)) throw new Error('bad pin');
    var salt = root.crypto.getRandomValues(new Uint8Array(16));
    var hash = await derive(newPin, salt, ITER);
    await pin.ref().set({ salt: b64(salt), hash: hash, iter: ITER });
  };

  pin.check = async function (candidate) {
    var s = await pin.ref().get();
    if (!s.exists) return false;
    var d = s.data() || {};
    if (!d.salt || !d.hash) return false;
    var h = await derive(candidate, unb64(d.salt), Number(d.iter) || ITER);
    return same(h, d.hash);
  };

  /**
   * Asks for the PIN (creating one the first time). Resolves true only when the
   * correct PIN was entered. Used after the Yes/No confirmation popup.
   */
  pin.require = async function (reason) {
    var ui = LUC.ui;
    var now = Date.now();
    if (now < lockedUntil) {
      ui.toast('Too many wrong PINs. Try again in ' + Math.ceil((lockedUntil - now) / 1000) + ' seconds.', 'error');
      return false;
    }
    var has;
    try { has = await pin.exists(); } catch (e) { ui.toast(LUC.friendlyError(e), 'error'); return false; }
    if (!has) {
      var np = await ui.askNewPin('No security PIN has been set yet. Create one now — it will be asked before any permanent delete or "Clean All Data".');
      if (!np) return false;
      try { await pin.set(np); } catch (e) { ui.toast(LUC.friendlyError(e), 'error'); return false; }
      ui.toast('PIN saved.', 'success');
      return true;
    }
    for (;;) {
      var entered = await ui.askPin(reason);
      if (entered === null) return false;
      var ok = false;
      try { ok = await pin.check(entered); } catch (e) { ui.toast(LUC.friendlyError(e), 'error'); return false; }
      if (ok) { fails = 0; return true; }
      fails++;
      if (fails >= 5) { lockedUntil = Date.now() + 60000; fails = 0; ui.toast('Too many wrong PINs. Locked for 60 seconds.', 'error'); return false; }
      ui.toast('Wrong PIN (' + (5 - fails) + ' tries left).', 'error');
    }
  };

  pin.change = async function () {
    var ui = LUC.ui;
    if (await pin.exists()) {
      var ok = await pin.require('Enter your CURRENT PIN to change it.');
      if (!ok) return false;
    }
    var np = await ui.askNewPin('Choose the new PIN.');
    if (!np) return false;
    await pin.set(np);
    ui.toast('PIN changed.', 'success');
    return true;
  };
})(typeof self !== 'undefined' ? self : this);
