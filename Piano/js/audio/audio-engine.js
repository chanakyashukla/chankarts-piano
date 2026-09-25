/* ============================================================
   ChankArts Piano — Audio engine
   Owns the AudioContext, the master signal chain, the voice
   pool, sustain pedal logic, pitch bend and modulation.

   Signal flow:

     voices → instrument bus ─┬─ dry ────────────┐
                              └─ send → reverb ──┴→ master → compressor → out

   Every note is an individual voice with attack / hold /
   release. Nothing here touches the DOM.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const store = Piano.store;
  const InstrumentEngine = Piano.InstrumentEngine;
  const bus = Piano.bus;

  const engine = {
    ctx: null,
    ready: false,
    supported: false,
    active: new Set(),      /* every live voice, insertion-ordered */
    held: new Map(),        /* note → voice currently held down */
    sustained: new Set(),   /* voices waiting for the pedal to lift */
    sustain: false,
    bend: 0,
    mod: 0,
    instrumentId: 'piano',
    polyphony: 64,
    _suppressDispose: false
  };

  Piano.audio = engine;

  /* ---------- Setup ---------- */

  function createContext() {
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC({ latencyHint: 'interactive' });

    const instrumentBus = ctx.createGain();
    instrumentBus.gain.value = 1;

    const dry = ctx.createGain();
    dry.gain.value = 1;

    const send = ctx.createGain();
    send.gain.value = 0.2;

    const convolver = ctx.createConvolver();
    convolver.buffer = makeImpulse(ctx, 2.4, 2.8);

    const wet = ctx.createGain();
    wet.gain.value = 0.9;

    const master = ctx.createGain();
    master.gain.value = 0.8;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    instrumentBus.connect(dry);
    dry.connect(master);
    instrumentBus.connect(send);
    send.connect(convolver);
    convolver.connect(wet);
    wet.connect(master);
    master.connect(compressor);
    compressor.connect(ctx.destination);

    /* Shared modulation LFO (5.5 Hz). Depth node feeds voice detune. */
    const modLFO = ctx.createOscillator();
    modLFO.type = 'sine';
    modLFO.frequency.value = 5.5;
    const modDepth = ctx.createGain();
    modDepth.gain.value = 0;
    modLFO.connect(modDepth);
    modLFO.start();

    engine.ctx = ctx;
    engine.instrumentBus = instrumentBus;
    engine.dry = dry;
    engine.send = send;
    engine.wet = wet;
    engine.master = master;
    engine.modDepth = modDepth;
    engine.modLFO = modLFO;
    return ctx;
  }

  function makeImpulse(ctx, seconds, decay) {
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        /* slight low-pass so the tail is smooth, not hissy */
        last = last * 0.35 + white * 0.65;
        const envelope = Math.pow(1 - i / len, decay);
        data[i] = last * envelope * (ch === 0 ? 1 : 0.94);
      }
    }
    return buffer;
  }

  /** Create the AudioContext. Must be called from a user gesture. */
  engine.init = function () {
    if (engine.ctx) return Promise.resolve(true);
    try {
      const ctx = createContext();
      if (!ctx) {
        engine.supported = false;
        return Promise.resolve(false);
      }
      engine.supported = true;
      applyStaticSettings();
      ctx.onstatechange = () => bus.emit('audioState', ctx.state);
      return ctx.resume
        ? ctx.resume().then(
            () => {
              engine.ready = ctx.state === 'running';
              bus.emit('audioState', ctx.state);
              return engine.ready;
            },
            () => {
              engine.ready = false;
              return false;
            }
          )
        : Promise.resolve(true);
    } catch (err) {
      console.error('[ChankArts Piano] audio init failed', err);
      engine.supported = false;
      return Promise.resolve(false);
    }
  };

  function applyStaticSettings() {
    engine.polyphony = parseInt(store.get('polyphony'), 10) || 64;
    engine.setVolume(store.get('volume'));
    engine.setReverb(store.get('reverb'));
    engine.setInstrument(store.get('instrument'));
  }

  /* ---------- Voice management ---------- */

  function stealOldest() {
    let target = null;
    for (const voice of engine.active) {
      if (!voice.released) continue;
      target = voice;
      break;
    }
    if (!target) target = engine.active.values().next().value;
    if (target) target.stopNow(engine.ctx.currentTime);
  }

  engine.noteOn = function (note, velocity01) {
    if (!engine.ctx || !engine.ready) return null;
    if (note < 0 || note > 127) return null;

    const ctx = engine.ctx;
    const now = ctx.currentTime;

    /* Retrigger: damp the previous voice of this note, then start a new one. */
    const previous = engine.held.get(note);
    if (previous) {
      engine.held.delete(note);
      engine.sustained.delete(previous);
      previous.release(now);
    }
    for (const sus of Array.from(engine.sustained)) {
      if (sus.note !== note) continue;
      engine.sustained.delete(sus);
      sus.release(now);
    }

    const voice = InstrumentEngine.createVoice(engine.instrumentId, {
      ctx,
      bus: engine.instrumentBus,
      modDepth: engine.modDepth,
      note,
      velocity: Math.max(0.02, velocity01),
      time: now
    });
    if (!voice) return null;

    voice.onDispose = function (v) {
      engine.active.delete(v);
      engine.sustained.delete(v);
      if (engine.held.get(v.note) === v) engine.held.delete(v.note);
      bus.emit('voiceEnd', { note: v.note });
    };

    if (engine.bend) voice.setPitchBend(engine.bend);
    engine.active.add(voice);
    engine.held.set(note, voice);

    if (voice.naturalEnd > now) voice.scheduleDispose(voice.naturalEnd + 0.3);

    while (engine.active.size > engine.polyphony) {
      const before = engine.active.size;
      stealOldest();
      if (engine.active.size >= before) break; /* safety: never loop forever */
    }

    bus.emit('noteOn', { note, velocity: velocity01 });
    return voice;
  };

  engine.noteOff = function (note) {
    if (!engine.ctx) return;
    const voice = engine.held.get(note);
    if (!voice) return;
    engine.held.delete(note);

    if (engine.sustain) {
      engine.sustained.add(voice);
    } else {
      voice.release(engine.ctx.currentTime);
      engine.sustained.delete(voice);
    }
    bus.emit('noteOff', { note });
  };

  engine.setSustain = function (on) {
    const next = !!on;
    if (next === engine.sustain) return;
    engine.sustain = next;
    if (!engine.ctx) return;
    if (!next) {
      const now = engine.ctx.currentTime;
      for (const voice of engine.sustained) {
        if (engine.held.has(voice.note)) continue; /* still physically down */
        voice.release(now);
      }
      engine.sustained.clear();
    }
    bus.emit('sustain', next);
  };

  engine.allNotesOff = function (hard) {
    if (!engine.ctx) return;
    const now = engine.ctx.currentTime;
    for (const voice of Array.from(engine.active)) {
      if (hard) voice.stopNow(now);
      else voice.release(now);
    }
    engine.held.clear();
    engine.sustained.clear();
    bus.emit('allNotesOff');
  };

  /* ---------- Continuous controls ---------- */

  engine.setPitchBend = function (semitones) {
    engine.bend = semitones;
    if (!engine.ctx) return;
    for (const voice of engine.active) voice.setPitchBend(semitones);
    bus.emit('pitch', semitones);
  };

  engine.setModulation = function (amount01) {
    engine.mod = Math.max(0, Math.min(1, amount01));
    if (!engine.ctx) return;
    /* 0 → silence, 1 → ±100 cents of vibrato */
    engine.modDepth.gain.setTargetAtTime(engine.mod * 100, engine.ctx.currentTime, 0.03);
    bus.emit('modulation', engine.mod);
  };

  engine.setVolume = function (value0100) {
    if (!engine.ctx) return;
    const v = Math.max(0, Math.min(100, Number(value0100) || 0)) / 100;
    engine.master.gain.setTargetAtTime(v * v * 1.1, engine.ctx.currentTime, 0.02);
  };

  engine.setReverb = function (value0100) {
    if (!engine.ctx) return;
    const v = Math.max(0, Math.min(100, Number(value0100) || 0)) / 100;
    engine.send.gain.setTargetAtTime(v * 0.85, engine.ctx.currentTime, 0.05);
    engine.wet.gain.setTargetAtTime(0.4 + v * 0.8, engine.ctx.currentTime, 0.05);
  };

  engine.setPolyphony = function (limit) {
    const n = parseInt(limit, 10);
    engine.polyphony = n > 0 ? n : 64;
    if (engine.ctx) {
      while (engine.active.size > engine.polyphony) stealOldest();
    }
  };

  engine.setInstrument = function (id) {
    if (!InstrumentEngine.get(id)) return;
    engine.instrumentId = id;
    bus.emit('instrument', id);
  };

  engine.getActiveCount = function () {
    return engine.active.size;
  };

  /* Release everything when the tab loses focus so notes never stick. */
  function blurSafety() {
    if (!engine.ctx) return;
    engine.allNotesOff(false);
    bus.emit('blur');
  }

  global.addEventListener('blur', blurSafety);
  if (global.document) {
    global.document.addEventListener('visibilitychange', () => {
      if (global.document.hidden) blurSafety();
    });
  }
})(window);
