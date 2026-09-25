/* ============================================================
   ChankArts Piano — Playback engine
   Replays a recorded take through the same input layer and
   instrument engine used for live playing. Timing, duration,
   velocity, sustain and instrument selection are reproduced
   from the event data — never from recorded audio.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const bus = Piano.bus;
  const store = Piano.store;
  const input = Piano.input;

  const playback = {
    state: 'idle',
    take: null
  };

  Piano.Playback = playback;

  let index = 0;
  let startedAt = 0;
  let timer = 0;
  let progressTimer = 0;
  let pending = 0;
  let recTranspose = 0;
  let restore = null;

  function mapNote(note) {
    /* keep the sounding pitch identical even if transpose moved since recording */
    return note + recTranspose - input.transpose;
  }

  function dispatch(event) {
    switch (event.type) {
      case 'noteOn': {
        const note = mapNote(event.note);
        if (note >= 0 && note <= 127) {
          input.noteOn({ note, velocity: event.velocity, source: 'playback' });
        }
        break;
      }
      case 'noteOff': {
        const note = mapNote(event.note);
        if (note >= 0 && note <= 127) {
          input.noteOff({ note, source: 'playback' });
        }
        break;
      }
      case 'sustain':
        input.setSustain(event.on, 'playback');
        break;
      case 'instrument':
        if (event.id) store.set('instrument', event.id);
        break;
      case 'view':
        if (typeof event.transpose === 'number') recTranspose = event.transpose;
        break;
      default:
        break;
    }
  }

  function tick() {
    if (playback.state !== 'playing') return;
    const elapsed = performance.now() - startedAt;
    const events = playback.take.events;

    while (index < events.length && events[index].timestamp <= elapsed + 100) {
      const event = events[index++];
      const delay = Math.max(0, event.timestamp - elapsed);
      pending++;
      const id = setTimeout(() => {
        pending--;
        if (playback.state === 'playing') dispatch(event);
        if (playback.state === 'playing' && index >= events.length && pending === 0) {
          finish(true);
        }
      }, delay);
      timers.add(id);
    }

    if (index >= events.length && pending === 0 && playback.state === 'playing') {
      finish(true);
    }
  }

  const timers = new Set();

  function clearTimers() {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    clearInterval(timer);
    clearInterval(progressTimer);
    pending = 0;
  }

  function reportProgress() {
    if (!playback.take) return;
    bus.emit('playback', {
      state: playback.state,
      elapsed: playback.state === 'playing' ? performance.now() - startedAt : 0,
      duration: playback.take.duration
    });
  }

  function finish(completed) {
    clearTimers();
    playback.state = 'idle';

    input.allNotesOff('playback');
    input.setSustain(false, 'playback');

    if (restore) {
      if (restore.instrument) store.set('instrument', restore.instrument);
      restore = null;
    }

    bus.emit('playback', { state: 'idle', completed: !!completed, duration: playback.take ? playback.take.duration : 0 });
    playback.take = null;
  }

  playback.isPlaying = function () {
    return playback.state === 'playing';
  };

  playback.play = function (take) {
    if (!take || !take.events || !take.events.length) return false;
    if (playback.state === 'playing') playback.stop();

    playback.take = take;
    playback.state = 'playing';
    index = 0;
    pending = 0;
    recTranspose = typeof take.meta.transpose === 'number' ? take.meta.transpose : input.transpose;
    restore = { instrument: store.get('instrument') };
    startedAt = performance.now();

    timer = setInterval(tick, 25);
    progressTimer = setInterval(reportProgress, 120);
    tick();

    bus.emit('playback', { state: 'playing', elapsed: 0, duration: take.duration });
    return true;
  };

  playback.stop = function () {
    if (playback.state === 'idle') return;
    finish(false);
  };
})(window);
