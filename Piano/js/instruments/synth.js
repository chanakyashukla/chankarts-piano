/* ============================================================
   ChankArts Piano — Synth
   Five-voice detuned saw stack through a resonant filter with
   a velocity-driven envelope. Mod wheel adds vibrato.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;
  const clamp = Piano.util.clamp;

  const SPREAD = [-14, -7, 0, 7, 14];

  class SynthVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const v = this.velocity;

      this.releaseTime = 0.22;
      this.amp = ctx.createGain();

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 7;
      const open = clamp(1400 + v * 6500, 900, 11000);
      filter.frequency.setValueAtTime(open, t);
      filter.frequency.exponentialRampToValueAtTime(clamp(open * 0.28, 400, 9000), t + 0.45);

      this.amp.connect(filter);
      filter.connect(this.out);
      dsp.asr(this.amp.gain, t, 0.13 * (0.5 + 0.5 * v), 0.008);

      for (let i = 0; i < SPREAD.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = this.frequency;
        const g = ctx.createGain();
        g.gain.value = 0.24;
        osc.connect(g);
        g.connect(this.amp);
        this.track(osc, SPREAD[i]);
        this.vibrate(osc);
        osc.start(t);
      }

      this.naturalEnd = 0;
    }

    release(when) {
      if (this.released || this.dead) return;
      this.released = true;
      const t = Math.max(when, this.ctx.currentTime);
      dsp.releaseTo(this.amp.gain, t, this.releaseTime);
      this.scheduleDispose(t + this.releaseTime + 0.1);
    }
  }

  Piano.InstrumentEngine.register({
    id: 'synth',
    name: 'Synth',
    category: 'Synth',
    description: 'Detuned supersaw lead with a resonant filter envelope.',
    createVoice(info) {
      return new SynthVoice(info);
    }
  });
})(window);
