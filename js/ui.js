/*
 * ui.js — toasts and modal dialogs (confirm, PIN prompt, PIN setup).
 * All text is placed with textContent.
 */
(function (root) {
  'use strict';
  var LUC = root.LUC = root.LUC || {};
  var el = LUC.el;
  var ui = LUC.ui = {};

  function root_(id) { return document.getElementById(id); }

  ui.toast = function (msg, kind) {
    var host = root_('toasts');
    if (!host) return;
    var t = el('div', { class: 'toast ' + (kind || 'info'), role: kind === 'error' ? 'alert' : 'status', text: msg });
    host.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, kind === 'error' ? 6500 : 3500);
  };

  /**
   * Opens a modal. `build(body, close)` fills the body.
   * actions: [{label, value, kind:'primary'|'danger'|'ghost', validate?:fn→bool}]
   * Resolves with the clicked action's value (or null on Esc / backdrop).
   */
  ui.modal = function (opts) {
    return new Promise(function (resolve) {
      var host = root_('modalRoot') || document.body;
      var previouslyFocused = document.activeElement;
      var body = el('div', { class: 'modal-body' });
      var done = false;
      function close(val) {
        if (done) return; done = true;
        document.removeEventListener('keydown', onKey, true);
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (previouslyFocused && previouslyFocused.focus) { try { previouslyFocused.focus(); } catch (e) { /* ignore */ } }
        resolve(val);
      }
      var buttons = (opts.actions || []).map(function (a) {
        return el('button', {
          type: 'button', class: 'btn ' + (a.kind || 'ghost'), text: a.label, dataset: { value: String(a.value) },
          on: { click: function () { if (a.validate && !a.validate()) return; close(a.value); } }
        });
      });
      var dialog = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || 'Dialog' },
        opts.title ? el('h2', { text: opts.title }) : null, body, el('div', { class: 'modal-actions' }, buttons));
      var backdrop = el('div', { class: 'backdrop', on: { mousedown: function (e) { if (e.target === backdrop) close(null); } } }, dialog);
      function onKey(e) {
        if (e.key === 'Escape') { e.stopPropagation(); close(null); }
        else if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
          var primary = buttons.filter(function (b) { return /primary|danger/.test(b.className); })[0];
          if (primary) { e.preventDefault(); primary.click(); }
        }
      }
      document.addEventListener('keydown', onKey, true);
      if (opts.build) opts.build(body, close);
      host.appendChild(backdrop);
      var focusTarget = dialog.querySelector('input') || buttons[buttons.length - 1];
      if (focusTarget && focusTarget.focus) focusTarget.focus();
    });
  };

  ui.confirm = function (message, o) {
    o = o || {};
    return ui.modal({
      title: o.title || 'Please confirm',
      build: function (body) { body.appendChild(el('p', { class: 'pre', text: message })); },
      actions: [
        { label: o.no || 'No', value: false, kind: 'ghost' },
        { label: o.yes || 'Yes', value: true, kind: o.danger ? 'danger' : 'primary' }
      ]
    }).then(function (v) { return v === true; });
  };

  ui.alert = function (title, lines) {
    return ui.modal({
      title: title,
      build: function (body) {
        (Array.isArray(lines) ? lines : [lines]).forEach(function (l) { body.appendChild(el('p', { class: 'pre', text: l })); });
      },
      actions: [{ label: 'OK', value: true, kind: 'primary' }]
    });
  };

  function pinField(label, id) {
    var input = el('input', { type: 'password', id: id, inputmode: 'numeric', autocomplete: 'off', maxlength: '12', 'aria-label': label, class: 'pin-input' });
    return { input: input, row: el('label', { class: 'field', for: id }, el('span', { text: label }), input) };
  }

  // Resolves with the typed PIN string, or null if cancelled.
  ui.askPin = function (message, title) {
    var f = pinField('Security PIN', 'pinEntry');
    var err = el('p', { class: 'form-error', role: 'alert' });
    return ui.modal({
      title: title || 'Security PIN required',
      build: function (body) { body.appendChild(el('p', { class: 'pre', text: message || '' })); body.appendChild(f.row); body.appendChild(err); },
      actions: [
        { label: 'Cancel', value: null, kind: 'ghost' },
        { label: 'Confirm', value: 'ok', kind: 'primary', validate: function () {
            if (!/^\d{4,12}$/.test(f.input.value)) { err.textContent = 'Enter your PIN (4–12 digits).'; return false; }
            return true;
        } }
      ]
    }).then(function (v) { return v === 'ok' ? f.input.value : null; });
  };

  // Resolves with the new PIN, or null.
  ui.askNewPin = function (message) {
    var a = pinField('New PIN (4–12 digits)', 'pinNew1'), b = pinField('Repeat new PIN', 'pinNew2');
    var err = el('p', { class: 'form-error', role: 'alert' });
    return ui.modal({
      title: 'Set security PIN',
      build: function (body) { body.appendChild(el('p', { class: 'pre', text: message || '' })); body.appendChild(a.row); body.appendChild(b.row); body.appendChild(err); },
      actions: [
        { label: 'Cancel', value: null, kind: 'ghost' },
        { label: 'Save PIN', value: 'ok', kind: 'primary', validate: function () {
            if (!/^\d{4,12}$/.test(a.input.value)) { err.textContent = 'PIN must be 4 to 12 digits.'; return false; }
            if (a.input.value !== b.input.value) { err.textContent = 'The two PINs do not match.'; return false; }
            return true;
        } }
      ]
    }).then(function (v) { return v === 'ok' ? a.input.value : null; });
  };
})(typeof self !== 'undefined' ? self : this);
