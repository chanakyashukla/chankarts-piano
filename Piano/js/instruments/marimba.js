/* ============================================================
   ChankArts Piano — Marimba
   Bar modes (1 : 4 : 9.2) with a wooden mallet transient.
   Percussive, fast natural decay, short dampened release.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;
  const clamp = Piano.util.clamp;

  const MODES = [
    [1, 1],
    [4, 0.26],
    [9.2, 0.08]
  ];

  class MarimbaVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const f = this.frequency;
      const v = this.velocity;

      this.releaseTime = 0.12;
      this.envGains = [];
      const baseDecay = 9 / (Math.sqrt(f) * 0.4 + 1);
      let naturalEnd = 0;

      for (let i = 0; i < MODES.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f * MODES[i][0];
        if (osc.frequency.value > 15000) break;

        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(this.out);

        const decay = baseDecay / (1 + i * 1.4);
        const amp = MODES[i][1] * 0.34 * (0.45 + 0.55 * v);
        naturalEnd = Math.max(naturalEnd, dsp.hit(gain.gain, t, amp, 0.002, decay));

        this.track(osc);
        osc.start(t);
        this.envGains.push(gain);
      }

      /* Mallet strike */
      const noise = ctx.createBufferSource();
      noise.buffer = dsp.noiseBuffer(ctx, 1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(f * 6, 900, 5000);
      bp.Q.value = 1.2;
      const ng = ctx.createGain();
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.out);
      dsp.hit(ng.gain, t, 0.06 * v, 0.001, 0.03);
      this.track(noise);
      noise.start(t);
      this.envGains.push(ng);

      this.naturalEnd = naturalEnd;
    }

    release(when) {
      if (this.released || this.dead) return;
      this.released = true;
      const t = Math.max(when, this.ctx.currentTime);
      for (let i = 0; i < this.envGains.length; i++) {
        dsp.releaseTo(this.envGains[i].gain, t, this.releaseTime);
      }
      this.scheduleDispose(t + this.releaseTime + 0.1);
    }
  }

  Piano.InstrumentEngine.register({
    id: 'marimba',
    name: 'Marimba',
    category: 'Mallet',
    description: 'Wooden bar mallet voice with fast decay and a bright strike.',
    createVoice(info) {
      return new MarimbaVoice(info);
    }
  });
})(window);
