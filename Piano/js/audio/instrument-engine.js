/* ============================================================
   ChankArts Piano — Instrument engine
   Abstraction layer between the UI and the sound sources:

     InstrumentEngine
       ├── Grand Piano
       ├── Electric Piano
       ├── Strings
       ├── Organ
       ├── Synth
       ├── Marimba
       └── Trumpet

   The UI never talks to a concrete instrument. Changing the
   instrument swaps the voice factory while every other piece
   of state (octave, transpose, sustain, MIDI, recording) stays
   exactly where it is.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;

  const registry = Object.create(null);
  const order = [];

  /**
   * @param {object} def
   *   id          unique key ('piano')
   *   name        display name ('Grand Piano')
   *   category    'Piano' | 'Keys' | 'Strings' | ...
   *   description short help text
   *   createVoice(ctxInfo) → Piano.Voice
   */
  function register(def) {
    if (!def || !def.id || typeof def.createVoice !== 'function') {
      console.error('[ChankArts Piano] invalid instrument definition', def);
      return;
    }
    if (!registry[def.id]) order.push(def.id);
    registry[def.id] = def;
  }

  function get(id) {
    return registry[id] || registry[order[0]] || null;
  }

  function list() {
    return order.map((id) => registry[id]);
  }

  function names() {
    return list().map((def) => ({ id: def.id, name: def.name }));
  }

  /**
   * Build a voice for the given instrument.
   * ctxInfo: { ctx, bus, modDepth, note, velocity, time }
   * Returns null when the instrument refuses the note.
   */
  function createVoice(id, ctxInfo) {
    const def = get(id);
    if (!def) return null;
    try {
      return def.createVoice(ctxInfo);
    } catch (err) {
      console.error('[ChankArts Piano] voice creation failed for "' + id + '"', err);
      return null;
    }
  }

  Piano.InstrumentEngine = {
    register,
    get,
    list,
    names,
    createVoice
  };
})(window);
