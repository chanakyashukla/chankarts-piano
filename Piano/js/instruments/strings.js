/* ============================================================
   ChankArts Piano — Strings
   Three detuned saws through a gentle low-pass, slow bow
   attack, long release. Modulation wheel adds vibrato.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;
  const clamp = Piano.util.clamp;

  const DETUNES = [-9, 0, 9];

  class StringsVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const v = this.velocity;

      this.releaseTime = 0.45;
      this.amp = ctx.createGain();

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = clamp(900 + v * 3600, 600, 8000);
      filter.Q.value = 0.6;

      this.amp.connect(filter);
      filter.connect(this.out);

      const attack = 0.14;
      dsp.asr(this.amp.gain, t, 0.16 * (0.45 + 0.55 * v), attack);

      for (let i = 0; i < DETUNES.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = this.frequency;
        const g = ctx.createGain();
        g.gain.value = 0.4;
        osc.connect(g);
        g.connect(this.amp);
        this.track(osc, DETUNES[i]);
        this.vibrate(osc);
        osc.start(t);
      }

      this.naturalEnd = 0; /* sustains while the key is held */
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
    id: 'strings',
    name: 'Strings',
    category: 'Strings',
    description: 'Bowed ensemble strings — slow attack, long release, vibrato via the Mod wheel.',
    createVoice(info) {
      return new StringsVoice(info);
    }
  });
})(window);
