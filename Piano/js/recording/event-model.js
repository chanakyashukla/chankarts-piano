/* ============================================================
   ChankArts Piano — Recording event model
   Musical events, not audio. Everything the engine needs to
   reproduce a performance later (and, in future, to export
   MIDI) lives in these plain objects:

     { type: 'noteOn',  note, velocity, timestamp, source }
     { type: 'noteOff', note, timestamp }
     { type: 'sustain', on, timestamp }
     { type: 'instrument', id, timestamp }
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;

  function noteOn(t, note, velocity, source) {
    return {
      type: 'noteOn',
      note: note | 0,
      velocity: Math.max(1, Math.min(127, velocity | 0)),
      timestamp: Math.max(0, Math.round(t)),
      source: source || 'unknown'
    };
  }

  function noteOff(t, note) {
    return { type: 'noteOff', note: note | 0, timestamp: Math.max(0, Math.round(t)) };
  }

  function sustain(t, on) {
    return { type: 'sustain', on: !!on, timestamp: Math.max(0, Math.round(t)) };
  }

  function instrument(t, id) {
    return { type: 'instrument', id: id, timestamp: Math.max(0, Math.round(t)) };
  }

  function createTake(events, meta) {
    return {
      version: 1,
      createdAt: Date.now(),
      duration: events.length ? events[events.length - 1].timestamp : 0,
      eventCount: events.length,
      events: events.slice(),
      meta: meta || {}
    };
  }

  function isValidEvent(e) {
    return (
      e &&
      typeof e.type === 'string' &&
      typeof e.timestamp === 'number' &&
      (e.type !== 'noteOn' && e.type !== 'noteOff' || typeof e.note === 'number')
    );
  }

  Piano.Events = { noteOn, noteOff, sustain, instrument, createTake, isValidEvent };
})(window);
