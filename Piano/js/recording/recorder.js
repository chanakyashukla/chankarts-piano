/* ============================================================
   ChankArts Piano — Recorder
   Captures note on/off, velocity, sustain, instrument and
   octave/transpose state as timestamped musical events.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const bus = Piano.bus;
  const store = Piano.store;
  const Events = Piano.Events;

  const recorder = {
    state: 'idle', /* idle | recording */
    events: [],
    startedAt: 0,
    take: null
  };

  Piano.Recorder = recorder;

  function now() {
    return performance.now() - recorder.startedAt;
  }

  function push(event) {
    if (recorder.state !== 'recording') return;
    recorder.events.push(event);
    bus.emit('recorder', snapshot());
  }

  function snapshot() {
    return {
      state: recorder.state,
      count: recorder.events.length,
      elapsed: recorder.state === 'recording' ? now() : 0,
      hasTake: !!recorder.take
    };
  }

  recorder.isRecording = function () {
    return recorder.state === 'recording';
  };

  recorder.start = function () {
    if (recorder.state === 'recording') return false;
    recorder.events = [];
    recorder.startedAt = performance.now();
    recorder.state = 'recording';

    /* capture the opening state so playback reproduces it exactly */
    push(Events.instrument(0, store.get('instrument')));
    push({
      type: 'view',
      octave: Piano.input.octave,
      transpose: Piano.input.transpose,
      timestamp: 0
    });
    bus.emit('recorder', snapshot());
    return true;
  };

  recorder.stop = function () {
    if (recorder.state !== 'recording') return recorder.take;
    const elapsed = now();

    /* close any notes still held */
    const open = new Set();
    for (const e of recorder.events) {
      if (e.type === 'noteOn') open.add(e.note);
      else if (e.type === 'noteOff') open.delete(e.note);
    }
    open.forEach((note) => recorder.events.push(Events.noteOff(elapsed, note)));
    if (store.get('sustain')) recorder.events.push(Events.sustain(elapsed, false));

    recorder.state = 'idle';
    recorder.take = Events.createTake(recorder.events, {
      instrument: store.get('instrument'),
      octave: Piano.input.octave,
      transpose: Piano.input.transpose
    });

    bus.emit('recorder', snapshot());
    bus.emit('takeReady', recorder.take);
    return recorder.take;
  };

  recorder.clear = function () {
    recorder.events = [];
    recorder.take = null;
    bus.emit('recorder', snapshot());
  };

  recorder.elapsed = function () {
    return recorder.state === 'recording' ? now() : 0;
  };

  recorder.init = function () {
    bus.on('inputNoteOn', (e) => {
      if (e.source === 'playback') return;
      push(Events.noteOn(now(), e.note, e.velocity, e.source));
    });

    bus.on('inputNoteOff', (e) => {
      if (e.source === 'playback') return;
      push(Events.noteOff(now(), e.note));
    });

    bus.on('inputSustain', (e) => {
      push(Events.sustain(now(), e.on));
    });

    store.subscribe((key, value) => {
      if (key === 'instrument') push(Events.instrument(now(), value));
      if (key === 'octave' || key === 'transpose') {
        push({
          type: 'view',
          octave: Piano.input.octave,
          transpose: Piano.input.transpose,
          timestamp: now()
        });
      }
    });
  };
})(window);
