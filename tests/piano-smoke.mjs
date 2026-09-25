// ChankArts Piano — headless smoke test (CDP, no dependencies)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;
const URL = 'http://localhost:8123/Piano/';
const profile = mkdtempSync(join(tmpdir(), 'piano-chrome-'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio', // layer 1: browser-level output mute — tests are always silent
  '--disable-extensions',
  'about:blank'
], { stdio: 'ignore' });

function fatal(msg) {
  console.log('FATAL: ' + msg);
  cleanup(1);
}

function cleanup(code) {
  try { chrome.kill('SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(code);
}

async function waitForEndpoint() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error('Chrome debugging endpoint never came up');
}

let nextId = 0;
const pending = new Map();
const errors = [];

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.addEventListener('open', () => resolve(ws));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push('exception: ' + JSON.stringify(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
      }
      if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (msg.params.type === 'error') errors.push('console.error: ' + text);
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        errors.push('log: ' + msg.params.entry.text);
      }
    });
  });
}

let ws;
function send(method, params = {}, sessionId) {
  const id = ++nextId;
  const payload = { id, method, params };
  if (sessionId) payload.sessionId = sessionId;
  ws.send(JSON.stringify(payload));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression, awaitPromise = false) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise,
    allowUnsafeEvalBlockedByCSP: false
  });
  if (result.exceptionDetails) {
    throw new Error('evaluate failed: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text));
  }
  return result.result.value;
}

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : ''));
}

