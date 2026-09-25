ChankArts Piano — audio assets
==============================

This folder is reserved for future sample banks.

The current build synthesizes every instrument in real time with
the Web Audio API (see /js/instruments), so no audio files are
shipped yet.

To add multi-sample playback later:

  1. Drop decoded-ready WAV/OGG files here, e.g.
       assets/audio/piano/C4-forte.wav
  2. Register them in js/audio/sample-manager.js:

       ChankArts.Piano.SampleManager.register('piano', [
         { url: 'assets/audio/piano/C4-forte.wav', note: 60, velocity: 100 },
         ...
       ]);

  3. Teach the piano voice (js/instruments/piano.js) to read
     ChankArts.Piano.SampleManager.get('piano') and fall back to
     the synthesized engine when a note has no sample.

SoundFont (.sf2/.sf3), SFZ and decoded AudioBuffer banks are all
valid future sources — the manager decodes into AudioBuffers, so
the engine and the UI stay unchanged.
