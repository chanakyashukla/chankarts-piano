/* ============================================================
   ChankArts Piano — MIDI input
   Turns raw MIDI messages into the same note events used by
   the mouse, touch and computer keyboard. One engine, one
   code path.

     NOTE ON / NOTE OFF (with velocity)
     CC 64  sustain pedal
     CC 1   modulation wheel
     pitch bend
     channel filter
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const bus = Piano.bus;
  const store = Piano.store;
  const input = Piano.input;

  const bound = new Map(); /* inputId → handler */

  function channelAllowed(statusChannel) {
    const filter = store.get('midiChannel');
    if (!filter || filter === 'omni') return true;
    return String(parseInt(filter, 10)) === String(statusChannel);
  }

  function detachAll() {
    bound.forEach((handler, id) => {
      const port = Piano.Midi.access ? Piano.Midi.access.inputs.get(id) : null;
      if (port) {
        port.onmidimessage = null;
      }
    });
    bound.clear();
  }

  function attach(inputPort) {
    if (!inputPort || bound.has(inputPort.id)) return;
    const handler = (event) => handleMessage(event, inputPort);
    inputPort.onmidimessage = handler;
    bound.set(inputPort.id, handler);
  }

  function handleMessage(event, inputPort) {
    const data = event.data;
    if (!data || data.length < 1) return;
    const status = data[0];
    if (status >= 0xf0) return; /* system messages ignored */

    const type = status & 0xf0;
    const channel = status & 0x0f;
    if (!channelAllowed(channel)) return;

    const source = 'midi:' + (inputPort.id || 'in') + ':' + channel;

    switch (type) {
      case 0x90: {
        const note = data[1];
        const velocity = data[2];
        if (velocity > 0) {
          input.noteOn({ note, velocity, source });
          bus.emit('midiActivity', { kind: 'note', note, velocity });
        } else {
          input.noteOff({ note, source });
        }
        break;
      }
      case 0x80: {
        input.noteOff({ note: data[1], source });
        break;
      }
      case 0xb0: {
        const cc = data[1];
        const value = data[2];
        if (cc === 64) {
          input.setSustain(value >= 64, 'pedal');
          bus.emit('midiActivity', { kind: 'sustain', on: value >= 64 });
        } else if (cc === 1) {
          input.setModulation((value / 127) * 100);
          bus.emit('midiActivity', { kind: 'mod', value });
        } else if (cc === 123 || cc === 120) {
          /* all notes off / all sound off */
          input.allNotesOff();
        }
        break;
      }
      case 0xe0: {
        const raw = (data[2] << 7) | data[1];
        const normalized = (raw - 8192) / 8192;
        /* ±2 semitones, matching the on-screen pitch slider */
        input.setPitch(normalized * 100);
        bus.emit('midiActivity', { kind: 'bend', value: normalized });
        break;
      }
      default:
        break;
    }
  }

  function syncAttachments() {
    const midi = Piano.Midi;
    if (!midi.enabled || !midi.access) {
      detachAll();
      return;
    }
    detachAll();
    if (!midi.selectedId) return;
    const port = midi.access.inputs.get(midi.selectedId);
    if (port) attach(port);
  }

  const midiInput = {
    init() {
      bus.on('midiDevice', syncAttachments);
      bus.on('midiReady', syncAttachments);
      /* keep the on-screen pitch / mod controls in sync with hardware */
      bus.on('store', (change) => {
        if (change.key === 'midiChannel') syncAttachments();
      });
    }
  };

  Piano.MidiInput = midiInput;
})(window);
