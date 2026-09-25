/* ============================================================
   ChankArts Piano — Computer keyboard
   QWERTY → piano layout (home row = white keys, row above =
   black keys), plus sustain / octave / transpose shortcuts.

     A W S E D F T G Y H U J K O L P ; ' [ ]
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const bus = Piano.bus;
  const store = Piano.store;
  const input = Piano.input;

  const CODE_MAP = {
    KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7,
    KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14,
    KeyP: 15, Semicolon: 16, Quote: 17, BracketLeft: 18, BracketRight: 19
  };

  const KEY_MAP = {
    a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7,
    y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14,
    p: 15, ';': 16, "'": 17, '[': 18, ']': 19
  };

  const held = new Set();

  function typingTarget(e) {
    const el = e.target;
    if (!el || !el.tagName) return false;
    const tag = el.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'SELECT' ||
      tag === 'TEXTAREA' ||
      el.isContentEditable === true
    );
  }

  function spaceIsSustain() {
    const ae = document.activeElement;
    if (!ae || ae === document.body || ae === document.documentElement) return true;
    return !!(ae.classList && ae.classList.contains('key'));
  }

  function modalOpen() {
    const modal = document.getElementById('settingsModal');
    return !!(modal && !modal.hidden);
  }

  function offsetOf(e) {
    if (e.code && CODE_MAP[e.code] !== undefined) return CODE_MAP[e.code];
    const key = (e.key || '').toLowerCase();
    if (KEY_MAP[key] !== undefined) return KEY_MAP[key];
    return null;
  }

  function onKeyDown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;

    /* Panic always works, regardless of settings. */
    if (e.key === 'Escape') {
      input.allNotesOff();
      Piano.bus.emit('panic');
      return;
    }

    if (typingTarget(e) || modalOpen()) return;

    if (e.code === 'Space') {
      /* Space = sustain, unless a real control has focus (then it activates it) */
      if (!spaceIsSustain()) return;
      e.preventDefault();
      if (e.repeat) return;
      input.setSustain(true, 'space');
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      input.adjustOctave(-1);
      bus.emit('octaveUI');
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      input.adjustOctave(1);
      bus.emit('octaveUI');
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      input.adjustTranspose(1);
      bus.emit('transposeUI');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      input.adjustTranspose(-1);
      bus.emit('transposeUI');
      return;
    }

    if (store.get('computerKeys') === false) return;
    if (e.repeat) return;

    const offset = offsetOf(e);
    if (offset === null) return;

    e.preventDefault();
    const note = input.baseNote() + offset;
    if (held.has(note)) return;
    held.add(note);
    input.noteOn({ note, source: 'key:' + e.code, velocity: 96 });
  }

  function onKeyUp(e) {
    if (e.code === 'Space') {
      input.setSustain(false, 'space');
      return;
    }
    const offset = offsetOf(e);
    if (offset === null) return;
    const note = input.baseNote() + offset;
    if (!held.has(note)) return;
    held.delete(note);
    input.noteOff({ note, source: 'key:' + e.code });
  }

  function onBlur() {
    held.clear();
  }

  const computerKeyboard = {
    init() {
      window.addEventListener('keydown', onKeyDown, { passive: false });
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      bus.on('inputAllOff', onBlur);
      bus.on('inputView', onBlur);
    },
    KEY_MAP
  };

  Piano.ComputerKeyboard = computerKeyboard;
})(window);
