/* ============================================================
   ChankArts Piano — Sample manager
   Loading layer for decoded AudioBuffer sample banks.

   The current build ships synthesized instruments, so every
   manifest is empty. Adding multi-sample WAV / SFZ / SoundFont
   data later only requires filling a manifest — the audio engine
   and the UI do not change.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;

  /** instrumentId → list of sample files (root note + url) */
  const manifests = {
    piano: [],
    electricPiano: [],
    strings: [],
    organ: [],
    synth: [],
    marimba: [],
    trumpet: []
  };

  /** instrumentId → { note: AudioBuffer } */
  const cache = Object.create(null);

  function hasSamples(id) {
    return Array.isArray(manifests[id]) && manifests[id].length > 0;
  }

  /**
   * Prepare an instrument's samples.
   * Resolves with { mode: 'sampled' | 'synthesized', buffers, progress }.
   */
  function prepare(id, onProgress) {
    const files = manifests[id];
    if (!files || !files.length) {
      if (onProgress) onProgress(1, 0, 0);
      return Promise.resolve({ mode: 'synthesized', buffers: null });
    }
    if (cache[id]) {
      if (onProgress) onProgress(1, files.length, files.length);
      return Promise.resolve({ mode: 'sampled', buffers: cache[id] });
    }

    const ctx = Piano.audio && Piano.audio.ctx ? Piano.audio.ctx : null;
    if (!ctx || !ctx.decodeAudioData) {
      return Promise.resolve({ mode: 'synthesized', buffers: null });
    }

    const bank = Object.create(null);
    let done = 0;
    const jobs = files.map((file) =>
      fetch(file.url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(res.status)))
        .then((raw) => ctx.decodeAudioData(raw))
        .then((buffer) => {
          bank[file.note] = buffer;
          done++;
          if (onProgress) onProgress(done / files.length, done, files.length);
        })
        .catch(() => {
          done++;
          if (onProgress) onProgress(done / files.length, done, files.length);
        })
    );

    return Promise.all(jobs).then(() => {
      cache[id] = bank;
      return { mode: 'sampled', buffers: bank };
    });
  }

  /** Register or replace a manifest (used by future sample packs). */
  function register(id, files) {
    manifests[id] = Array.isArray(files) ? files.slice() : [];
    delete cache[id];
  }

  function get(id) {
    return cache[id] || null;
  }

  Piano.SampleManager = {
    manifests,
    hasSamples,
    prepare,
    register,
    get
  };
})(window);
