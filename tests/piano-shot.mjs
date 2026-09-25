// ChankArts Piano — screenshot helper
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9334;
const URL = 'http://localhost:8123/Piano/';
const profile = mkdtempSync(join(tmpdir(), 'piano-shot-'));
const OUT = process.argv[2] || '/tmp/piano-desktop.png';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio', // layer 1: browser-level output mute — tests are always silent
  'about:blank'
], { stdio: 'ignore' });

let nextId = 0;
const pending = new Map();
let ws;

function cleanup(code) {
  try { chrome.kill('SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(code);
}

function send(method, params = {}) {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression, awaitPromise = false) {
  const r = await send('Runtime.evaluate', { expression, returnByView: false, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}

async function main() {
  for (let i = 0; i < 60; i++) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (res.ok) break; } catch {}
    await sleep(250);
  }

  const width = Number(process.argv[3] || 1440);
  const height = Number(process.argv[4] || 900);

  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(URL)}`, { method: 'PUT' }).then((r) => r.json());
  ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    }
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });

  await send('Page.navigate', { url: URL });
  await sleep(2200);

  await evaluate(`document.getElementById('enterBtn').click()`);
  await sleep(900);

  await evaluate(`(() => {
    const P = window.ChankArts.Piano;
    /* layer 2: mute the engine's master stage — screenshots keep the
       key highlights, but no sound may leave the machine */
    P.audio.setVolume(0);
    P.audio.master.gain.value = 0;
    P.store.set('labels', 'notes');
    document.getElementById('scaleRoot').value = '0';
    document.getElementById('scaleRoot').dispatchEvent(new Event('change'));
    [60, 64, 67].forEach((n) => P.input.noteOn({ note: n, velocity: 110, source: 'shot' }));
    P.input.noteOn({ note: 71, velocity: 100, source: 'shot' });
    document.getElementById('sustainBtn').click();
  })()`);
  await sleep(400);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('saved ' + OUT);

  cleanup(0);
}

main().catch((err) => { console.error(err); cleanup(1); });
