/* ============================================================
   ChankArts Piano — Unified input layer
   Every controller funnels through here:

     Mouse ─┐
     Touch ─┤
     Keys  ─┼→ InputManager → Note event → Instrument engine → Audio
     MIDI  ─┤                       └────→ Recorder
     Playback┘

   The input layer owns octave, transpose, sustain and velocity
   shaping so the audio engine never has to know where a note
   came from.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const util = Piano.util;
  const bus = Piano.bus;
  const store = Piano.store;
  const engine = Piano.audio;

  const clamp = util.clamp;

  const DEFAULT_VELOCITY = {
    pointer: 100,
    keyboard: 96,
    midi: 100,
    playback: 100
  };

  const input = {
    octave: 4,
    transpose: 0,
    sustainSources: { button: false, space: false, pedal: false },
    sustainOn: false,
    heldBySource: new Map(),   /* sourceId → Set(layoutNote) */
    heldByNote: new Map(),     /* layoutNote → Set(sourceId) */
    sounding: new Set(),       /* layout notes currently sounding */
    computerKeys: true
  };

  Piano.input = input;

  function shape(velocity) {
    return util.shapeVelocity(store.get('velocityCurve'), velocity);
  }

  function emitReadout() {
    const notes = Array.from(input.sounding).map((n) => n + input.transpose);
    let lastName = '—';
    if (notes.length) {
      lastName = util.noteName(notes[notes.length - 1]);
    }
    bus.emit('readout', {
      note: lastName,
      chord: util.detectChord(notes),
      count: notes.length
    });
  }

  function refreshSustain() {
    const on = input.sustainSources.button || input.sustainSources.space || input.sustainSources.pedal;
    if (on === input.sustainOn) return;
    input.sustainOn = on;
    engine.setSustain(on);
    bus.emit('inputSustain', { on });
  }

  /* ---------- Note on / off ---------- */

  input.noteOn = function (opts) {
    const note = opts.note | 0;
    const source = opts.source || 'unknown';
    if (note < 0 || note > 127) return false;

    /* one layout note sounds once, however many sources hold it */
    let sources = input.heldByNote.get(note);
    if (!sources) {
      sources = new Set();
      input.heldByNote.set(note, sources);
    }
    const already = sources.has(source);
    sources.add(source);

    let srcSet = input.heldBySource.get(source);
    if (!srcSet) {
      srcSet = new Set();
      input.heldBySource.set(source, srcSet);
    }
    srcSet.add(note);

    if (already) return true; /* same source retriggers only on release first */

    const velocity = opts.velocity || DEFAULT_VELOCITY[source] || 100;
    const sounding = clamp(note + input.transpose, 0, 127);

    engine.noteOn(sounding, shape(velocity));
    input.sounding.add(note);

    bus.emit('inputNoteOn', {
      note,
      sounding,
      velocity,
      source
    });
    emitReadout();
    return true;
  };

  input.noteOff = function (opts) {
    const note = opts.note | 0;
    const source = opts.source || 'unknown';

    const sources = input.heldByNote.get(note);
    if (!sources || !sources.has(source)) {
      /* still clear the UI in case of a mismatched release */
      if (!sources || sources.size === 0) input.sounding.delete(note);
      return false;
    }
    sources.delete(source);
    if (sources.size === 0) {
      input.heldByNote.delete(note);
      input.sounding.delete(note);
      engine.noteOff(clamp(note + input.transpose, 0, 127));
    }

    const srcSet = input.heldBySource.get(source);
    if (srcSet) {
      srcSet.delete(note);
      if (srcSet.size === 0) input.heldBySource.delete(source);
    }

    bus.emit('inputNoteOff', { note, source, stillHeld: input.sounding.has(note) });
    emitReadout();
    return true;
  };

  /** Release everything (panic key, blur, playback stop). */
  input.allNotesOff = function (source) {
    if (source) {
      const srcSet = input.heldBySource.get(source);
      if (srcSet) {
        for (const note of Array.from(srcSet)) {
          input.noteOff({ note, source });
        }
      }
      return;
    }
    input.heldByNote.clear();
    input.heldBySource.clear();
    input.sounding.clear();
    engine.allNotesOff(false);
    bus.emit('inputAllOff');
    emitReadout();
  };

  /* ---------- Sustain ---------- */

  input.setSustain = function (on, which) {
    const key = which || 'button';
    input.sustainSources[key] = !!on;
    refreshSustain();
  };

  input.toggleSustain = function (which) {
    const key = which || 'button';
    input.sustainSources[key] = !input.sustainSources[key];
    refreshSustain();
    return input.sustainSources[key];
  };

  /* ---------- Octave / transpose ---------- */

  const OCTAVE_MIN = 1;
  const OCTAVE_MAX = 6;
  const TRANSPOSE_MIN = -12;
  const TRANSPOSE_MAX = 12;

  input.baseNote = function () {
    return 12 * (input.octave + 1);
  };

  input.setOctave = function (value) {
    const next = clamp(Math.round(value), OCTAVE_MIN, OCTAVE_MAX);
    if (next === input.octave) return input.octave;
    /* keys move — silence what was held so nothing sticks */
    input.allNotesOff();
    input.octave = next;
    store.set('octave', next);
    bus.emit('inputView', { octave: input.octave, transpose: input.transpose });
    return next;
  };

  input.adjustOctave = function (delta) {
    return input.setOctave(input.octave + delta);
  };

  input.setTranspose = function (value) {
    const next = clamp(Math.round(value), TRANSPOSE_MIN, TRANSPOSE_MAX);
    if (next === input.transpose) return input.transpose;
    /* sounding pitches change — damp held notes so nothing sticks */
    input.allNotesOff();
    input.transpose = next;
    store.set('transpose', next);
    bus.emit('inputView', { octave: input.octave, transpose: input.transpose });
    emitReadout();
    return next;
  };

  input.adjustTranspose = function (delta) {
    return input.setTranspose(input.transpose + delta);
  };

  /* ---------- Pitch / modulation (continuous) ---------- */

  input.setPitch = function (cents) {
    engine.setPitchBend(clamp(cents, -100, 100) / 50); /* ±2 semitones */
  };

  input.setModulation = function (amount0100) {
    engine.setModulation(clamp(amount0100, 0, 100) / 100);
  };

  /* ---------- Wiring ---------- */

  input.init = function () {
    input.octave = clamp(parseInt(store.get('octave'), 10) || 4, OCTAVE_MIN, OCTAVE_MAX);
    input.transpose = clamp(parseInt(store.get('transpose'), 10) || 0, TRANSPOSE_MIN, TRANSPOSE_MAX);
    input.computerKeys = store.get('computerKeys') !== false;

    /* audio safety: never leave stuck voices behind */
    bus.on('blur', () => input.allNotesOff());

    bus.on('store', (change) => {
      if (change.key === 'computerKeys') input.computerKeys = !!change.value;
      if (change.key === 'velocityCurve') emitReadout();
    });

    bus.emit('inputView', { octave: input.octave, transpose: input.transpose });
  };

  input.limits = { OCTAVE_MIN, OCTAVE_MAX, TRANSPOSE_MIN, TRANSPOSE_MAX };
})(window);
