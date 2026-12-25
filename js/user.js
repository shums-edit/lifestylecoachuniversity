/*
 * user.js — the public registration page.
 * Flow: live-load settings → show form (or "closed") → submit in ONE Firestore
 * transaction that takes the next token number and saves the registration →
 * show confirmation + token + voice reminder.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC, S = LUC.S, L = LUC.logic, el = LUC.el;

  var MAX_ROWS = 5;
  var MAX_QTY = 100;
  var STORE_KEY = 'luc_last_confirmation';

  var view = document.getElementById('view');
  var config = null;            // normalised settings, or null if not loaded / not found
  var phase = 'loading';        // loading | error | unavailable | closed | form | confirm
  var submitting = false;
  var form = { name: '', tabTeam: '', rows: [{ catId: '', qty: '1' }], error: '' };
  var confirmation = null;
  var totalNode = null, errNode = null, submitBtn = null;
  var lastSig = '';

  // ---------------------------------------------------------------- helpers
  function catById(id) {
    if (!config) return null;
    for (var i = 0; i < config.categories.length; i++) if (config.categories[i].id === id) return config.categories[i];
    return null;
  }

  function fixRows() {
    // keep the form valid when categories change live
    if (!config) return;
    var cats = config.categories;
    var used = {};
    form.rows.forEach(function (r) {
      if (!catById(r.catId) || used[r.catId]) r.catId = '';
      if (r.catId) used[r.catId] = true;
    });
    if (cats.length === 1) form.rows = [{ catId: cats[0].id, qty: form.rows[0] ? form.rows[0].qty : '1' }];
    form.rows = form.rows.slice(0, Math.min(MAX_ROWS, Math.max(1, cats.length)));
  }

  function computeTotals() {
    var tickets = 0, amount = 0, ok = true;
    form.rows.forEach(function (r) {
      var c = catById(r.catId), q = S.toInt(r.qty, 1, MAX_QTY);
      if (!c || q === null) { ok = false; return; }
      tickets += q; amount += q * c.price;
    });
    return { tickets: tickets, amount: amount, ok: ok };
  }

  function updateTotal() {
    if (!totalNode) return;
    var t = computeTotals();
    totalNode.textContent = t.ok ? (t.tickets + (t.tickets === 1 ? ' ticket' : ' tickets') + ' · ' + LUC.money(t.amount)) : '—';
  }

  function setError(msg) { form.error = msg || ''; if (errNode) errNode.textContent = form.error; }

  // ---------------------------------------------------------------- views
  function show() {
    LUC.clear(view);
    totalNode = errNode = submitBtn = null;
    if (phase === 'loading') view.appendChild(el('p', { class: 'muted center', text: 'Loading…' }));
    else if (phase === 'error') renderMessage('Unable to load', 'We could not reach the server. Please check your internet connection and try again.', true);
    else if (phase === 'unavailable') renderMessage('Not available', 'Registration is not available right now. Please contact the admin.');
    else if (phase === 'closed') renderMessage('Registration closed', 'Registration has been closed. Please contact the admin.');
    else if (phase === 'confirm') renderConfirmation();
    else renderForm();
  }

  function renderMessage(title, text, retry) {
    view.appendChild(el('div', { class: 'notice' },
      el('h2', { text: title }), el('p', { text: text }),
      retry ? el('button', { type: 'button', class: 'btn primary', text: 'Try again', on: { click: function () { root.location.reload(); } } }) : null));
  }

  function renderForm() {
    fixRows();
    var cats = config.categories;
    var nameInput = el('input', {
      type: 'text', id: 'fName', name: 'name', maxlength: '80', autocomplete: 'name', required: true,
      placeholder: 'Your full name', value: form.name,
      on: { input: function (e) { form.name = e.target.value; setError(''); } }
    });

    var tabField = !config.tabTeamEnabled ? null : el('label', { class: 'field', for: 'fTab' },
      el('span', { text: config.tabTeamLabel }),
      el('input', { type: 'text', id: 'fTab', name: 'tabTeam', maxlength: '80', autocomplete: 'off', required: true,
        placeholder: 'Type the name', value: form.tabTeam,
        on: { input: function (e) { form.tabTeam = e.target.value; setError(''); } } }));

    var rowsHost = el('div', { class: 'rows' });
    form.rows.forEach(function (row, idx) {
      var sel = el('select', {
        id: 'fCat' + idx, 'aria-label': 'Category ' + (idx + 1),
        on: { change: function (e) { row.catId = e.target.value; setError(''); show(); } }
      });
      if (cats.length > 1) sel.appendChild(el('option', { value: '', text: 'Select category' }));
      cats.forEach(function (c) {
        var takenElsewhere = form.rows.some(function (o, j) { return j !== idx && o.catId === c.id; });
        var opt = el('option', { value: c.id, text: c.name + ' — ' + LUC.money(c.price), disabled: takenElsewhere });
        if (c.id === row.catId) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.value = row.catId;

      var qty = el('input', {
        type: 'number', id: 'fQty' + idx, min: '1', max: String(MAX_QTY), step: '1', inputmode: 'numeric',
        value: row.qty, 'aria-label': 'Number of tickets',
        on: { input: function (e) { row.qty = e.target.value; setError(''); updateTotal(); } }
      });

      var cat = catById(row.catId);
      rowsHost.appendChild(el('div', { class: 'row-card' },
        el('div', { class: 'row-grid' },
          el('label', { class: 'field grow', for: 'fCat' + idx }, el('span', { text: 'Category' }), sel),
          el('label', { class: 'field qty', for: 'fQty' + idx }, el('span', { text: 'Tickets' }), qty)),
        el('div', { class: 'row-foot' },
          el('span', { class: 'price-hint', text: cat ? LUC.money(cat.price) + ' per ticket' : 'Select a category to see the price' }),
          form.rows.length > 1 ? el('button', { type: 'button', class: 'link-btn', text: 'Remove', on: { click: function () { form.rows.splice(idx, 1); show(); } } }) : null)));
    });

    var canAdd = form.rows.length < Math.min(MAX_ROWS, cats.length);
    totalNode = el('strong', { id: 'totalText' });
    errNode = el('p', { class: 'form-error', role: 'alert', text: form.error });
    submitBtn = el('button', { type: 'submit', class: 'btn primary block', id: 'submitBtn', text: 'Submit registration', disabled: submitting });

    var f = el('form', { novalidate: true, autocomplete: 'on', on: { submit: onSubmit } },
      el('label', { class: 'field', for: 'fName' }, el('span', { text: 'Name' }), nameInput),
      tabField,
      rowsHost,
      canAdd ? el('button', { type: 'button', class: 'btn ghost add', id: 'addRow', text: '+ Add another category', on: { click: function () { form.rows.push({ catId: '', qty: '1' }); show(); } } }) : null,
      el('div', { class: 'total-box' }, el('span', { text: 'Total' }), totalNode),
      errNode, submitBtn);
    view.appendChild(f);
    updateTotal();
  }

  function renderConfirmation() {
    var c = confirmation;
    view.appendChild(el('div', { class: 'confirm' },
      el('div', { class: 'tick', 'aria-hidden': 'true', text: '✓' }),
      el('h2', { text: 'Registration received' }),
      el('p', { class: 'muted', text: 'Your token number' }),
      el('div', { class: 'token', id: 'tokenText', text: L.tokenLabel(c.tokenNum) }),
      el('dl', { class: 'details' },
        el('dt', { text: 'Name' }), el('dd', { text: c.name }),
        c.tabTeam ? el('dt', { text: c.tabLabel || 'Tab Team' }) : null,
        c.tabTeam ? el('dd', { text: c.tabTeam }) : null,
        el('dt', { text: 'Event' }), el('dd', { 'data-event-name': true, text: config ? config.eventName : '' }),
        config && config.eventDate ? el('dt', { text: 'Date' }) : null,
        config && config.eventDate ? el('dd', { text: config.eventDate }) : null,
        el('dt', { text: 'Tickets' }),
        el('dd', {}, c.items.map(function (i) {
          return el('div', { text: i.name + ' × ' + i.qty + '  (' + LUC.money(i.price) + ' each)' });
        })),
        el('dt', { text: 'Total tickets' }), el('dd', { text: String(c.tickets) }),
        el('dt', { text: 'Total amount' }), el('dd', { class: 'amount', text: LUC.money(c.amount) })),
      el('div', { class: 'warn' },
        el('p', { text: 'Please take a screenshot of this screen and do not close it until you receive your ticket.' }),
        el('p', { lang: 'hi', text: 'कृपया इस स्क्रीन का स्क्रीनशॉट ले लें और टिकट मिलने तक इसे बंद न करें।' })),
      el('div', { id: 'audioHost' }),
      el('button', { type: 'button', class: 'btn ghost block', id: 'newReg', text: 'New registration', on: { click: newRegistration } })));
    playReminder();
  }

  // The recorded Hindi reminder (audio/reminder-hi.mp3). If the browser blocks
  // auto-play, or the file is missing, the page still works.
  function playReminder() {
    var host = document.getElementById('audioHost');
    if (!host) return;
    var audio;
    try { audio = new Audio('audio/reminder-hi.mp3'); } catch (e) { return; }
    audio.preload = 'auto';
    var btn = el('button', { type: 'button', class: 'btn ghost block', text: '🔊 Play voice reminder', hidden: true,
      on: { click: function () { audio.currentTime = 0; audio.play().catch(function () {}); } } });
    host.appendChild(btn);
    audio.addEventListener('error', function () { btn.hidden = true; });
    var p = audio.play();
    if (p && p.catch) p.catch(function () { if (!audio.error) btn.hidden = false; });
  }

  function newRegistration() {
    try { root.sessionStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
    confirmation = null;
    form = { name: '', tabTeam: '', rows: [{ catId: '', qty: '1' }], error: '' };
    phase = decidePhase();
    show();
  }

  function decidePhase() {
    if (!config) return 'unavailable';
    if (!config.registrationOpen) return 'closed';
    if (!config.categories.length) return 'unavailable';
    return 'form';
  }

  // ---------------------------------------------------------------- token + save (one transaction)
  // Many people can submit at the same second. Firestore makes the losers of a race
  // retry automatically; if the queue is long it may give up with "aborted", so we
  // wait a moment (random, so people don't collide again) and try again.
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function takeToken(p) {
    var db = LUC.db, FV = root.firebase.firestore.FieldValue, lastErr = null;
    for (var attempt = 0; attempt < 8; attempt++) {
      try {
        return await db.runTransaction(async function (tx) {
          var cRef = db.doc('meta/counter');
          var snap = await tx.get(cRef);
          if (!snap.exists) { var ne = new Error('counter missing'); ne.code = 'not-ready'; throw ne; }
          var cur = Number(snap.data().value);
          if (!Number.isInteger(cur) || cur < 0) { var ne2 = new Error('bad counter'); ne2.code = 'not-ready'; throw ne2; }
          var next = cur + 1;
          tx.update(cRef, { value: next });
          tx.set(db.doc('registrations/' + next), {
            tokenNum: next, name: p.name, tabTeam: p.tabTeam, items: p.items, ticketCount: p.tickets, amount: p.amount,
            status: 'Pending', createdAt: FV.serverTimestamp(), deleted: false, deletedAt: null
          });
          return next;
        });
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'aborted' || err.code === 'failed-precondition')) {
          await sleep(120 + Math.random() * 300 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  // ---------------------------------------------------------------- submit
  async function onSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');

    var name = S.cleanName(form.name);
    if (name.length < 2) return setError('Please enter your name.');
    var tabTeam = '';
    if (config.tabTeamEnabled) {
      tabTeam = S.cleanName(form.tabTeam);
      if (tabTeam.length < 1) return setError('Please enter: ' + config.tabTeamLabel + '.');
    }
    var items = [], seen = {};
    for (var i = 0; i < form.rows.length; i++) {
      var r = form.rows[i], c = catById(r.catId);
      if (!c) return setError('Please select a category' + (form.rows.length > 1 ? ' in row ' + (i + 1) : '') + '.');
      if (seen[c.id]) return setError('Each category can be chosen only once.');
      seen[c.id] = true;
      var q = S.toInt(r.qty, 1, MAX_QTY);
      if (q === null) return setError('Number of tickets must be a whole number from 1 to ' + MAX_QTY + '.');
      items.push({ id: c.id, name: c.name, price: c.price, qty: q });
    }
    var tickets = 0, amount = 0;
    items.forEach(function (it) { tickets += it.qty; amount += it.qty * it.price; });

    submitting = true;
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Submitting…'; }
    try {
      var tokenNum = await takeToken({ name: name, tabTeam: tabTeam, items: items, tickets: tickets, amount: amount });
      confirmation = { tokenNum: tokenNum, name: name, tabTeam: tabTeam, tabLabel: config.tabTeamLabel, items: items, tickets: tickets, amount: amount };
      try { root.sessionStorage.setItem(STORE_KEY, JSON.stringify(confirmation)); } catch (err) { /* ignore */ }
      submitting = false;
      phase = 'confirm';
      show();
    } catch (err) {
      if (root.console) root.console.error(err);
      submitting = false;
      var msg = LUC.friendlyError(err);
      if (err && err.code === 'permission-denied') msg = 'Could not submit. Registration may have just closed or the prices were updated. Please check the form and try again.';
      show();
      setError(msg);
    }
  }

  // ---------------------------------------------------------------- restore after refresh
  function restoreConfirmation() {
    try {
      var raw = root.sessionStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      var tokenNum = S.toInt(d.tokenNum, 1, 999999);
      if (tokenNum === null || !Array.isArray(d.items) || !d.items.length || d.items.length > MAX_ROWS) return null;
      var items = d.items.map(function (i) {
        return { name: S.cleanCategoryName(i.name), price: S.toInt(i.price, 0, 1000000), qty: S.toInt(i.qty, 1, MAX_QTY) };
      });
      if (items.some(function (i) { return !i.name || i.price === null || i.qty === null; })) return null;
      var t = 0, a = 0; items.forEach(function (i) { t += i.qty; a += i.qty * i.price; });
      return { tokenNum: tokenNum, name: S.cleanName(d.name), tabTeam: S.cleanName(d.tabTeam), tabLabel: S.cleanCategoryName(d.tabLabel), items: items, tickets: t, amount: a };
    } catch (e) { return null; }
  }

  // ---------------------------------------------------------------- start
  function start() {
    try { LUC.initFirebase(false); }
    catch (err) {
      LUC.clear(view);
      renderMessage('Setup needed', err.code === 'config-missing'
        ? 'This page is not connected to a database yet. The admin needs to paste the Firebase config into js/firebase-config.js.'
        : 'The page could not start. Please refresh and try again.');
      return;
    }
    confirmation = restoreConfirmation();
    LUC.db.doc('public/config').onSnapshot(function (snap) {
      config = snap.exists ? L.normalizeConfig(snap.data()) : null;
      LUC.applyEventName(config ? config.eventName : 'Registration');
      LUC.applyEventDate(config ? config.eventDate : '');
      if (phase === 'confirm') return;                        // never disturb a confirmation screen
      if (confirmation && config) { phase = 'confirm'; show(); return; }
      var next = decidePhase();
      // re-render only when something the form depends on actually changed,
      // so typing is never interrupted by unrelated live updates
      var sig = config ? JSON.stringify([config.categories, config.registrationOpen, config.tabTeamEnabled, config.tabTeamLabel]) : 'none';
      if (next === phase && sig === lastSig) return;
      lastSig = sig;
      phase = next;
      if (!submitting) show();
    }, function (err) {
      if (root.console) root.console.error(err);
      phase = 'error'; show();
    });
  }

  start();
})(typeof self !== 'undefined' ? self : this);
