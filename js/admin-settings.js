/*
 * admin-settings.js — Settings tab:
 *   • event name (shows everywhere: user page, confirmation, browser tab, CSV)
 *   • registration link Enable / Disable
 *   • categories: rename, re-price, add (＋) and delete
 *   • security PIN
 * Past registrations keep the category name & price they were bought at,
 * so editing or deleting a category never changes old records.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC, A = LUC.A, L = LUC.logic, S = LUC.S, el = LUC.el, ui = LUC.ui, $ = A.$;

  var draft = [];            // [{id, name, price(string)}]
  var dirty = false;

  function newId() {
    var rnd = '';
    var bytes = root.crypto.getRandomValues(new Uint8Array(5));
    bytes.forEach(function (b) { rnd += (b % 36).toString(36); });
    return 'c' + Date.now().toString(36) + rnd;
  }

  function loadDraft() {
    draft = (A.config ? A.config.categories : []).map(function (c) { return { id: c.id, name: c.name, price: String(c.price) }; });
    dirty = false;
  }

  function usage(catId) {
    var live = 0, bin = 0;
    A.regs.forEach(function (r) {
      if (r.items.some(function (i) { return i.id === catId; })) { if (r.deleted) bin++; else live++; }
    });
    return { live: live, bin: bin };
  }

  // ---------------------------------------------------------------- categories
  function renderCats() {
    var host = $('catList'); LUC.clear(host);
    draft.forEach(function (c, idx) {
      var name = el('input', { type: 'text', maxlength: '40', value: c.name, placeholder: 'Category name', 'aria-label': 'Category name ' + (idx + 1),
        on: { input: function (e) { c.name = e.target.value; dirty = true; $('catError').textContent = ''; } } });
      var price = el('input', { type: 'number', min: '0', max: '100000', step: '1', inputmode: 'numeric', value: c.price, placeholder: 'Price', 'aria-label': 'Price for category ' + (idx + 1),
        on: { input: function (e) { c.price = e.target.value; dirty = true; $('catError').textContent = ''; } } });
      host.appendChild(el('div', { class: 'cat-row' },
        el('label', { class: 'grow' }, el('span', { class: 'sr', text: 'Name' }), name),
        el('label', { class: 'price' }, el('span', { class: 'cur', 'aria-hidden': 'true', text: '₹' }), price),
        el('button', { type: 'button', class: 'btn ghost small', text: 'Delete', 'aria-label': 'Delete category ' + (idx + 1), on: { click: function () { removeCat(idx); } } })));
    });
    if (!draft.length) host.appendChild(el('p', { class: 'muted', text: 'No categories. Add at least one.' }));
  }

  async function removeCat(idx) {
    var c = draft[idx];
    if (draft.length <= 1) { $('catError').textContent = 'You need at least one category on the form.'; return; }
    var u = usage(c.id), label = S.cleanCategoryName(c.name) || 'this category';
    var msg = 'Remove "' + label + '" from the registration form?';
    if (u.live || u.bin) {
      msg += '\n\n' + u.live + ' registration' + (u.live === 1 ? '' : 's') + (u.bin ? ' (plus ' + u.bin + ' in the recycle bin)' : '') +
        ' already use it. They will keep showing "' + label + '" with the price they were bought at.';
    }
    msg += '\n\nThe change is applied when you press "Save categories".';
    if (!(await ui.confirm(msg, { yes: 'Yes, remove', no: 'No', danger: true }))) return;
    draft.splice(idx, 1); dirty = true; renderCats();
  }

  async function saveCats() {
    var err = $('catError'); err.textContent = '';
    if (!draft.length) { err.textContent = 'Add at least one category.'; return; }
    var map = {}, seen = {};
    for (var i = 0; i < draft.length; i++) {
      var name = S.cleanCategoryName(draft[i].name);
      var price = S.toInt(draft[i].price, 0, 100000);
      if (!name) { err.textContent = 'Row ' + (i + 1) + ': enter a category name.'; return; }
      if (price === null) { err.textContent = 'Row ' + (i + 1) + ': price must be a whole number from 0 to 100000.'; return; }
      if (seen[name.toLowerCase()]) { err.textContent = 'Two categories are named "' + name + '". Names must be different.'; return; }
      seen[name.toLowerCase()] = true;
      if (!S.isSafeId(draft[i].id)) draft[i].id = newId();
      map[draft[i].id] = { name: name, price: price, order: i + 1 };
    }
    var ok = await A.safeWrite(function () { return LUC.db.doc('public/config').update({ categories: map }); }, 'Categories saved. The registration page is updated.');
    if (ok) { dirty = false; }
  }

  // ---------------------------------------------------------------- event name / link
  function renderMeta() {
    var cfg = A.config;
    if (!cfg) return;
    var nameInput = $('setEventName');
    if (document.activeElement !== nameInput) nameInput.value = cfg.eventName;
    if (document.activeElement !== $('setEventDate')) $('setEventDate').value = cfg.eventDate;
    $('tabEnabled').checked = cfg.tabTeamEnabled;
    $('tabEnabledLabel').textContent = cfg.tabTeamEnabled ? 'On — shown on the registration page' : 'Off — hidden';
    if (document.activeElement !== $('setTabLabel')) $('setTabLabel').value = cfg.tabTeamLabel;
    var open = cfg.registrationOpen;
    var st = $('linkState');
    st.textContent = open ? '● Registration is OPEN — people can register.' : '● Registration is CLOSED — people see the “closed” message.';
    st.className = 'state-line ' + (open ? 'on' : 'off');
    var btn = $('toggleLink');
    btn.textContent = open ? 'Disable registration link' : 'Enable registration link';
    btn.className = 'btn ' + (open ? 'danger' : 'primary');
    $('linkUrl').value = new URL('index.html', root.location.href).href.split('#')[0].split('?')[0];
  }

  async function saveName() {
    var v = S.cleanEventName($('setEventName').value);
    if (!v) return ui.toast('Enter an event name.', 'error');
    await A.safeWrite(function () { return LUC.db.doc('public/config').update({ eventName: v }); }, 'Event name updated everywhere.');
  }

  async function saveDate() {
    var v = S.cleanText($('setEventDate').value, 60);            // empty is allowed = hide the line
    await A.safeWrite(function () { return LUC.db.doc('public/config').update({ eventDate: v }); },
      v ? 'Date line updated.' : 'Date line removed.');
  }

  async function saveTabLabel() {
    var v = S.cleanCategoryName($('setTabLabel').value);
    if (!v) return ui.toast('Enter a label for the field.', 'error');
    await A.safeWrite(function () { return LUC.db.doc('public/config').update({ tabTeamLabel: v }); }, 'Field label updated.');
  }
  async function toggleTab(e) {
    var on = e.target.checked;
    var ok = await A.safeWrite(function () { return LUC.db.doc('public/config').update({ tabTeamEnabled: on }); },
      on ? 'Field is now shown on the registration page.' : 'Field is now hidden.');
    if (!ok) renderMeta();
  }

  async function toggleLink() {
    if (!A.config) return;
    var next = !A.config.registrationOpen;
    var yes = await ui.confirm(next ? 'Enable the registration link? People will be able to register.' : 'Disable the registration link? People will see that registration is closed.',
      { yes: next ? 'Enable' : 'Disable', no: 'Cancel', danger: !next });
    if (!yes) return;
    await A.safeWrite(function () { return LUC.db.doc('public/config').update({ registrationOpen: next }); },
      next ? 'Registration is now open.' : 'Registration is now closed.');
  }

  async function copyLink() {
    var url = $('linkUrl').value;
    try { await root.navigator.clipboard.writeText(url); ui.toast('Link copied.', 'success'); }
    catch (e) { $('linkUrl').select(); ui.toast('Press Ctrl+C to copy the selected link.', 'info'); }
  }

  function bind() {
    $('saveEventName').addEventListener('click', saveName);
    $('saveEventDate').addEventListener('click', saveDate);
    $('saveTabLabel').addEventListener('click', saveTabLabel);
    $('tabEnabled').addEventListener('change', toggleTab);
    $('toggleLink').addEventListener('click', toggleLink);
    $('copyLink').addEventListener('click', copyLink);
    $('addCat').addEventListener('click', function () {
      if (draft.length >= 20) return ($('catError').textContent = 'You can have at most 20 categories.');
      draft.push({ id: newId(), name: '', price: '' }); dirty = true; renderCats();
      var inputs = $('catList').querySelectorAll('input[type=text]');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
    $('saveCats').addEventListener('click', saveCats);
    $('changePin').addEventListener('click', function () {
      LUC.pin.change().catch(function (e) { ui.toast(LUC.friendlyError(e), 'error'); });
    });
    A.on('config', function () {
      renderMeta();
      if (!dirty) { loadDraft(); renderCats(); }     // never overwrite what the admin is typing
    });
  }

  bind();
})(typeof self !== 'undefined' ? self : this);
