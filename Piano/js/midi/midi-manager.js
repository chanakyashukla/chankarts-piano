/* ============================================================
   ChankArts Piano — MIDI manager
   Web MIDI access, device discovery and selection.

   Permission is requested ONLY when the user explicitly opens
   or enables MIDI — never on page load.
   ============================================================ */

(function (global) {
  'use strict';

  const Piano = global.ChankArts.Piano;
  const bus = Piano.bus;

  const midi = {
    supported: false,
    enabled: false,
    denied: false,
    access: null,
    inputs: [],
    selectedId: '',
    status: 'idle'
  };

  Piano.Midi = midi;

  function emitStatus(extra) {
    const payload = Object.assign(
      {
        status: midi.status,
        supported: midi.supported,
        enabled: midi.enabled,
        denied: midi.denied,
        devices: midi.inputs.slice(),
        selectedId: midi.selectedId
      },
      extra || {}
    );
    bus.emit('midiStatus', payload);
  }

  function deviceList() {
    if (!midi.access) return [];
    const list = [];
    midi.access.inputs.forEach((input) => {
      list.push({
        id: input.id,
        name: input.name || 'MIDI input',
        manufacturer: input.manufacturer || '',
        state: input.state
      });
    });
    return list;
  }

  midi.supported = !!(
    global.navigator && global.navigator.requestMIDIAccess
  );

  /** Ask for MIDI permission (user gesture required). */
  midi.enable = function () {
    if (!midi.supported) {
      midi.status = 'unsupported';
      emitStatus();
      return Promise.resolve(false);
    }
    if (midi.access) {
      midi.enabled = true;
      midi.status = midi.inputs.length ? 'connected' : 'empty';
      emitStatus();
      return Promise.resolve(true);
    }

    midi.status = 'requesting';
    emitStatus();

    return global.navigator
      .requestMIDIAccess({ sysex: false })
      .then((access) => {
        midi.access = access;
        midi.enabled = true;
        midi.denied = false;
        access.onstatechange = onStateChange;
        refresh();
        if (midi.inputs.length && !midi.selectedId) {
          select(midi.inputs[0].id, true);
        }
        midi.status = midi.inputs.length ? 'connected' : 'empty';
        emitStatus();
        bus.emit('midiReady', access);
        return true;
      })
      .catch(() => {
        midi.denied = true;
        midi.enabled = false;
        midi.status = 'denied';
        emitStatus({ message: 'MIDI permission was denied by the browser.' });
        return false;
      });
  };

  function refresh() {
    midi.inputs = deviceList();
    if (midi.selectedId && !midi.inputs.some((d) => d.id === midi.selectedId)) {
      midi.selectedId = '';
    }
  }

  function onStateChange() {
    refresh();
    if (!midi.inputs.length) {
      midi.status = midi.enabled ? 'empty' : 'idle';
    } else if (!midi.selectedId) {
      select(midi.inputs[0].id, true);
      midi.status = 'connected';
    } else {
      midi.status = 'connected';
    }
    emitStatus();
  }

  function select(id, silent) {
    midi.selectedId = id || '';
    bus.emit('midiDevice', midi.selectedId);
    if (!silent) emitStatus();
  }

  midi.selectDevice = function (id) {
    select(id, false);
    if (midi.selectedId) {
      midi.status = 'connected';
      emitStatus();
    } else {
      midi.status = midi.enabled ? 'empty' : 'idle';
      emitStatus();
    }
  };

  /** The currently selected MIDIInput (or null). */
  midi.currentInput = function () {
    if (!midi.access || !midi.selectedId) return null;
    return midi.access.inputs.get(midi.selectedId) || null;
  };

  midi.isActive = function (id) {
    if (!midi.enabled) return false;
    if (!midi.selectedId) return false;
    return midi.selectedId === id;
  };

  midi.init = function () {
    if (!midi.supported) {
      midi.status = 'unsupported';
      emitStatus();
      return;
    }
    midi.status = 'idle';
    emitStatus();
  };
})(window);
