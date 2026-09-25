/* ============================================================
   ChankArts Piano — App bootstrap
   Loading sequence, module wiring and global error handling.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const util = Piano.util;
  const bus = Piano.bus;
  const store = Piano.store;
  const engine = Piano.audio;
  const $ = util.$;

  const boot = {
    el: null,
    status: null,
    fill: null,
    bar: null,
    error: null,
    enter: null
  };

  /* ---------- Boot / loading screen ---------- */

  function setProgress(percent, message) {
    if (boot.fill) {
      boot.fill.style.width = percent + '%';
      if (boot.bar) boot.bar.setAttribute('aria-valuenow', String(Math.round(percent)));
    }
    if (message && boot.status) boot.status.textContent = message;
  }

  function showError(message) {
    if (boot.error) {
      boot.error.textContent = message;
      boot.error.hidden = false;
    }
    if (boot.status) boot.status.textContent = 'Instrument unavailable';
    if (boot.enter) boot.enter.disabled = true;
  }

  function hideBoot() {
    if (!boot.el) return;
    boot.el.classList.add('boot--done');
    document.body.classList.add('is-playing');
    setTimeout(() => {
      boot.el.hidden = true;
    }, 420);
  }

  function runLoadingSequence() {
    const steps = [
      [18, 'Preparing your instrument...'],
      [46, 'Loading Piano...'],
      [72, 'Building the keyboard...'],
      [92, 'Warming up the audio engine...'],
      [100, 'Ready to play']
    ];
    let i = 0;
    const next = () => {
      if (i >= steps.length) {
        if (boot.enter) {
          boot.enter.disabled = false;
          boot.enter.focus();
        }
        return;
      }
      setProgress(steps[i][0], steps[i][1]);
      i++;
      setTimeout(next, i === steps.length ? 180 : 140);
    };
    next();
  }

  function bindEnter() {
    if (!boot.enter) return;
    boot.enter.addEventListener('click', () => {
      if (boot.enter.disabled) return;
      boot.enter.disabled = true;
      setProgress(100, 'Starting audio...');
      engine.init().then((ok) => {
        if (!ok) {
          boot.enter.disabled = false;
          showError(
            engine.supported
              ? 'Audio could not start. Click Enter Piano again, or check your browser audio settings.'
              : 'Web Audio is not supported by this browser. ChankArts Piano needs a modern browser to play.'
          );
          return;
        }
        setProgress(100, 'Playing');
        hideBoot();
        resumeOnGesture();
      });
    });
  }

  /* Safety net: some browsers suspend the context after start. */
  function resumeOnGesture() {
    const resume = () => {
      if (engine.ctx && engine.ctx.state !== 'running') {
        engine.ctx.resume().catch(() => {});
      }
    };
    document.addEventListener('pointerdown', resume, { passive: true });
    document.addEventListener('keydown', resume, { passive: true });
    bus.on('audioState', (state) => {
      if (state === 'interrupted' || state === 'suspended') {
        util.toast('Audio paused — tap anywhere to resume', 'warn');
      }
    });
  }

  /* ---------- Store → engine / theme ---------- */

  function applySetting(key, value) {
    switch (key) {
      case 'volume':
        engine.setVolume(value);
        break;
      case 'reverb':
        engine.setReverb(value);
        break;
      case 'polyphony':
        engine.setPolyphony(value);
        break;
      case 'instrument':
        engine.setInstrument(value);
        break;
      case 'theme':
        document.body.classList.toggle('theme-classic', value === 'classic');
        document.body.classList.toggle('theme-studio', value !== 'classic');
        break;
      case 'compact':
        document.body.classList.toggle('is-compact', !!value);
        break;
      default:
        break;
    }
  }

  function bindStore() {
    store.subscribe((key, value) => applySetting(key, value));
    Object.keys(store.all()).forEach((key) => applySetting(key, store.get(key)));
  }

  /* ---------- Global error handling ---------- */

  function bindErrors() {
    window.addEventListener('error', (event) => {
      console.error('[ChankArts Piano] runtime error', event.error || event.message);
      if (boot.el && !boot.el.hidden) {
        showError('Something went wrong while preparing the instrument. Reload the page to try again.');
      } else {
        util.toast('Unexpected error — the piano is still running', 'error');
      }
    });
    window.addEventListener('unhandledrejection', (event) => {
      console.error('[ChankArts Piano] unhandled promise', event.reason);
    });
  }

  /* Mouse-activated buttons release focus so Space stays the sustain pedal. */
  function bindFocusPolicy() {
    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      if (event.detail === 0) return; /* keyboard activation keeps focus */
      const button = target.closest('button');
      if (button && button.blur) button.blur();
    }, true);
  }

  /* ---------- Start ---------- */

  function start() {
    boot.el = $('#boot');
    boot.status = $('#bootStatus');
    boot.fill = $('#bootFill');
    boot.bar = $('#bootBar');
    boot.error = $('#bootError');
    boot.enter = $('#enterBtn');

    bindErrors();

    const supported = !!(global.AudioContext || global.webkitAudioContext);
    if (!supported) {
      setProgress(100, 'Checking your browser...');
      showError(
        'Web Audio is not supported by this browser. ChankArts Piano needs a modern browser — try Chrome, Edge, Safari or Firefox.'
      );
      return;
    }

    store.restore();

    try {
      Piano.input.init();
      Piano.Keyboard.init();
      Piano.ComputerKeyboard.init();
      Piano.InstrumentSelector.init();
      Piano.Controls.init();
      Piano.Settings.init();
      Piano.Recorder.init();
      Piano.MidiInput.init();
    } catch (err) {
      console.error('[ChankArts Piano] module init failed', err);
      showError('The piano could not start. Reload the page to try again.');
      return;
    }

    bindStore();
    bindFocusPolicy();
    bindEnter();
    runLoadingSequence();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window);
