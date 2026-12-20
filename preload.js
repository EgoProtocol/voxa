'use strict';
// Runs sandboxed. Exposes a small, fixed API to the page. No file system, no shell.
const { contextBridge, ipcRenderer } = require('electron');
// Strip Electron's "Error invoking remote method" prefix so users see the real message.
const call = async (ch, ...a) => {
  try { return await ipcRenderer.invoke('voxa:' + ch, ...a); }
  catch (e) { throw new Error(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
};

const listeners = new Set();
ipcRenderer.on('voxa:event', (_, ev) => { for (const f of listeners) { try { f(ev); } catch (e) { console.error(e); } } });

contextBridge.exposeInMainWorld('voxa', {
  info: () => call('info'),
  store: { load: () => call('store.load'), save: json => call('store.save', json) },
  secret: { status: () => call('secret.status'), set: key => call('secret.set', key) },
  localCmd: { get: () => call('localCmd.get'), set: cmd => call('localCmd.set', cmd) },
  audioSecs: source => call('audio.secs', source),
  transcribe: opts => call('transcribe', opts),
  chat: opts => call('chat', opts),
  watcher: {
    start: opts => call('watcher.start', opts), stop: () => call('watcher.stop'),
    paste: (text, opts) => call('watcher.paste', text, opts), enter: () => call('watcher.enter')
  },
  overlay: { start: () => call('overlay.start'), state: s => call('overlay.state', s) },
  recorder: { start: () => call('recorder.start'), stop: () => call('recorder.stop') },
  grabSelection: opts => call('selection.grab', opts),
  paste: (text, opts) => call('paste', text, opts),
  notify: text => call('notify', text),
  autostart: { get: () => call('autostart.get'), set: on => call('autostart.set', on) },
  openDataDir: () => call('openDataDir'),
  showWindow: () => call('win.show'),
  onEvent: f => { listeners.add(f); return () => listeners.delete(f); }
});
