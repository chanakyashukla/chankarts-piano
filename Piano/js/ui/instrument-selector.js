/* ============================================================
   ChankArts Piano — Instrument selector
   Keeps the dropdown and the engine in sync. Swapping the
   instrument never reloads the page or rebuilds the keyboard.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const bus = Piano.bus;
  const store = Piano.store;
  const $ = Piano.util.$;

  const selector = {
    el: null
  };

  function fill() {
    const el = selector.el;
    if (!el) return;
    const defs = Piano.InstrumentEngine.list();
    el.innerHTML = '';
    defs.forEach((def) => {
      const option = document.createElement('option');
      option.value = def.id;
      option.textContent = def.name;
      option.title = def.description || def.name;
      el.appendChild(option);
    });
    el.value = store.get('instrument');
  }

  function currentDef() {
    return Piano.InstrumentEngine.get(store.get('instrument'));
  }

  selector.init = function () {
    selector.el = $('#instrumentSelect');
    if (!selector.el) return false;
    fill();

    selector.el.addEventListener('change', () => {
      store.set('instrument', selector.el.value);
    });

    bus.on('store', (change) => {
      if (change.key !== 'instrument') return;
      const def = currentDef();
      if (def && selector.el.value !== def.id) selector.el.value = def.id;
      if (def && selector.el.title !== def.description) selector.el.title = def.description || '';
    });

    const def = currentDef();
    if (def) selector.el.title = def.description || '';
    return true;
  };

  Piano.InstrumentSelector = selector;
})(window);
