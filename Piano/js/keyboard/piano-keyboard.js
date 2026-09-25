/* ============================================================
   ChankArts Piano — Virtual keyboard UI
   Builds the white/black key DOM once, then only updates
   attributes (never rebuilds the keyboard while playing).

   Pointer, touch and glissando input are normalised here and
   handed to the unified input layer.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const util = Piano.util;
  const bus = Piano.bus;
  const store = Piano.store;
  const input = Piano.input;
  const $ = util.$;

  const OCTAVES = 3;
  const NOTES_PER_OCTAVE = 12;
  const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
  const WHITE_TOTAL = OCTAVES * 7;
  const isWhite = (n) => WHITE_PCS.indexOf(util.pc(n)) !== -1;

  /** Computer-key letter shown on each key (offset from the lowest key). */
  const KEY_LETTERS = {
    0: 'A', 1: 'W', 2: 'S', 3: 'E', 4: 'D', 5: 'F', 6: 'T', 7: 'G',
    8: 'Y', 9: 'H', 10: 'U', 11: 'J', 12: 'K', 13: 'O', 14: 'L', 15: 'P',
    16: ';', 17: "'", 18: '[', 19: ']'
  };

  const keyboard = {
    keysEl: null,
    viewport: null,
    elements: [],   /* { note, el, label, hint, black } in layout order */
    byNote: new Map(),
    activePointers: new Map()
  };

  Piano.KEY_LETTERS = KEY_LETTERS;

  /* ---------- Build ---------- */

  function build() {
    keyboard.keysEl = $('#kbdKeys');
    keyboard.viewport = $('#kbdViewport');
    if (!keyboard.keysEl) return false;

    const frag = document.createDocumentFragment();
    const total = OCTAVES * NOTES_PER_OCTAVE;
    const whiteTotal = WHITE_TOTAL;
    let whiteIndex = 0;

    for (let offset = 0; offset < total; offset++) {
      const black = !isWhite(offset);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'key ' + (black ? 'key--b' : 'key--w');
      el.dataset.offset = String(offset);
      el.tabIndex = -1; /* playable via mouse/touch/computer keys, not a tab trap */
      el.setAttribute('role', 'button');

      const lab = document.createElement('span');
      lab.className = 'key__lab';
      el.appendChild(lab);

      const hint = document.createElement('span');
      hint.className = 'key__hint';
      el.appendChild(hint);

      if (black) {
        el.style.setProperty('--i', String(whiteIndex));
      } else {
        whiteIndex++;
      }

      frag.appendChild(el);
      keyboard.elements.push({
        offset,
        black,
        el,
        label: lab,
        hint,
        note: -1
      });
    }

    keyboard.keysEl.style.setProperty('--n', String(whiteTotal));
    keyboard.keysEl.appendChild(frag);
    keyboard.byNote = new Map();
    return true;
  }

  /* ---------- Attribute refresh (octave / labels / hints) ---------- */

  function refresh() {
    const base = input.baseNote();
    const labelMode = store.get('labels');
    const showHints = store.get('hints') !== false;
    const letters = KEY_LETTERS;

    keyboard.byNote.clear();

    for (let i = 0; i < keyboard.elements.length; i++) {
      const item = keyboard.elements[i];
      const note = base + item.offset;
      item.note = note;
      item.el.dataset.note = String(note);

      let label = '';
      if (labelMode === 'notes') label = util.noteName(note);
      else if (labelMode === 'solfege') label = util.solfegeName(note);
      else if (labelMode === 'both') label = util.noteName(note) + '·' + util.solfegeName(note);
      item.label.textContent = item.black && labelMode === 'both' ? util.noteName(note) : label;

      const letter = letters[item.offset] || '';
      item.hint.textContent = showHints ? letter : '';
      item.el.classList.toggle('key--hinted', showHints && !!letter);

      item.el.setAttribute(
        'aria-label',
        util.noteName(note) + (item.black ? ', black key' : ', white key') +
          (showHints && letter ? ', computer key ' + letter : '')
      );
      keyboard.byNote.set(note, item.el);
    }

    applyScale();
    refreshActiveMarks();
  }

  /* ---------- Active (sounding) highlight ---------- */

  function setActive(note, on) {
    const el = keyboard.byNote.get(note);
    if (el) el.classList.toggle('is-active', on);
  }

  function refreshActiveMarks() {
    for (const item of keyboard.elements) {
      item.el.classList.toggle('is-active', input.sounding.has(item.note));
    }
  }

  /* ---------- Scale highlighting ---------- */

  function applyScale() {
    const rootValue = $('#scaleRoot') ? $('#scaleRoot').value : 'off';
    const type = $('#scaleType') ? $('#scaleType').value : 'major';
    const set = rootValue === 'off' ? null : util.scaleSet(parseInt(rootValue, 10), type);

    for (const item of keyboard.elements) {
      const inScale = set ? set.has(util.pc(item.note)) : false;
      item.el.classList.toggle('is-scale', inScale);
    }
  }

  /* ---------- Pointer / touch input ---------- */

  function keyAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const keyEl = el.closest ? el.closest('.key') : null;
    if (!keyEl || !keyboard.keysEl.contains(keyEl)) return null;
    return parseInt(keyEl.dataset.note, 10);
  }

  function velocityFor(el, y) {
    const rect = el.getBoundingClientRect();
    const ratio = util.clamp((y - rect.top) / Math.max(1, rect.height), 0, 1);
    return Math.round(84 + ratio * 42); /* 84–126, softer near the back of the key */
  }

  function bindPointer() {
    const vp = keyboard.viewport;
    if (!vp) return;

    vp.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      const keyEl = e.target.closest ? e.target.closest('.key') : null;
      if (!keyEl) return;
      e.preventDefault();
      const note = parseInt(keyEl.dataset.note, 10);
      const source = 'ptr:' + e.pointerId;
      try {
        vp.setPointerCapture(e.pointerId);
      } catch (err) { /* ignore */ }
      keyboard.activePointers.set(e.pointerId, note);
      input.noteOn({ note, source, velocity: velocityFor(keyEl, e.clientY) });
    });

    vp.addEventListener('pointermove', (e) => {
      if (!keyboard.activePointers.has(e.pointerId)) return;
      const source = 'ptr:' + e.pointerId;
      const prev = keyboard.activePointers.get(e.pointerId);
      const next = keyAt(e.clientX, e.clientY);
      if (next === prev) return;
      if (prev !== null && prev !== undefined && !Number.isNaN(prev)) {
        input.noteOff({ note: prev, source });
      }
      if (next !== null && !Number.isNaN(next)) {
        const el = keyboard.byNote.get(next);
        input.noteOn({ note: next, source, velocity: velocityFor(el, e.clientY) });
      }
      keyboard.activePointers.set(e.pointerId, next);
    });

    const release = (e) => {
      if (!keyboard.activePointers.has(e.pointerId)) return;
      const note = keyboard.activePointers.get(e.pointerId);
      const source = 'ptr:' + e.pointerId;
      keyboard.activePointers.delete(e.pointerId);
      if (note !== null && note !== undefined && !Number.isNaN(note)) {
        input.noteOff({ note, source });
      }
    };

    vp.addEventListener('pointerup', release);
    vp.addEventListener('pointercancel', release);
    vp.addEventListener('lostpointercapture', release);

    /* keyboard must never scroll the page or trigger browser gestures */
    vp.addEventListener('dragstart', (e) => e.preventDefault());
    vp.addEventListener('contextmenu', (e) => {
      if (e.target.closest && e.target.closest('.key')) e.preventDefault();
    });
  }

  /* ---------- Geometry (fills the container, no dead space) ----------
     White-key width = available viewport width ÷ number of white keys.
     Black keys keep deriving from that single value via CSS
     (left: calc(var(--i) * var(--kw))), so their edges always land on
     white-key boundaries. On narrow screens the per-breakpoint minimum
     from responsive.css wins, which intentionally overflows into the
     horizontal-scroll path. */

  function updateGeometry() {
    const vp = keyboard.viewport;
    const keysEl = keyboard.keysEl;
    if (!vp || !keysEl) return false;

    const avail = vp.clientWidth;
    if (!avail) return false;

    /* Breakpoint minimum (--kw on :root; the inline override lives on
       #kbdKeys, so the root value stays readable here). */
    const rootKw = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--kw')
    );
    const minKw = Number.isFinite(rootKw) && rootKw > 0 ? rootKw : 52;

    const kw = Math.max(minKw, avail / WHITE_TOTAL);
    const next = (Math.round(kw * 1000) / 1000) + 'px';
    if (keysEl.style.getPropertyValue('--kw') === next) return false;
    keysEl.style.setProperty('--kw', next);
    return true;
  }

  /* ---------- Horizontal scroll helpers ---------- */

  function updateScrollState() {
    const vp = keyboard.viewport;
    if (!vp) return;
    const shell = vp.parentElement;
    if (!shell) return;
    shell.classList.toggle('kbd--scrollable', vp.scrollWidth > vp.clientWidth + 4);
  }

  function relayout() {
    updateGeometry();
    updateScrollState();
  }

  function bindScroll() {
    const vp = keyboard.viewport;
    const left = $('#kbdLeft');
    const right = $('#kbdRight');
    const step = () => Math.max(120, Math.round(vp.clientWidth * 0.4));
    if (left) left.addEventListener('click', () => vp.scrollBy({ left: -step(), behavior: 'smooth' }));
    if (right) right.addEventListener('click', () => vp.scrollBy({ left: step(), behavior: 'smooth' }));

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(relayout).observe(vp);
    }
    window.addEventListener('resize', relayout, { passive: true });
    vp.addEventListener('scroll', updateScrollState, { passive: true });
    relayout();
  }

  /* ---------- Public API ---------- */

  keyboard.init = function () {
    if (!build()) return false;
    bindPointer();
    bindScroll();

    bus.on('inputNoteOn', (e) => setActive(e.note, true));
    bus.on('inputNoteOff', (e) => {
      if (!e.stillHeld) setActive(e.note, false);
    });
    bus.on('inputAllOff', () => refreshActiveMarks());
    bus.on('inputView', refresh);
    bus.on('store', (change) => {
      if (change.key === 'labels' || change.key === 'hints') refresh();
    });

    const rootSel = $('#scaleRoot');
    const typeSel = $('#scaleType');
    if (rootSel) rootSel.addEventListener('change', applyScale);
    if (typeSel) typeSel.addEventListener('change', applyScale);

    refresh();
    return true;
  };

  keyboard.refresh = refresh;
  keyboard.applyScale = applyScale;
  keyboard.updateGeometry = updateGeometry;
  keyboard.relayout = relayout;

  Piano.Keyboard = keyboard;
})(window);
