/* ============================================================
   ChankArts Piano — Organ
   Tonewheel-style drawbars (harmonic sines), instant attack,
   key click transient, fast mechanical release.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;

  /* Drawbar set: [harmonic multiple, level] */
  const DRAWBARS = [
    [0.5, 0.32],
    [1, 1],
    [1.5, 0.24],
    [2, 0.5],
    [3, 0.22],
    [4, 0.3],
    [6, 0.1]
  ];

  class OrganVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const v = this.velocity;

      this.releaseTime = 0.05;
      this.amp = ctx.createGain();
      this.amp.connect(this.out);
      dsp.asr(this.amp.gain, t, 0.2 * (0.5 + 0.5 * v), 0.004);

      for (let i = 0; i < DRAWBARS.length; i++) {
        const freq = this.frequency * DRAWBARS[i][0];
        if (freq > 14000) continue;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.value = DRAWBARS[i][1] * 0.22;
        osc.connect(g);
        g.connect(this.amp);
        this.track(osc);
        osc.start(t);
      }

      /* Key click */
      const noise = ctx.createBufferSource();
      noise.buffer = dsp.noiseBuffer(ctx, 1);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const ng = ctx.createGain();
      noise.connect(hp);
      hp.connect(ng);
      ng.connect(this.out);
      dsp.hit(ng.gain, t, 0.05 * v, 0.001, 0.02);
      this.track(noise);
      noise.start(t);

      this.naturalEnd = 0;
    }

    release(when) {
      if (this.released || this.dead) return;
      this.released = true;
      const t = Math.max(when, this.ctx.currentTime);
      dsp.releaseTo(this.amp.gain, t, this.releaseTime);
      this.scheduleDispose(t + this.releaseTime + 0.08);
    }
  }

  Piano.InstrumentEngine.register({
    id: 'organ',
    name: 'Organ',
    category: 'Keys',
    description: 'Tonewheel organ — drawbar harmonics with a clicky key action.',
    createVoice(info) {
      return new OrganVoice(info);
    }
  });
})(window);
