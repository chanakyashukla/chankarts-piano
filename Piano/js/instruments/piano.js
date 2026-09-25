/* ============================================================
   ChankArts Piano — Grand Piano (synthesized)
   Additive partials with slight inharmonicity, velocity-driven
   brightness, hammer transient and a real damper release.
   Architecture allows swapping this for multi-sample playback
   (sample-manager.js) without touching the engine or the UI.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;
  const clamp = Piano.util.clamp;

  const WEIGHTS = [1, 0.6, 0.35, 0.22, 0.14, 0.09, 0.06, 0.04];
  const INHARMONICITY = 0.0006;

  class GrandPianoVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const f = this.frequency;
      const v = this.velocity;

      this.partialGains = [];
      this.releaseTime = clamp(0.55 - f / 5000, 0.1, 0.45);

      /* Lower notes ring much longer than high notes. */
      const baseDecay = 17 / (Math.sqrt(f) * 0.26 + 1);
      const count = f > 900 ? 4 : f > 450 ? 5 : f > 200 ? 6 : 7;

      let naturalEnd = 0;

      for (let n = 1; n <= count; n++) {
        const freq = f * n * Math.sqrt(1 + INHARMONICITY * n * n);
        if (freq > 15000) break;

        const bright = Math.pow(v, 0.35 + n * 0.22);
        const amp = WEIGHTS[n - 1] * 0.26 * (0.4 + 0.6 * v) * (0.45 + 0.55 * bright);

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;

        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(this.out);

        const decay = baseDecay / (1 + (n - 1) * 0.65);
        naturalEnd = Math.max(naturalEnd, dsp.hit(gain.gain, t, amp, 0.003, decay));

        this.track(osc);
        osc.start(t);
        this.partialGains.push(gain);
      }

      /* Hammer / key noise transient */
      const noise = ctx.createBufferSource();
      noise.buffer = dsp.noiseBuffer(ctx, 1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(f * 3, 300, 6000);
      bp.Q.value = 0.9;
      const ng = ctx.createGain();
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.out);
      dsp.hit(ng.gain, t, 0.05 * (0.4 + 0.6 * v), 0.002, 0.035);
      this.track(noise);
      noise.start(t);
      this.partialGains.push(ng);

      this.naturalEnd = naturalEnd;
    }

    release(when) {
      if (this.released || this.dead) return;
      this.released = true;
      const t = Math.max(when, this.ctx.currentTime);
      for (let i = 0; i < this.partialGains.length; i++) {
        dsp.releaseTo(this.partialGains[i].gain, t, this.releaseTime);
      }
      this.scheduleDispose(t + this.releaseTime + 0.12);
    }
  }

  Piano.InstrumentEngine.register({
    id: 'piano',
    name: 'Grand Piano',
    category: 'Piano',
    description: 'Concert grand tone with velocity-sensitive brightness and true damper release.',
    createVoice(info) {
      return new GrandPianoVoice(info);
    }
  });
})(window);
