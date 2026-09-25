/* ============================================================
   ChankArts Piano — Core utilities
   Namespace, note maths, chord/scale detection, settings store,
   tiny event bus. No DOM, no audio here.
   ============================================================ */

(function (global) {
  'use strict';

  const ChankArts = (global.ChankArts = global.ChankArts || {});
  const Piano = (ChankArts.Piano = ChankArts.Piano || {});

  /* --- Event bus (decoupling between modules) --- */
  const listeners = Object.create(null);
  const bus = {
    on(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
      return () => bus.off(type, fn);
    },
    off(type, fn) {
      const list = listeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i > -1) list.splice(i, 1);
    },
    emit(type, payload) {
      const list = listeners[type];
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        try {
          list[i](payload);
        } catch (err) {
          console.error('[ChankArts Piano] listener error on "' + type + '"', err);
        }
      }
    }
  };

  /* --- Small maths helpers --- */
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function mtof(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  /* Indian solfege — komal shown with ♭, tivra Ma with ♯ */
  const SOLFEGE = ['Sa', 'Re♭', 'Re', 'Ga♭', 'Ga', 'Ma', 'Ma♯', 'Pa', 'Dha♭', 'Dha', 'Ni♭', 'Ni'];

  function pc(midi) {
    return ((midi % 12) + 12) % 12;
  }

  function octaveOf(midi) {
    return Math.floor(midi / 12) - 1;
  }

  function noteName(midi) {
    return NOTE_NAMES[pc(midi)] + octaveOf(midi);
  }

  function solfegeName(midi) {
    return SOLFEGE[pc(midi)] + octaveOf(midi);
  }

  function isBlackKey(midi) {
    const p = pc(midi);
    return p === 1 || p === 3 || p === 6 || p === 8 || p === 10;
  }

  /* Velocity 0..1 shaping (applies to incoming MIDI velocity) */
  const FIXED_VELOCITY = 100;
  function shapeVelocity(curve, velocity) {
    const v = clamp(velocity, 1, 127) / 127;
    switch (curve) {
      case 'soft':
        return Math.pow(v, 1.6);
      case 'hard':
        return Math.pow(v, 0.6);
      case 'fixed':
        return FIXED_VELOCITY / 127;
      case 'linear':
      default:
        return v;
    }
  }

  /* --- Chord detection from sounding pitch classes --- */
  const CHORD_TEMPLATES = [
    { suffix: '5', name: 'Power', intervals: [0, 7] },
    { suffix: '', name: 'Major', intervals: [0, 4, 7] },
    { suffix: 'm', name: 'Minor', intervals: [0, 3, 7] },
    { suffix: 'dim', name: 'Diminished', intervals: [0, 3, 6] },
    { suffix: 'aug', name: 'Augmented', intervals: [0, 4, 8] },
    { suffix: 'sus2', name: 'Suspended 2', intervals: [0, 2, 7] },
    { suffix: 'sus4', name: 'Suspended 4', intervals: [0, 5, 7] },
    { suffix: '6', name: 'Sixth', intervals: [0, 4, 7, 9] },
    { suffix: 'm6', name: 'Minor Sixth', intervals: [0, 3, 7, 9] },
    { suffix: '7', name: 'Dominant 7', intervals: [0, 4, 7, 10] },
    { suffix: 'maj7', name: 'Major 7', intervals: [0, 4, 7, 11] },
    { suffix: 'm7', name: 'Minor 7', intervals: [0, 3, 7, 10] },
    { suffix: 'mMaj7', name: 'Minor-Major 7', intervals: [0, 3, 7, 11] },
    { suffix: 'dim7', name: 'Diminished 7', intervals: [0, 3, 6, 9] },
    { suffix: 'm7b5', name: 'Half-Diminished', intervals: [0, 3, 6, 10] },
    { suffix: '7sus4', name: 'Dominant 7 Suspended 4', intervals: [0, 5, 7, 10] },
    { suffix: 'add9', name: 'Add 9', intervals: [0, 4, 7, 14] },
    { suffix: '9', name: 'Dominant 9', intervals: [0, 4, 7, 10, 14] },
    { suffix: 'maj9', name: 'Major 9', intervals: [0, 4, 7, 11, 14] },
    { suffix: 'm9', name: 'Minor 9', intervals: [0, 3, 7, 10, 14] }
  ];

  /**
   * Detect a chord name from an array of sounding MIDI notes.
   * Returns e.g. "C Major", "A Minor", "F♯ Dominant 7" or null.
   */
  function detectChord(notes) {
    if (!notes || notes.length < 2) return null;
    const pcs = Array.from(new Set(notes.map(pc))).sort((a, b) => a - b);
    if (pcs.length < 2) return null;
    const set = new Set(pcs);

    let best = null;
    for (const template of CHORD_TEMPLATES) {
      const span = Math.max.apply(null, template.intervals);
      for (const root of pcs) {
        let ok = true;
        for (const iv of template.intervals) {
          if (!set.has(pc(root + iv))) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const score = template.intervals.length * 10 - (set.size - template.intervals.length);
        if (!best || score > best.score) {
          best = { score, root, name: NOTE_NAMES[root] + ' ' + template.name };
        }
      }
    }
    if (best) return best.name;
    return pcs.map((p) => NOTE_NAMES[p]).join(' · ');
  }

  /* --- Scales (pitch-class sets) for key highlighting --- */
  const SCALES = {
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
    harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
    majorPent: [0, 2, 4, 7, 9],
    minorPent: [0, 3, 5, 7, 10],
    blues: [0, 3, 5, 6, 7, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    mixolydian: [0, 2, 4, 5, 7, 9, 10]
  };

  function scaleSet(rootPc, type) {
    const steps = SCALES[type] || SCALES.major;
    const out = new Set();
    for (const s of steps) out.add(pc(rootPc + s));
    return out;
  }

  const SCALE_NAMES = {
    major: 'Major',
    minor: 'Natural Minor',
    harmonicMinor: 'Harmonic Minor',
    majorPent: 'Major Pentatonic',
    minorPent: 'Minor Pentatonic',
    blues: 'Blues',
    dorian: 'Dorian',
    mixolydian: 'Mixolydian'
  };

  /* --- Time formatting for the transport --- */
  function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  /* --- Persistent settings store --- */
  const STORAGE_KEY = 'chankarts.piano.settings.v1';

  const DEFAULTS = {
    instrument: 'piano',
    volume: 80,
    reverb: 25,
    polyphony: 64,
    octave: 4,
    transpose: 0,
    sustain: false,
    instrument_sustain: false,
    computerKeys: true,
    hints: true,
    labels: 'notes',
    velocityCurve: 'linear',
    midiChannel: 'omni',
    theme: 'studio',
    compact: false
  };

  const state = Object.assign({}, DEFAULTS);
  const storeSubs = [];

  function persist() {
    try {
      const copy = Object.assign({}, state);
      delete copy.sustain; /* never restore a latched pedal */
      localStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
    } catch (err) {
      /* private mode / storage full — settings simply do not persist */
    }
  }

  function restore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      for (const key of Object.keys(DEFAULTS)) {
        if (saved[key] !== undefined && key !== 'sustain') state[key] = saved[key];
      }
    } catch (err) {
      /* corrupted storage — fall back to defaults */
    }
  }

  const store = {
    defaults: DEFAULTS,
    get(key) {
      return state[key];
    },
    all() {
      return Object.assign({}, state);
    },
    set(key, value, options) {
      if (!(key in DEFAULTS)) return;
      const prev = state[key];
      state[key] = value;
      if (prev !== value) {
        if (!options || options.persist !== false) persist();
        for (const fn of storeSubs) {
          try {
            fn(key, value, prev);
          } catch (err) {
            console.error('[ChankArts Piano] store subscriber error', err);
          }
        }
        bus.emit('store', { key, value, prev });
      }
    },
    reset() {
      for (const key of Object.keys(DEFAULTS)) store.set(key, DEFAULTS[key]);
    },
    persistNow() {
      persist();
    },
    subscribe(fn) {
      storeSubs.push(fn);
      return () => {
        const i = storeSubs.indexOf(fn);
        if (i > -1) storeSubs.splice(i, 1);
      };
    },
    restore
  };

  /* --- DOM helpers --- */
  function $(sel, root) {
    return (root || document).querySelector(sel);
  }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  /* --- Toast / status messages (never throw, never block) --- */
  let toastTimer = 0;
  function toast(message, kind) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.dataset.kind = kind || 'info';
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }

  Piano.bus = bus;
  Piano.store = store;
  Piano.util = {
    clamp,
    mtof,
    pc,
    octaveOf,
    noteName,
    solfegeName,
    isBlackKey,
    NOTE_NAMES,
    SOLFEGE,
    shapeVelocity,
    detectChord,
    scaleSet,
    SCALE_NAMES,
    formatTime,
    $,
    $$,
    toast
  };
})(window);
