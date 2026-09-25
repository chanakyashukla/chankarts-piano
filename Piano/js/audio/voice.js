/* ============================================================
   ChankArts Piano — Voice
   Base note-voice lifecycle shared by every instrument:

     NOTE ON  → create voice → attack → sustain/hold
     NOTE OFF → release → silence → dispose

   Instruments extend Voice and only override attack/release
   behaviour. Sample-based instruments can reuse the same
   lifecycle later (see sample-manager.js).
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const util = Piano.util;
  const mtof = util.mtof;

  /* ---------- Shared DSP helpers ---------- */

  const dsp = {};

  /** Short white-noise buffer, created once per AudioContext. */
  dsp.noiseBuffer = function (ctx, seconds) {
    if (ctx.__caNoise && ctx.__caNoise.duration >= (seconds || 1)) return ctx.__caNoise;
    const len = Math.floor(ctx.sampleRate * (seconds || 1));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    ctx.__caNoise = buf;
    return buf;
  };

  /** Percussive envelope: silence → peak (attack) → exponential decay. */
  dsp.hit = function (param, when, peak, attack, decay) {
    const p = Math.max(peak, 0.0002);
    param.cancelScheduledValues(when);
    param.setValueAtTime(0.0001, when);
    param.exponentialRampToValueAtTime(p, when + Math.max(0.001, attack));
    param.exponentialRampToValueAtTime(0.0001, when + Math.max(0.01, attack + decay));
    return when + attack + decay;
  };

  /** Attack / hold / release envelope for sustaining instruments. */
  dsp.asr = function (param, when, peak, attack) {
    const p = Math.max(peak, 0.0002);
    param.cancelScheduledValues(when);
    param.setValueAtTime(0.0001, when);
    param.exponentialRampToValueAtTime(p, when + Math.max(0.001, attack));
    return when + attack;
  };

  /** Damper-style release: fade the current value to silence. */
  dsp.releaseTo = function (param, when, time) {
    const v = Math.max(param.value, 0.0001);
    param.cancelScheduledValues(when);
    param.setValueAtTime(v, when);
    param.exponentialRampToValueAtTime(0.0001, when + Math.max(0.01, time));
    return when + Math.max(0.01, time);
  };

  /** Velocity-driven amplitude (with a little curve for perceived loudness). */
  dsp.level = function (velocity01, base) {
    return Math.max(0.02, base * Math.pow(velocity01, 1.35));
  };

  /* ---------- Base voice ---------- */

  class Voice {
    /**
     * @param {AudioContext} ctx
     * @param {GainNode} bus      engine bus this voice outputs into
     * @param {number} note       sounding MIDI note number
     * @param {number} vel        normalised velocity 0..1
     * @param {GainNode} modDepth shared modulation depth node (may be null)
     */
    constructor(ctx, bus, note, vel, modDepth) {
      this.ctx = ctx;
      this.note = note;
      this.velocity = vel;
      this.frequency = mtof(note);
      this.released = false;
      this.dead = false;
      this.startTime = ctx.currentTime;
      this.releaseTime = 0.25; /* instruments may override */
      this.sources = [];
      this.vibratoTargets = [];
      this.naturalEnd = 0; /* set by percussive voices (ctx time they go silent) */
      this._timer = 0;
      this._modDepth = modDepth || null;

      this.out = ctx.createGain();
      this.out.gain.value = 1;
      this.out.connect(bus);
    }

    /** Register an oscillator/buffer source for bend + cleanup. */
    track(node, detuneCents) {
      if (node.detune) {
        node.__baseDetune = detuneCents || 0;
        node.detune.value = (detuneCents || 0) + (this._bend || 0) * 100;
      }
      this.sources.push(node);
      return node;
    }

    /** Attach the shared modulation LFO to an oscillator's detune. */
    vibrate(node) {
      if (!this._modDepth) return;
      this._modDepth.connect(node.detune);
      this.vibratoTargets.push(node);
    }

    /** Continuous pitch bend in semitones (shared by all sources). */
    setPitchBend(semitones) {
      this._bend = semitones;
      for (let i = 0; i < this.sources.length; i++) {
        const src = this.sources[i];
        if (src.detune) {
          src.detune.value = (src.__baseDetune || 0) + semitones * 100;
        }
      }
    }

    /** Called once when the instrument should stop sounding. */
    release(when) {
      this.released = true;
      this.scheduleDispose(when + this.releaseTime);
    }

    /** Immediate kill (voice stealing / panic / window blur). */
    stopNow(when) {
      const t = Math.max(when, this.ctx.currentTime);
      for (let i = 0; i < this.sources.length; i++) {
        try {
          this.sources[i].stop(t);
        } catch (err) { /* already stopped */ }
      }
      try {
        this.out.gain.cancelScheduledValues(t);
        this.out.gain.setValueAtTime(Math.max(this.out.gain.value, 0.0001), t);
        this.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
      } catch (err) { /* ignore */ }
      this.scheduleDispose(t + 0.06);
    }

    /** Ask the engine to dispose this voice at an AudioContext time. */
    scheduleDispose(ctxTime) {
      const ms = Math.max(0, (ctxTime - this.ctx.currentTime) * 1000) + 40;
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this.dispose(), ms);
    }

    dispose() {
      if (this.dead) return;
      this.dead = true;
      clearTimeout(this._timer);
      for (let i = 0; i < this.vibratoTargets.length; i++) {
        try {
          this._modDepth.disconnect(this.vibratoTargets[i].detune);
        } catch (err) { /* ignore */ }
      }
      for (let i = 0; i < this.sources.length; i++) {
        const src = this.sources[i];
        try { src.stop(); } catch (err) { /* never started */ }
        try { src.disconnect(); } catch (err) { /* ignore */ }
      }
      try { this.out.disconnect(); } catch (err) { /* ignore */ }
      if (typeof this.onDispose === 'function') this.onDispose(this);
    }
  }

  Piano.dsp = dsp;
  Piano.Voice = Voice;
})(window);
