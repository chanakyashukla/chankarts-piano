/* ============================================================
   ChankArts Piano — Settings panel
   Open/close, defaults reset and focus handling. Field values
   are bound generically through [data-setting] in controls.js.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const util = Piano.util;
  const bus = Piano.bus;
  const store = Piano.store;
  const $ = util.$;

  let lastFocused = null;

  function modal() {
    return $('#settingsModal');
  }

  function isOpen() {
    const el = modal();
    return !!el && !el.hidden;
  }

  function open() {
    const el = modal();
    if (!el || !el.hidden) return;
    lastFocused = document.activeElement;
    el.hidden = false;
    document.body.classList.add('has-modal');
    const first = el.querySelector('button, select, input');
    if (first) first.focus();
    bus.emit('modal', true);
  }

  function close() {
    const el = modal();
    if (!el || el.hidden) return;
    el.hidden = true;
    document.body.classList.remove('has-modal');
    bus.emit('modal', false);
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  const settings = {
    isOpen,
    init() {
      const openBtn = $('#settingsOpen');
      const closeBtn = $('#settingsClose');
      const doneBtn = $('#settingsDone');
      const resetBtn = $('#settingsReset');
      const el = modal();

      if (openBtn) openBtn.addEventListener('click', open);
      if (closeBtn) closeBtn.addEventListener('click', close);
      if (doneBtn) doneBtn.addEventListener('click', close);
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          store.reset();
          util.toast('Settings reset to defaults');
        });
      }

      if (el) {
        el.addEventListener('mousedown', (e) => {
          if (e.target === el) close();
        });
      }

      window.addEventListener('keydown', (e) => {
        if (!isOpen()) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      });

      /* keep focus inside the dialog */
      if (el) {
        el.addEventListener('keydown', (e) => {
          if (e.key !== 'Tab') return;
          const focusables = util.$$('button, select, input, [href]', el).filter(
            (node) => !node.disabled && node.offsetParent !== null
          );
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        });
      }
    }
  };

  Piano.Settings = settings;
})(window);