async function main() {
  await waitForEndpoint();

  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(URL)}`, { method: 'PUT' }).then((r) => r.json());
  ws = await connect(created.webSocketDebuggerUrl);

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');

  await sleep(1800);

  /* 1. DOM built */
  const keyCount = await evaluate(`document.querySelectorAll('#kbdKeys .key').length`);
  check('keyboard DOM (36 keys)', keyCount === 36, keyCount);

  const whiteKeys = await evaluate(`document.querySelectorAll('#kbdKeys .key--w').length`);
  const blackKeys = await evaluate(`document.querySelectorAll('#kbdKeys .key--b').length`);
  check('white/black split (21/15)', whiteKeys === 21 && blackKeys === 15, [whiteKeys, blackKeys]);

  const blackPos = await evaluate(`(() => {
    const k = document.querySelector('#kbdKeys .key--b');
    return k ? k.style.getPropertyValue('--i') : null;
  })()`);
  check('black key position var set', blackPos === '1', blackPos);

  const bootReady = await evaluate(`document.getElementById('enterBtn').disabled === false`);
  check('boot sequence completed', bootReady, bootReady);

  const bootText = await evaluate(`document.getElementById('bootStatus').textContent`);
  check('boot status text', /ready/i.test(bootText), bootText);

  /* 2. Enter the piano (user gesture) */
  await evaluate(`document.getElementById('enterBtn').click()`);
  await sleep(900);

  const audioReady = await evaluate(`window.ChankArts.Piano.audio.ready === true`);
  check('AudioContext running', audioReady, audioReady);

  const ctxState = await evaluate(`window.ChankArts.Piano.audio.ctx && window.ChankArts.Piano.audio.ctx.state`);
  check('ctx state = running', ctxState === 'running', ctxState);

  const bootHidden = await evaluate(`document.getElementById('boot').classList.contains('boot--done')`);
  check('boot overlay dismissed', bootHidden, bootHidden);

  /* 2b. Silent test output — mute the engine's master stage.
     Test-only: the graph, voices and engine keep running; only the
     audible output is silenced (layer 2, on top of --mute-audio). */
  const muted = await evaluate(`(() => {
    const a = window.ChankArts.Piano.audio;
    a.setVolume(0);
    a.master.gain.value = 0;
    return { gain: a.master.gain.value, state: a.ctx.state, ready: a.ready };
  })()`);
  check('output muted for test (engine still running)',
    muted.gain === 0 && muted.state === 'running' && muted.ready === true, muted);

  /* 3. Polyphonic chord via the unified input layer */
  await evaluate(`(() => {
    const i = window.ChankArts.Piano.input;
    [60, 64, 67].forEach((n) => i.noteOn({ note: n, velocity: 100, source: 'test' }));
  })()`);
  await sleep(250);
  const active3 = await evaluate(`window.ChankArts.Piano.audio.getActiveCount()`);
  check('C-E-G polyphony (3 voices)', active3 === 3, active3);

  const activeKeys = await evaluate(`document.querySelectorAll('#kbdKeys .key.is-active').length`);
  check('3 keys highlighted', activeKeys === 3, activeKeys);

  const chordText = await evaluate(`document.getElementById('chordReadout').textContent`);
  check('chord readout = C Major', chordText === 'C Major', chordText);

  /* 4. Note OFF releases voices */
  await evaluate(`(() => {
    const i = window.ChankArts.Piano.input;
    [60, 64, 67].forEach((n) => i.noteOff({ note: n, source: 'test' }));
  })()`);
  await sleep(1400);
  const active0 = await evaluate(`window.ChankArts.Piano.audio.getActiveCount()`);
  check('voices cleaned up after note off', active0 === 0, active0);

  const activeKeys0 = await evaluate(`document.querySelectorAll('#kbdKeys .key.is-active').length`);
  check('highlights cleared', activeKeys0 === 0, activeKeys0);

  /* 5. Sustain pedal holds the voice past note off */
  await evaluate(`(() => {
    const P = window.ChankArts.Piano;
    P.input.setSustain(true, 'button');
    P.input.noteOn({ note: 62, velocity: 100, source: 'test' });
  })()`);
  await sleep(150);
  await evaluate(`window.ChankArts.Piano.input.noteOff({ note: 62, source: 'test' })`);
  await sleep(500);
  const sustained = await evaluate(`window.ChankArts.Piano.audio.getActiveCount()`);
  check('sustain holds note after release', sustained === 1, sustained);
  await evaluate(`window.ChankArts.Piano.input.setSustain(false, 'button')`);
  await sleep(900);
  const afterSustain = await evaluate(`window.ChankArts.Piano.audio.getActiveCount()`);
  check('sustain release ends voice', afterSustain === 0, afterSustain);

  /* 6. Every instrument creates and releases a voice */
  const instruments = ['piano', 'electricPiano', 'strings', 'organ', 'synth', 'marimba', 'trumpet'];
  for (const id of instruments) {
    await evaluate(`window.ChankArts.Piano.store.set('instrument', ${JSON.stringify(id)})`);
    const res = await evaluate(`(() => {
      const P = window.ChankArts.Piano;
      P.input.noteOn({ note: 60, velocity: 110, source: 'itest' });
      const on = P.audio.getActiveCount();
      P.input.noteOff({ note: 60, source: 'itest' });
      return { on, id: P.audio.instrumentId };
    })()`);
    check('instrument ' + id, res.on === 1 && res.id === id, res);
    await sleep(700);
  }
  await sleep(600);
  const afterInstruments = await evaluate(`window.ChankArts.Piano.audio.getActiveCount()`);
  check('all instrument voices released', afterInstruments === 0, afterInstruments);

  /* 7. Octave + transpose controls */
  const oct = await evaluate(`(() => {
    document.getElementById('octaveUp').click();
    return { val: document.getElementById('octaveVal').textContent, octave: window.ChankArts.Piano.input.octave };
  })()`);
  check('octave up (4 → 5)', oct.val === '5' && oct.octave === 5, oct);

  const tr = await evaluate(`(() => {
    document.getElementById('transposeUp').click();
    document.getElementById('transposeUp').click();
    return { val: document.getElementById('transposeVal').textContent, t: window.ChankArts.Piano.input.transpose };
  })()`);
  check('transpose up (+2)', tr.val === '+2' && tr.t === 2, tr);

  const trReset = await evaluate(`(() => { document.getElementById('transposeVal').click(); return window.ChankArts.Piano.input.transpose; })()`);
  check('transpose reset click', trReset === 0, trReset);

  await evaluate(`(() => { document.getElementById('octaveDown').click(); })()`);

  /* 8. Recording + playback round trip */
  const rec = await evaluate(`(() => {
    const P = window.ChankArts.Piano;
    P.Recorder.start();
    P.input.noteOn({ note: 60, velocity: 100, source: 'rtest' });
    P.input.noteOff({ note: 60, source: 'rtest' });
    P.input.noteOn({ note: 64, velocity: 90, source: 'rtest' });
    P.input.noteOff({ note: 64, source: 'rtest' });
    const take = P.Recorder.stop();
    return { count: take ? take.eventCount : 0, duration: take ? take.duration : -1, types: take ? take.events.map(e => e.type) : [] };
  })()`);
  check('recorder captured events', rec.count >= 6, rec);

  const play = await evaluate(`(() => {
    const P = window.ChankArts.Piano;
    const ok = P.Playback.play(P.Recorder.take);
    return { ok, state: P.Playback.state };
  })()`);
  check('playback started', play.ok && play.state === 'playing', play);
  await sleep(1200);
  const playDone = await evaluate(`(() => {
    const P = window.ChankArts.Piano;
    return { state: P.Playback.state, active: P.audio.getActiveCount() };
  })()`);
  check('playback finished + silent', playDone.state === 'idle' && playDone.active === 0, playDone);

  const playBtnEnabled = await evaluate(`document.getElementById('btnPlay').disabled === false`);
  check('PLAY button enabled after recording', playBtnEnabled, playBtnEnabled);

  /* 9. Settings modal + MIDI panel */
  const settings = await evaluate(`(() => {
    document.getElementById('settingsOpen').click();
    const open = !document.getElementById('settingsModal').hidden;
    document.getElementById('settingsClose').click();
    const closed = document.getElementById('settingsModal').hidden;
    return { open, closed };
  })()`);
  check('settings open/close', settings.open && settings.closed, settings);

  const midi = await evaluate(`(() => {
    document.getElementById('midiBtn').click();
    const open = !document.getElementById('midiPanel').hidden;
    const status = document.getElementById('midiStatus').textContent;
    document.getElementById('midiClose').click();
    return { open, status };
  })()`);
  check('MIDI panel toggles', midi.open, midi);

  /* 10. Instrument switch does not reload page / keeps state */
  const keepState = await evaluate(`(() => {
    const P = window.ChankArts.Piano;
    P.store.set('instrument', 'organ');
    return { instrument: P.store.get('instrument'), keys: document.querySelectorAll('#kbdKeys .key').length, octave: P.input.octave };
  })()`);
  check('instrument switch preserves keyboard', keepState.instrument === 'organ' && keepState.keys === 36, keepState);

  /* 11. Pointer press on a real key element */
  const pointer = await evaluate(`(() => {
    const el = document.querySelector('#kbdKeys .key--w');
    const rect = el.getBoundingClientRect();
    const ev = new PointerEvent('pointerdown', { bubbles: true, clientX: rect.x + 5, clientY: rect.y + 10, pointerId: 7, button: 0, pointerType: 'mouse' });
    el.dispatchEvent(ev);
    const active = el.classList.contains('is-active');
    const voices = window.ChankArts.Piano.audio.getActiveCount();
    const up = new PointerEvent('pointerup', { bubbles: true, clientX: rect.x + 5, clientY: rect.y + 10, pointerId: 7, button: 0, pointerType: 'mouse' });
    document.getElementById('kbdViewport').dispatchEvent(up);
    return { active, voices };
  })()`);
  check('pointer press plays a note', pointer.active && pointer.voices === 1, pointer);

  /* 12. Computer keyboard key mapping */
  const kb = await evaluate(`(() => {
    const down = new KeyboardEvent('keydown', { bubbles: true, code: 'KeyA', key: 'a' });
    window.dispatchEvent(down);
    const voices = window.ChankArts.Piano.audio.getActiveCount();
    const up = new KeyboardEvent('keyup', { bubbles: true, code: 'KeyA', key: 'a' });
    window.dispatchEvent(up);
    return { voices };
  })()`);
  check('computer keyboard plays', kb.voices >= 1, kb);

  await sleep(1000);
  const finalActive = await evaluate(`window.ChankArts.Piano.audio.getActiveCount()`);
  check('no stuck voices at end', finalActive === 0, finalActive);

  const realErrors = errors.filter((e) => !/favicon/i.test(e));
  check('no console errors / exceptions', realErrors.length === 0, realErrors.slice(0, 6));

  const failed = checks.filter((c) => !c.ok);
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed');
  cleanup(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  fatal(err.message);
});
