ChankArts Piano — Tests
=======================

All tests are dependency-free Node scripts that drive headless
Chrome over the DevTools protocol (they use Chrome's built-in
WebSocket — no npm install, no test framework).

PREREQUISITE
  From the repository root:

      python3 -m http.server 8123

  The app must answer at http://localhost:8123/Piano/

REQUIREMENTS
  - Node.js (ESM .mjs, global WebSocket)
  - Google Chrome at /Applications/Google Chrome.app
    (edit CHROME path at the top of a test on other systems)

RUNNING
  node tests/piano-smoke.mjs     # 38 end-to-end checks:
                                 # boot, audio running, output muted,
                                 # 36-key DOM, polyphony, chords,
                                 # sustain, all 7 instruments,
                                 # octave/transpose, record -> playback
                                 # round trip, panels, pointer +
                                 # computer input, zero console errors
  node tests/piano-geo.mjs       # keyboard geometry QA on 12 viewports
                                 # (1280/1366/1440/1600/1920/1024/
                                 #  820/768/390/360/844L/667L):
                                 # fills width on desktop, scrolls on
                                 # small screens, black keys on white
                                 # boundaries (<=1.2px), no overlap
  node tests/piano-shot.mjs <out.png> [width] [height]
                                 # screenshot helper (default 1440x900)

SILENT BY DESIGN — automated tests must never make sound
  Two independent test-only layers suppress audible output; the Piano's
  own audio functionality is never disabled or changed:
   1. BROWSER LEVEL: Chrome is launched with --mute-audio in every
      test, so its output stream is not audible on the system.
   2. PAGE LEVEL: right after the AudioContext starts, the test
      harness calls the engine's own setVolume(0) and pins the master
      gain to 0. The full graph keeps running — voices are created,
      notes trigger, polyphony/sustain/instruments/record+playback are
      exercised exactly as before; only the final output is silent.
   3. piano-smoke.mjs ASSERTS this state: "output muted for test
      (engine still running)" must show gain === 0 with the context
      still 'running' and ready === true.
  If you add new tests, keep both layers (see the launch args and the
  mute snippet in each file).

NOTES
  - Exit code 0 = all checks passed; 1 = failures.
  - piano-shot.mjs uses fixed CDP port 9334 — never run two
    Chrome-based tests at the same time.
  - Screenshots are artifacts; they are not committed (see
    .gitignore). The convention is writing them to /tmp.
  - Results of the latest run are recorded in dev_notes.txt.
