// ChankArts Piano — keyboard geometry QA (multi-viewport)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9336;
const URL = 'http://localhost:8123/Piano/';
const profile = mkdtempSync(join(tmpdir(), 'piano-geo-'));

const VIEWPORTS = [
  { name: 'desktop 1280', w: 1280, h: 800, scroll: false },
  { name: 'desktop 1366', w: 1366, h: 768, scroll: false },
  { name: 'desktop 1440', w: 1440, h: 900, scroll: false },
  { name: 'desktop 1600', w: 1600, h: 900, scroll: false },
  { name: 'desktop 1920', w: 1920, h: 1080, scroll: false },
  { name: 'laptop 1024', w: 1024, h: 768, scroll: false },
  { name: 'tablet 820', w: 820, h: 1180, scroll: null },
  { name: 'tablet 768', w: 768, h: 1024, scroll: null },
  { name: 'mobile portrait 390', w: 390, h: 844, scroll: true },
  { name: 'mobile portrait 360', w: 360, h: 740, scroll: true },
  { name: 'mobile landscape 844', w: 844, h: 390, scroll: null },
  { name: 'mobile landscape 667', w: 667, h: 375, scroll: true }
];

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

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

const MEASURE = `(() => {
  const vp = document.getElementById('kbdViewport');
  if (!vp) return { error: 'no viewport' };
  const shell = vp.parentElement;
  const keys = Array.from(document.querySelectorAll('#kbdKeys .key'));
  const whiteEls = keys.filter((k) => k.classList.contains('key--w'));
  const blackEls = keys.filter((k) => k.classList.contains('key--b'));
  const vr = vp.getBoundingClientRect();
  const whites = whiteEls.map((k) => k.getBoundingClientRect());
  const widths = whites.map((r) => r.width);

  let maxGap = 0;
  for (let i = 1; i < whites.length; i++) {
    maxGap = Math.max(maxGap, Math.abs(whites[i].left - whites[i - 1].right));
  }

  let maxBoundaryErr = 0;
  let maxOverlap = 0;
  const blackRects = [];
  blackEls.forEach((el) => {
    const r = el.getBoundingClientRect();
    blackRects.push(r);
    const i = parseInt(el.style.getPropertyValue('--i'), 10);
    const expected = whites[i] ? whites[i].left : null;
    if (expected !== null) maxBoundaryErr = Math.max(maxBoundaryErr, Math.abs(r.left + r.width / 2 - expected));
  });
  blackRects.sort((a, b) => a.left - b.left);
  for (let i = 1; i < blackRects.length; i++) {
    maxOverlap = Math.max(maxOverlap, blackRects[i - 1].right - blackRects[i].left);
  }

  const sumW = widths.reduce((s, x) => s + x, 0);
  const kw = widths.length ? Math.min(...widths) : 0;
  const kwVar = getComputedStyle(document.getElementById('kbdKeys')).getPropertyValue('--kw').trim();

  return {
    whiteCount: whites.length,
    blackCount: blackEls.length,
    vpW: vr.width,
    firstL: whites.length ? whites[0].left - vr.left : -1,
    lastR: whites.length ? whites[whites.length - 1].right - vr.left : -1,
    sumW,
    minKw: kw,
    maxKw: widths.length ? Math.max(...widths) : 0,
    kwVar,
    kwSpread: widths.length ? Math.max(...widths) - Math.min(...widths) : -1,
    deadSpace: whites.length ? vp.getBoundingClientRect().width - (whites[whites.length - 1].right - whites[0].left) : -1,
    maxGap,
    maxBoundaryErr,
    maxOverlap,
    scrollW: vp.scrollWidth,
    clientW: vp.clientWidth,
    scrollable: shell.classList.contains('kbd--scrollable')
  };
})()`;

let failures = 0;
function check(vpName, label, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL';
  if (!ok) failures++;
  console.log(`  [${mark}] ${vpName} — ${label}${detail !== undefined ? ' (' + detail + ')' : ''}`);
}

