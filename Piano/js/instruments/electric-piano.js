/* ============================================================
   ChankArts Piano — Electric Piano
   FM tine voice (fast-decaying modulator over a sine carrier)
   plus a soft body partial. Bell attack, warm sustain.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const dsp = Piano.dsp;
  const Voice = Piano.Voice;
  const clamp = Piano.util.clamp;

  class ElectricPianoVoice extends Voice {
    constructor(info) {
      super(info.ctx, info.bus, info.note, info.velocity, info.modDepth);
      const ctx = info.ctx;
      const t = info.time || ctx.currentTime;
      const f = this.frequency;
      const v = this.velocity;

      this.releaseTime = clamp(0.5 - f / 6000, 0.15, 0.45);
      this.envGains = [];

      /* --- FM tine --- */
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.value = f;

      const modulator = ctx.createOscillator();
      modulator.type = 'sine';
      modulator.frequency.value = f * 14;

      const modIndex = ctx.createGain();
      const peakIndex = f * (1.5 + 5 * v);
      dsp.hit(modIndex.gain, t, peakIndex, 0.004, 0.16);
      modulator.connect(modIndex);
      modIndex.connect(carrier.frequency);

      const tineGain = ctx.createGain();
      carrier.connect(tineGain);
      tineGain.connect(this.out);
      const tineDecay = 2.6 / (Math.sqrt(f) * 0.08 + 1);
      dsp.hit(tineGain.gain, t, 0.3 * (0.45 + 0.55 * v), 0.004, tineDecay);
      this.envGains.push(tineGain);

      this.track(carrier);
      this.track(modulator);
      carrier.start(t);
      modulator.start(t);

      /* --- Soft body --- */
      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.value = f * 2;
      const bodyGain = ctx.createGain();
      body.connect(bodyGain);
      bodyGain.connect(this.out);
      dsp.hit(bodyGain.gain, t, 0.09 * v, 0.006, tineDecay * 0.55);
      this.envGains.push(bodyGain);
      this.track(body);
      body.start(t);

      this.naturalEnd = t + tineDecay + 0.3;
    }

    release(when) {
      if (this.released || this.dead) return;
      this.released = true;
      const t = Math.max(when, this.ctx.currentTime);
      for (let i = 0; i < this.envGains.length; i++) {
        dsp.releaseTo(this.envGains[i].gain, t, this.releaseTime);
      }
      this.scheduleDispose(t + this.releaseTime + 0.12);
    }
  }

  Piano.InstrumentEngine.register({
    id: 'electricPiano',
    name: 'Electric Piano',
    category: 'Keys',
    description: 'FM electric piano — bell tine attack over a warm bell-like body.',
    createVoice(info) {
      return new ElectricPianoVoice(info);
    }
  });
})(window);
