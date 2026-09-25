/* ============================================================
   ChankArts Piano — Trumpet
   Brass-style voice: two slightly detuned saws into a filter
   that opens on the attack, moderate lip attack, vibrato
   available from the Mod wheel.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;
  const clamp = Piano.util.clamp;

  class TrumpetVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const v = this.velocity;

      this.releaseTime = 0.14;
      this.amp = ctx.createGain();

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.4;
      const bright = clamp(1500 + v * 5200, 1200, 7000);
      filter.frequency.setValueAtTime(clamp(bright * 0.45, 700, 5000), t);
      filter.frequency.exponentialRampToValueAtTime(bright, t + 0.08);
      filter.frequency.exponentialRampToValueAtTime(clamp(bright * 0.7, 600, 5000), t + 0.5);

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 180;

      this.amp.connect(filter);
      filter.connect(hp);
      hp.connect(this.out);
      dsp.asr(this.amp.gain, t, 0.18 * (0.5 + 0.5 * v), 0.05);

      const detunes = [-5, 5];
      for (let i = 0; i < detunes.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = this.frequency;
        const g = ctx.createGain();
        g.gain.value = 0.34;
        osc.connect(g);
        g.connect(this.amp);
        this.track(osc, detunes[i]);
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
    id: 'trumpet',
    name: 'Trumpet',
    category: 'Brass',
    description: 'Bright brass voice with a lip-attack filter sweep.',
    createVoice(info) {
      return new TrumpetVoice(info);
    }
  });
})(window);