async function main() {
  for (let i = 0; i < 60; i++) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (res.ok) break; } catch {}
    await sleep(250);
  }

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
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL });
  await sleep(2200);
  await evaluate(`document.getElementById('enterBtn').click()`);
  await sleep(700);
  /* layer 2: mute the engine's master stage (test-only; this test never
     triggers notes, the mute just keeps the policy uniform) */
  await evaluate(`(() => {
    const a = window.ChankArts.Piano.audio;
    if (a && a.ctx && a.master) { a.setVolume(0); a.master.gain.value = 0; }
    return true;
  })()`);

  for (const v of VIEWPORTS) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: v.w, height: v.h, deviceScaleFactor: 1,
      mobile: v.w < 700 && v.h > v.w ? true : false,
      screenOrientation: v.h > v.w ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 }
    });
    await sleep(500);
    const m = await evaluate(MEASURE);
    const tag = v.name;

    if (m.error) { check(tag, 'measure', false, m.error); continue; }

    check(tag, '36 keys (21 white + 15 black)',
      m.whiteCount === 21 && m.blackCount === 15, `${m.whiteCount}+${m.blackCount}`);
    check(tag, 'white keys uniform width', m.kwSpread <= 0.6, `spread=${m.kwSpread.toFixed(2)}px kw=${m.minKw.toFixed(2)}`);
    check(tag, 'white keys contiguous (no gaps)', m.maxGap <= 0.6, `maxGap=${m.maxGap.toFixed(2)}px`);
    check(tag, 'black keys on white boundaries', m.maxBoundaryErr <= 1.2, `err=${m.maxBoundaryErr.toFixed(2)}px`);
    check(tag, 'no black-key overlap', m.maxOverlap <= 0, `overlap=${m.maxOverlap.toFixed(2)}px`);

    const reallyScrollable = m.scrollW > m.clientW + 4;
    check(tag, 'scroll state matches content', m.scrollable === reallyScrollable,
      `flag=${m.scrollable} content=${reallyScrollable}`);

    if (v.scroll === false) {
      check(tag, 'fills container, no dead space', Math.abs(m.deadSpace) <= 2, `dead=${m.deadSpace.toFixed(2)}px`);
      check(tag, 'keys start at left edge', Math.abs(m.firstL) <= 2, `firstL=${m.firstL.toFixed(2)}`);
      check(tag, 'keys end at right edge', Math.abs(m.lastR - m.vpW) <= 2, `lastR=${m.lastR.toFixed(2)} of ${m.vpW.toFixed(2)}`);
      check(tag, 'no horizontal scroll', !m.scrollable, `scrollW=${m.scrollW} clientW=${m.clientW}`);
      check(tag, 'kw = width/21', Math.abs(m.minKw - m.vpW / 21) <= 1, `kw=${m.minKw.toFixed(2)} expected=${(m.vpW / 21).toFixed(2)}`);
    }
    if (v.scroll === true) {
      check(tag, 'intentional horizontal scroll preserved', m.scrollable, `scrollW=${m.scrollW} clientW=${m.clientW}`);
      check(tag, 'keys start at left edge', Math.abs(m.firstL) <= 2, `firstL=${m.firstL.toFixed(2)}`);
      check(tag, 'kw >= breakpoint minimum', m.minKw >= 33.9, `kw=${m.minKw.toFixed(2)}`);
    }
    console.log(`      ${tag}: kwVar=${m.kwVar} vp=${m.vpW.toFixed(1)} sum=${m.sumW.toFixed(1)}`);
  }

  console.log(failures === 0 ? '\nGEOMETRY QA: ALL PASS' : `\nGEOMETRY QA: ${failures} FAILURES`);
  cleanup(failures === 0 ? 0 : 1);
}

main().catch((err) => { console.error(err); cleanup(1); });
