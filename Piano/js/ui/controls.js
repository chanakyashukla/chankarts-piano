/* ============================================================
   ChankArts Piano — Controls
   Toolbar, status bar, transport and MIDI panel wiring.

   UI only: every action is delegated to the input layer,
   engine, recorder or MIDI manager. No audio code here.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const util = Piano.util;
  const bus = Piano.bus;
  const store = Piano.store;
  const input = Piano.input;
  const engine = Piano.audio;
  const Recorder = Piano.Recorder;
  const Playback = Piano.Playback;
  const Midi = Piano.Midi;
  const $ = util.$;
  const $$ = util.$$;

  /* ---------- Generic [data-setting] bindings ---------- */

  function coerce(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'range' || el.type === 'number') return Number(el.value);
    return el.value;
  }

  function applyToElement(el, value) {
    if (el.type === 'checkbox') {
      if (el.checked !== !!value) el.checked = !!value;
    } else if (el.value !== String(value)) {
      el.value = String(value);
    }
  }

  function bindSettings() {
    const els = $$('[data-setting]');
    els.forEach((el) => {
      const key = el.dataset.setting;
      const eventName = el.type === 'range' || el.type === 'checkbox' ? 'input' : 'change';

      el.addEventListener(eventName, () => {
        store.set(key, coerce(el), { persist: eventName === 'change' });
      });
      if (eventName === 'input') {
        el.addEventListener('change', () => {
          store.set(key, coerce(el));
          store.persistNow(); /* sliders emit many input events — persist once on release */
        });
      }
      applyToElement(el, store.get(key));
    });

    bus.on('store', (change) => {
      els.forEach((el) => {
        if (el.dataset.setting === change.key) applyToElement(el, change.value);
      });
      renderNumericLabels(change.key, change.value);
    });
  }

  function renderNumericLabels(key, value) {
    if (key === 'volume') {
      const el = $('#volumeVal');
      if (el) el.textContent = String(value);
    }
    if (key === 'reverb') {
      const el = $('#reverbVal');
      if (el) el.textContent = String(value);
    }
    if (key === 'labels') {
      const el = $('#labelsBtn');
      if (el) {
        const names = { off: 'Off', notes: 'Notes', solfege: 'Solfege', both: 'Both' };
        el.textContent = 'Labels: ' + (names[value] || 'Off');
      }
    }
    if (key === 'hints' || key === 'computerKeys') renderPills();
  }

  function renderPills() {
    const hints = $('#hintsBtn');
    const keys = $('#computerKeysBtn');
    if (hints) hints.setAttribute('aria-pressed', String(store.get('hints') !== false));
    if (keys) keys.setAttribute('aria-pressed', String(store.get('computerKeys') !== false));
  }

  /* ---------- Octave / transpose ---------- */

  function renderOctaveTranspose() {
    const oct = $('#octaveVal');
    const tr = $('#transposeVal');
    if (oct) oct.textContent = String(input.octave);
    if (tr) {
      const v = input.transpose;
      tr.textContent = v > 0 ? '+' + v : String(v);
      tr.setAttribute(
        'aria-label',
        'Transpose ' + (v === 0 ? 'zero' : (v > 0 ? 'plus ' : 'minus ') + Math.abs(v)) + ' semitones. Activate to reset.'
      );
    }
  }

  function bindSteppers() {
    const down = $('#octaveDown');
    const up = $('#octaveUp');
    const trDown = $('#transposeDown');
    const trUp = $('#transposeUp');
    const trVal = $('#transposeVal');

    if (down) down.addEventListener('click', () => input.adjustOctave(-1));
    if (up) up.addEventListener('click', () => input.adjustOctave(1));
    if (trDown) trDown.addEventListener('click', () => input.adjustTranspose(-1));
    if (trUp) trUp.addEventListener('click', () => input.adjustTranspose(1));
    if (trVal) trVal.addEventListener('click', () => input.setTranspose(0));

    bus.on('inputView', renderOctaveTranspose);
    bus.on('octaveUI', renderOctaveTranspose);
    bus.on('transposeUI', renderOctaveTranspose);
    renderOctaveTranspose();
  }

  /* ---------- Sustain ---------- */

  function bindSustain() {
    const btn = $('#sustainBtn');
    if (!btn) return;
    btn.addEventListener('click', () => input.toggleSustain('button'));
    const render = (on) => {
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('is-on', on);
    };
    render(input.sustainOn);
    bus.on('inputSustain', (e) => render(e.on));
  }

  /* ---------- Pitch / modulation ---------- */

  function bindPitchMod() {
    const pitch = $('#pitchSlider');
    const pitchVal = $('#pitchVal');
    const mod = $('#modSlider');
    const modVal = $('#modVal');

    if (pitch) {
      const show = () => {
        const v = Number(pitch.value);
        if (pitchVal) pitchVal.textContent = (v > 0 ? '+' : '') + v;
      };
      pitch.addEventListener('input', () => {
        input.setPitch(Number(pitch.value));
        show();
      });
      const recentre = () => {
        pitch.value = '0';
        input.setPitch(0);
        show();
      };
      pitch.addEventListener('pointerup', recentre);
      pitch.addEventListener('dblclick', recentre);
      show();
      bus.on('pitch', (semitones) => {
        const cents = Math.round(semiTonesToCents(semitones));
        if (Number(pitch.value) !== cents) pitch.value = String(cents);
        show();
      });
    }

    if (mod) {
      const show = () => {
        if (modVal) modVal.textContent = String(mod.value);
      };
      mod.addEventListener('input', () => {
        input.setModulation(Number(mod.value));
        show();
      });
      show();
      bus.on('modulation', (amount) => {
        const v = Math.round(amount * 100);
        if (Number(mod.value) !== v) mod.value = String(v);
        show();
      });
    }
  }

  function semiTonesToCents(semi) {
    return semi * 50; /* engine bend of 1.0 = 2 semitones = 100 cents */
  }

  /* ---------- Pills (labels / map / computer keys) ---------- */

  function bindPills() {
    const labels = $('#labelsBtn');
    const hints = $('#hintsBtn');
    const keys = $('#computerKeysBtn');
    const order = ['off', 'notes', 'solfege', 'both'];

    if (labels) {
      labels.addEventListener('click', () => {
        const i = order.indexOf(store.get('labels'));
        store.set('labels', order[(i + 1) % order.length]);
        renderNumericLabels('labels', store.get('labels'));
      });
      renderNumericLabels('labels', store.get('labels'));
    }
    if (hints) {
      hints.addEventListener('click', () => store.set('hints', !(store.get('hints') !== false)));
    }
    if (keys) {
      keys.addEventListener('click', () => store.set('computerKeys', !(store.get('computerKeys') !== false)));
    }
    renderPills();
  }

  /* ---------- Note / chord / scale readout ---------- */

  function scaleLabel() {
    const root = $('#scaleRoot');
    const type = $('#scaleType');
    if (!root || root.value === 'off') return '—';
    return util.NOTE_NAMES[parseInt(root.value, 10)] + ' ' + (util.SCALE_NAMES[type ? type.value : 'major'] || '');
  }

  function bindReadout() {
    const noteEl = $('#noteReadout');
    const chordEl = $('#chordReadout');
    if (!noteEl || !chordEl) return;

    const render = (payload) => {
      noteEl.textContent = payload ? payload.note : '—';
      if (payload && payload.count > 0) chordEl.textContent = payload.chord || '—';
      else chordEl.textContent = scaleLabel();
    };
    render(null);
    bus.on('readout', render);

    const root = $('#scaleRoot');
    const type = $('#scaleType');
    const re = () => render(null);
    if (root) root.addEventListener('change', re);
    if (type) type.addEventListener('change', re);
  }

  /* ---------- Transport: record / play / stop / panic ---------- */

  const transport = {
    recDotTimer: 0
  };

  function renderTransport() {
    const recording = Recorder.isRecording();
    const playing = Playback.isPlaying();
    const take = Recorder.take;

    const recBtn = $('#btnRecord');
    const playBtn = $('#btnPlay');
    const stopBtn = $('#btnStop');
    const status = $('#recStatus');
    const dot = $('#recDot');
    const meta = $('#recMeta');

    if (recBtn) {
      recBtn.classList.toggle('is-active', recording);
      recBtn.setAttribute('aria-pressed', String(recording));
    }
    if (playBtn) playBtn.disabled = !take && !playing;
    if (stopBtn) stopBtn.disabled = !recording && !playing;
    if (status) status.textContent = recording ? 'Recording' : playing ? 'Playing' : 'Ready';
    if (dot) dot.classList.toggle('is-live', recording);
    if (meta) {
      if (recording) meta.textContent = 'Capturing events…';
      else if (take) meta.textContent = take.eventCount + ' events · ' + util.formatTime(take.duration);
      else meta.textContent = 'No take yet';
    }
  }

  function stopRecording() {
    const take = Recorder.stop();
    renderTransport();
    if (take) util.toast('Take recorded — ' + take.eventCount + ' events');
  }

  function startRecording() {
    if (Playback.isPlaying()) Playback.stop();
    Recorder.start();
    renderTransport();
  }

  function bindTransport() {
    const recBtn = $('#btnRecord');
    const playBtn = $('#btnPlay');
    const stopBtn = $('#btnStop');
    const panic = $('#panicBtn');
    const time = $('#recTime');

    if (recBtn) {
      recBtn.addEventListener('click', () => {
        if (Recorder.isRecording()) stopRecording();
        else startRecording();
      });
    }
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        if (Playback.isPlaying()) {
          Playback.stop();
          return;
        }
        if (Recorder.isRecording()) stopRecording();
        if (!Recorder.take) {
          util.toast('Record something first', 'warn');
          return;
        }
        Playback.play(Recorder.take);
      });
    }
    if (stopBtn) {
      stopBtn.addEventListener('click', () => {
        if (Playback.isPlaying()) Playback.stop();
        else if (Recorder.isRecording()) stopRecording();
      });
    }
    if (panic) {
      panic.addEventListener('click', () => {
        input.allNotesOff();
        util.toast('All notes off');
      });
    }

    bus.on('recorder', renderTransport);
    bus.on('playback', renderTransport);
    bus.on('takeReady', renderTransport);
    renderTransport();

    /* elapsed / progress clock */
    setInterval(() => {
      if (!time) return;
      if (Recorder.isRecording()) {
        time.textContent = util.formatTime(Recorder.elapsed());
      } else if (Playback.isPlaying()) {
        time.textContent = util.formatTime(Playback.__elapsed || 0);
      }
    }, 200);

    bus.on('playback', (payload) => {
      if (payload && typeof payload.elapsed === 'number') Playback.__elapsed = payload.elapsed;
      if (payload && payload.state === 'idle' && time) {
        time.textContent = '00:00';
        Playback.__elapsed = 0;
      }
    });
  }

  /* ---------- MIDI panel ---------- */

  const MIDI_TEXT = {
    idle: 'No device selected',
    requesting: 'Requesting MIDI permission…',
    connected: 'Connected',
    empty: 'No MIDI devices found',
    denied: 'MIDI permission denied',
    unsupported: 'MIDI is not supported by this browser'
  };

  function deviceName(id, devices) {
    const found = devices.find((d) => d.id === id);
    return found ? found.name : '';
  }

  function renderMidi(payload) {
    const status = $('#midiStatus');
    const dot = $('#midiDot');
    const pip = $('#midiPip');
    const enable = $('#midiEnable');
    const help = $('#midiUnsupported');
    const selects = $$('[data-midi-device]');

    let text = MIDI_TEXT[payload.status] || MIDI_TEXT.idle;
    if (payload.status === 'connected') {
      const name = deviceName(payload.selectedId, payload.devices);
      if (name) text = name + ' — connected';
    }
    if (payload.message) text = payload.message;
    if (status) status.textContent = text;

    const on = payload.status === 'connected';
    if (dot) {
      dot.classList.toggle('is-on', on);
      dot.classList.toggle('is-err', payload.status === 'denied' || payload.status === 'unsupported');
    }
    if (pip) pip.classList.toggle('is-on', on);

    if (help) help.hidden = !(payload.status === 'unsupported' || payload.status === 'denied');

    if (enable) {
      if (payload.status === 'unsupported') {
        enable.textContent = 'MIDI unavailable';
        enable.disabled = true;
      } else if (payload.enabled) {
        enable.textContent = payload.devices.length ? 'MIDI enabled' : 'MIDI enabled — plug in a device';
        enable.disabled = true;
      } else {
        enable.textContent = payload.status === 'denied' ? 'Try again' : 'Enable MIDI';
        enable.disabled = false;
      }
    }

    selects.forEach((sel) => {
      const previous = sel.value;
      sel.innerHTML = '';
      const none = document.createElement('option');
      none.value = '';
      none.textContent = payload.enabled ? 'No device selected' : 'Disabled — press Enable MIDI';
      sel.appendChild(none);
      payload.devices.forEach((device) => {
        const opt = document.createElement('option');
        opt.value = device.id;
        opt.textContent = device.name + (device.state === 'disconnected' ? ' (disconnected)' : '');
        sel.appendChild(opt);
      });
      sel.value = payload.selectedId || '';
      if (sel.value !== previous && previous && sel.value === '') {
        /* selection was lost (device unplugged) */
      }
      sel.disabled = !payload.enabled || !payload.devices.length;
    });
  }

  function bindMidiPanel() {
    const btn = $('#midiBtn');
    const panel = $('#midiPanel');
    const close = $('#midiClose');
    const enable = $('#midiEnable');

    const setOpen = (open) => {
      if (!panel) return;
      panel.hidden = !open;
      if (btn) btn.setAttribute('aria-expanded', String(open));
    };

    if (btn) btn.addEventListener('click', () => setOpen(panel.hidden));
    if (close) close.addEventListener('click', () => setOpen(false));

    if (enable) {
      enable.addEventListener('click', () => {
        Midi.enable().then((ok) => {
          if (ok) util.toast('MIDI enabled');
          else if (!Midi.supported) util.toast('MIDI is not supported by this browser', 'warn');
          else util.toast('MIDI permission denied', 'error');
        });
      });
    }

    $$('[data-midi-device]').forEach((sel) => {
      sel.addEventListener('change', () => Midi.selectDevice(sel.value));
    });

    bus.on('midiStatus', renderMidi);
    bus.on('midiActivity', () => {
      const pip = $('#midiPip');
      if (!pip) return;
      pip.classList.add('is-flash');
      setTimeout(() => pip.classList.remove('is-flash'), 140);
    });

    /* permission is requested only here — never on page load */
    Midi.init();
  }

  /* ---------- Public ---------- */

  const controls = {
    init() {
      bindSettings();
      bindSteppers();
      bindSustain();
      bindPitchMod();
      bindPills();
      bindReadout();
      bindTransport();
      bindMidiPanel();
      renderNumericLabels('volume', store.get('volume'));
      renderNumericLabels('reverb', store.get('reverb'));
      renderNumericLabels('labels', store.get('labels'));
    }
  };

  Piano.Controls = controls;
})(window);
