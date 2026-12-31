'use strict';
// Voxa main process.
//
// Security model: the window (renderer) is untrusted. It gets a narrow API from
// preload.js and can only ask for specific actions (transcribe, paste, start the
// key watcher...). It can no longer run arbitrary commands or touch arbitrary
// files. Everything that runs code, touches the Groq key or writes to disk lives
// here, and the PowerShell scripts ship with the app instead of being written to
// disk by the window at runtime.
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, nativeImage, dialog, safeStorage, session, Notification } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const { pathToFileURL } = require('url');
const G = require('./lib/guards');

app.enableSandbox();
// Needed on Windows for notifications to show with npm start too (the installer sets the same id).
if (process.platform === 'win32') app.setAppUserModelId('app.voxa.dictation');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let win, tray, quitting = false;
// Started by Windows at login: stay in the tray, ready to dictate, no window.
const startHidden = process.argv.includes('--hidden');
const DATA = path.join(os.homedir(), '.voxa');
const APP_URL = pathToFileURL(path.join(__dirname, 'index.html')).href;
const DEFAULT_LOCAL_CMD = 'whisper-cli -m "%USERPROFILE%\\whisper\\ggml-base.en.bin" -f "{file}" -nt -np';
const GROQ = 'https://api.groq.com/openai/v1';

// Scripts must be read from a real folder: PowerShell can't read inside app.asar.
const script = name => path.join(__dirname, 'scripts', name).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const data = name => path.join(DATA, name);
const isWin = process.platform === 'win32';
const PS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];

function show() { if (!win) return; win.show(); win.focus(); }
function emit(src, type, payload, gen) { if (win && !win.isDestroyed()) win.webContents.send('voxa:event', { src, type, data: payload, gen }); }
const log = m => emit('main', 'log', String(m));

/* ---------- window ---------- */
app.on('second-instance', show);
app.on('web-contents-created', (_, wc) => {
  wc.on('will-navigate', e => e.preventDefault());
  wc.on('will-redirect', e => e.preventDefault());
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.whenReady().then(() => {
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const ses = session.defaultSession;
  // Only the microphone (audio only) and writing to the clipboard from our own page.
  ses.setPermissionRequestHandler((wc, perm, cb, d) => {
    const own = G.sameDoc(d.requestingUrl || wc.getURL(), APP_URL);
    const audioOnly = perm === 'media' && (d.mediaTypes || []).every(t => t === 'audio');
    cb(own && (audioOnly || perm === 'clipboard-sanitized-write'));
  });
  ses.setPermissionCheckHandler((wc, perm, origin, d) =>
    (perm === 'media' && (!d || !d.mediaType || d.mediaType === 'audio')) || perm === 'clipboard-sanitized-write');

  win = new BrowserWindow({
    show: !startHidden, width: 1040, height: 720, minWidth: 380, minHeight: 560, title: 'Voxa', autoHideMenuBar: true,
    icon: path.join(__dirname, 'tray.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: false,
      // The window does the dictation work even when hidden in the tray: don't slow its timers down.
      backgroundThrottling: false
    }
  });
  win.setMenu(null);
  // Re-check the startup entry on every launch: an update can remove it (the old uninstaller runs
  // during updates), and the install folder can change. On by default, can be turned off in Settings.
  try { ensureAutostart(); } catch (e) { log('could not check start with Windows: ' + e.message); }
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('Voxa — hold your talk key to dictate');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Voxa', click: show },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', show);
});

app.on('before-quit', () => { quitting = true; for (const p of [watcher, overlay, recorder]) { try { p && p.kill(); } catch {} } });
app.on('window-all-closed', () => {});

/* ---------- IPC: only our own page may call, every argument is validated ---------- */
function handle(ch, fn) {
  ipcMain.handle('voxa:' + ch, async (e, ...a) => {
    if (!e.senderFrame || !G.sameDoc(e.senderFrame.url, APP_URL)) throw new Error('Blocked: unknown sender');
    return fn(...a);
  });
}

/* ---------- storage ---------- */
function writeAtomic(file, content, mode = 0o600) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, content, { mode });
  fs.renameSync(tmp, file);
}
const readOr = (file, fallback) => { try { return fs.readFileSync(file, 'utf8'); } catch { return fallback; } };

// Groq key: encrypted with the OS keychain (DPAPI on Windows) when available.
const KEY_FILE = data('groq-key.bin');
// A locked or missing keyring must never hang the app: give up after 3 s.
const within = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);
const canEncrypt = () => within(safeStorage.isAsyncEncryptionAvailable(), 3000, false).catch(() => false);
async function saveKey(key) {
  if (!key) { try { fs.rmSync(KEY_FILE, { force: true }); } catch {} return; }
  const enc = await canEncrypt();
  if (!enc) log('warning: OS encryption unavailable, the Groq key is stored unencrypted');
  const stored = enc ? (await safeStorage.encryptStringAsync(key)).toString('base64') : key;
  writeAtomic(KEY_FILE, JSON.stringify({ v: 1, enc, key: stored }));
}
async function loadKey() {
  try {
    const o = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
    if (!o.enc) return o.key;
    const r = await within(safeStorage.decryptStringAsync(Buffer.from(o.key, 'base64')), 3000, null);
    if (!r) return '';
    if (r.shouldReEncrypt) saveKey(r.result).catch(() => {});
    return r.result;
  } catch { return ''; }
}

// Local Whisper command: runs in a shell, so it needs the user's explicit OK in a
// native dialog the window can't fake or click.
const CMD_FILE = data('local-command.json');
function localCmd() {
  try { const o = JSON.parse(fs.readFileSync(CMD_FILE, 'utf8')); if (typeof o.cmd === 'string') return o; } catch {}
  return { cmd: DEFAULT_LOCAL_CMD, approved: true };
}
function setLocalCmd(cmd, approved) { writeAtomic(CMD_FILE, JSON.stringify({ cmd, approved: !!approved })); }
async function approveLocalCmd(cmd) {
  if (cmd === DEFAULT_LOCAL_CMD) return true;
  const r = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Cancel', 'Allow'], defaultId: 0, cancelId: 0, noLink: true,
    title: 'Allow this command?',
    message: 'Voxa will run this command every time you dictate with Local Whisper:',
    detail: cmd + '\n\nOnly allow it if you typed it yourself and trust it.'
  });
  return r.response === 1;
}

// One-time migration: older versions kept the key and the command in voxa-data.json.
async function migrate(o) {
  const c = o && o.cfg; if (!c) return false;
  let changed = false;
  if (typeof c.groqKey === 'string') { if (c.groqKey && !fs.existsSync(KEY_FILE)) await saveKey(c.groqKey.trim()); delete c.groqKey; changed = true; }
  if (typeof c.localCmd === 'string') {
    if (!fs.existsSync(CMD_FILE) && c.localCmd && c.localCmd !== DEFAULT_LOCAL_CMD) setLocalCmd(c.localCmd, false);
    delete c.localCmd; changed = true;
  }
  return changed;
}

handle('info', () => ({ platform: process.platform, dataDir: DATA.replace(/\\/g, '/') }));
handle('store.load', async () => {
  const j = readOr(data('voxa-data.json'), null); if (!j) return null;
  try { const o = JSON.parse(j); if (await migrate(o)) writeAtomic(data('voxa-data.json'), JSON.stringify(o)); return JSON.stringify(o); }
  catch { return null; }
});
handle('store.save', async json => {
  const o = G.parseStore(json);   // throws on bad input
  await migrate(o);
  writeAtomic(data('voxa-data.json'), JSON.stringify(o));
  return true;
});
handle('secret.status', async () => ({ set: !!(await loadKey()), encrypted: await canEncrypt() }));
handle('secret.set', async key => {
  key = String(key || '').trim();
  if (key && !G.isGroqKey(key)) throw new Error('That does not look like a Groq key.');
  await saveKey(key); return { set: !!key };
});
handle('localCmd.get', () => localCmd());
handle('localCmd.set', async cmd => {
  cmd = G.cleanCmd(cmd);
  const cur = localCmd(); if (cmd === cur.cmd && cur.approved) return cur;
  const ok = await approveLocalCmd(cmd);
  if (ok) setLocalCmd(cmd, true);
  return ok ? { cmd, approved: true } : cur;
});
/* ---------- start with Windows ---------- */
// Only for the installed app: with `npm start` the registered program would be the dev Electron binary.
const LOGIN = { args: ['--hidden'], name: 'Voxa' };
function autostartAvailable() { return app.isPackaged && process.platform === 'win32'; }
function setAutostart(on) { app.setLoginItemSettings({ openAtLogin: !!on, ...LOGIN }); }
// The user's choice, kept in the data folder so it survives reinstalls. Missing file = on.
const AUTO_FILE = data('autostart.json');
function autostartWanted() { try { return JSON.parse(fs.readFileSync(AUTO_FILE, 'utf8')).enabled !== false; } catch { return true; } }
function saveAutostartWanted(on) { writeAtomic(AUTO_FILE, JSON.stringify({ enabled: !!on }), 0o644); }
function ensureAutostart() {
  if (!autostartAvailable() || !autostartWanted()) return;
  const s = app.getLoginItemSettings(LOGIN);
  // Turned off in Task Manager > Startup apps: respect it and remember it.
  if (s.openAtLogin && !s.executableWillLaunchAtLogin) { saveAutostartWanted(false); return; }
  setAutostart(true);   // (re)creates the entry, pointing at the current Voxa.exe
}
function autostartState() {
  if (!autostartAvailable()) return { available: false, enabled: false };
  const s = app.getLoginItemSettings(LOGIN);
  // executableWillLaunchAtLogin is false when the user disabled Voxa in Task Manager > Startup apps.
  return { available: true, enabled: !!(s.openAtLogin && s.executableWillLaunchAtLogin) };
}
handle('autostart.get', () => autostartState());
handle('autostart.set', on => {
  if (typeof on !== 'boolean') throw new Error('Invalid value');
  if (!autostartAvailable()) throw new Error('Available in the installed app only.');
  setAutostart(on); saveAutostartWanted(on); return autostartState();
});
handle('notify', text => {
  const body = G.text(text).slice(0, 240);
  if (Notification.isSupported()) new Notification({ title: 'Voxa', body, silent: true }).show();
  return true;
});
handle('openDataDir', async () => { const r = await shell.openPath(DATA); if (r) throw new Error(r); return true; });
handle('win.show', () => { show(); return true; });

/* ---------- transcription & AI (key never leaves this process) ---------- */
async function groqError(r) {
  const t = await r.text().catch(() => '');
  try { return JSON.parse(t).error.message; } catch { return (t || 'Groq HTTP ' + r.status).slice(0, 200); }
}
async function audioBytes(source, bytes) {
  if (source === 'web') { const b = G.wavBytes(bytes); writeAtomic(data('rec.wav'), b); return { buf: b, file: data('rec.wav') }; }
  const file = data(G.audioName(source));
  return { buf: await fs.promises.readFile(file), file };
}
handle('audio.secs', async source => {
  const s = await fs.promises.stat(data(G.audioName(source)));
  return Math.max(0, (s.size - 44) / 32000);
});
handle('transcribe', async (o = {}) => {
  const { buf, file } = await audioBytes(o.source, o.bytes);
  if (o.engine === 'local') {
    const c = localCmd();
    if (!c.approved) { if (!(await approveLocalCmd(c.cmd))) throw new Error('Local command not allowed. Check it in Settings.'); setLocalCmd(c.cmd, true); }
    const r = await run(c.cmd.split('{file}').join(file), 180000);
    if (r.code !== 0 && !r.stdout.trim()) throw new Error((r.stderr || 'Local command failed').slice(0, 200));
    return r.stdout.replace(/\[[\d:.\s\->]+\]/g, '').replace(/\s+/g, ' ').trim();
  }
  const key = await loadKey(); if (!key) throw new Error('Add a Groq key in Settings.');
  const fd = new FormData();
  fd.append('model', 'whisper-large-v3-turbo');
  fd.append('response_format', 'text');
  const lang = G.lang(o.lang); if (lang) fd.append('language', lang);
  const hint = G.hint(o.hint); if (hint) fd.append('prompt', hint);
  fd.append('file', new Blob([buf], { type: 'audio/wav' }), 'audio.wav');
  const r = await fetch(GROQ + '/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(await groqError(r));
  return (await r.text()).trim();
});
handle('chat', async (o = {}) => {
  const key = await loadKey(); if (!key) return null;
  const model = o.big ? 'openai/gpt-oss-120b' : 'openai/gpt-oss-20b';
  const r = await fetch(GROQ + '/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(o.long ? 60000 : 25000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, temperature: 0.2, reasoning_effort: 'low', max_completion_tokens: o.long ? 8000 : 2000, messages: [{ role: 'user', content: G.prompt(o.prompt) }] })
  });
  if (!r.ok) throw new Error(await groqError(r));
  const j = await r.json();
  const t = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!t) throw new Error((j.error && j.error.message) || 'empty reply');
  return t.trim();
});

/* ---------- processes (fixed scripts only) ---------- */
function run(cmd, timeout) {   // only for fixed commands and the user-approved local command
  return new Promise(res => cp.exec(cmd, { timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
    (err, stdout, stderr) => res({ stdout: stdout || '', stderr: stderr || '', code: err ? (typeof err.code === 'number' ? err.code : 1) : 0 })));
}
function runFile(file, args, timeout) {
  return new Promise(res => cp.execFile(file, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
    (err, stdout, stderr) => res({ stdout: stdout || '', stderr: stderr || '', code: err ? (typeof err.code === 'number' ? err.code : 1) : 0 })));
}
function lines(p, src, gen, onLine) {
  let buf = '';
  p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
  p.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) emit(src, 'line', onLine ? onLine(l) : l, gen); } });
  p.stderr.on('data', c => emit(src, 'stderr', c, gen));
  p.on('error', e => emit(src, 'error', e.message, gen));
}

// Key watcher: global hook for the talk key, records while held, pastes on request.
let watcher = null, wGen = 0;
handle('watcher.start', (o = {}) => {
  const keys = G.vkList(o.keys), mic = G.mic(o.mic);   // validate first, on every platform
  if (!isWin) return false;
  if (watcher) { const w = watcher; watcher = null; try { w.kill(); } catch {} }
  const p = cp.spawn('powershell', [...PS, '-File', script('hold.ps1'), '-Keys', keys.join(','), '-Out', data('hold.wav'),
    '-Flag', data('state.flag'), '-Mic', mic, '-Lock', o.lock === false ? '0' : '1'], { windowsHide: true });
  const gen = ++wGen;
  // Each saved recording gets its own file, so one still waiting in the queue is never overwritten.
  let slot = 0;
  const onLine = l => {
    if (l !== 'SAVED') return l;
    const s = 'hold-' + (slot++ % 4);
    try { fs.renameSync(data('hold.wav'), data(s + '.wav')); return 'SAVED ' + s; } catch { return 'SAVED hold'; }
  };
  watcher = p; lines(p, 'watcher', gen, onLine);
  p.on('exit', c => { if (watcher === p) { watcher = null; emit('watcher', 'exit', c, gen); } });
  return gen;
});
handle('watcher.stop', () => { if (watcher) { const w = watcher; watcher = null; try { w.kill(); } catch {} } return true; });
handle('watcher.paste', (text, o = {}) => {
  if (!watcher || !watcher.stdin.writable) return false;
  const hwnd = o.all === true ? G.hwnd(o.hwnd) : null;
  writeAtomic(data('out.txt'), G.text(text));
  watcher.stdin.write((hwnd ? 'PA:' + hwnd + '|' : 'P:') + data('out.txt') + '\n'); return true;
});
handle('watcher.enter', () => { if (watcher && watcher.stdin.writable) watcher.stdin.write('K:enter\n'); return true; });

// Recording pill shown at the bottom of the screen.
let overlay = null;
handle('overlay.start', () => {
  if (!isWin) return false;
  if (overlay) { try { overlay.kill(); } catch {} overlay = null; }
  writeAtomic(data('state.flag'), 'idle', 0o644);
  const p = cp.spawn('powershell', [...PS, '-STA', '-File', script('overlay.ps1'), '-Flag', data('state.flag')], { windowsHide: true });
  overlay = p; lines(p, 'overlay');
  p.on('exit', c => { if (overlay === p) { overlay = null; emit('overlay', 'exit', c); } });
  return true;
});
handle('overlay.state', s => { if (isWin) fs.promises.writeFile(data('state.flag'), G.phase(s)).catch(() => {}); return true; });

// Fallback recorder when the browser mic API is unavailable.
let recorder = null;
handle('recorder.start', async () => {
  if (!isWin) throw new Error('Native recorder is Windows only');
  if (recorder) { try { recorder.kill(); } catch {} }
  try { fs.rmSync(data('native.wav'), { force: true }); } catch {}
  const p = cp.spawn('powershell', [...PS, '-File', script('rec.ps1'), '-Out', data('native.wav')], { windowsHide: true });
  recorder = p;
  let out = '', err = '';
  p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
  p.stdout.on('data', c => out += c); p.stderr.on('data', c => err += c);
  for (let i = 0; i < 40 && !out.includes('recording'); i++) { await new Promise(r => setTimeout(r, 100)); if (err || p.exitCode !== null) break; }
  if (!out.includes('recording')) { try { p.kill(); } catch {} recorder = null; throw new Error(err.slice(0, 160) || 'Windows recorder did not start'); }
  return true;
});
handle('recorder.stop', async () => {
  const p = recorder; if (!p) throw new Error('Not recording');
  recorder = null;
  const done = new Promise(r => p.on('exit', r));
  p.stdin.write('\n');
  await Promise.race([done, new Promise(r => setTimeout(r, 10000))]);
  const b = await fs.promises.readFile(data('native.wav'));
  return { secs: Math.max(0, (b.length - 44) / 32000) };
});

// Command Mode: copy the current selection in the active app.
handle('selection.grab', async (o = {}) => {
  let r;
  if (o.all === true) {   // template mode: the whole content of the active window, and which window it is
    if (!isWin) throw new Error('Template mode is Windows only for now.');
    const want = o.hwnd ? G.hwnd(o.hwnd) : null;   // window the talk key was pressed in
    r = await runFile('powershell', [...PS, '-STA', '-File', script('grab.ps1'), '-All', ...(want ? ['-Hwnd', want] : [])], 8000);
    if (r.stdout.startsWith('CHANGED')) return { text: '', hwnd: '', changed: true };
    const m = /^HWND:(\d+)\r?\n/.exec(r.stdout);
    return m ? { text: r.stdout.slice(m[0].length).trim(), hwnd: m[1] } : { text: '', hwnd: '' };
  }
  if (isWin) r = await runFile('powershell', [...PS, '-STA', '-File', script('grab.ps1')], 8000);
  else if (process.platform === 'darwin') r = await run(`printf ' ' | pbcopy; osascript -e 'tell application "System Events" to keystroke "c" using command down'; sleep 0.2; pbpaste`, 8000);
  else r = await run('xdotool key ctrl+c; sleep 0.2; xclip -o -selection clipboard', 8000);
  return r.stdout.trim();
});

// Paste fallback (used when the key watcher isn't running).
handle('paste', async (text, o = {}) => {
  const hwnd = o.all === true ? G.hwnd(o.hwnd) : null;
  if (hwnd && !isWin) throw new Error('Template mode is Windows only for now.');
  const f = data('out.txt'); writeAtomic(f, G.text(text));
  let r;
  if (isWin) r = await runFile('powershell', [...PS, '-STA', '-File', script('paste.ps1'), '-F', f, ...(hwnd ? ['-All', '-Hwnd', hwnd] : [])], 15000);
  else if (process.platform === 'darwin') r = await runFile('sh', ['-c', 'pbcopy < "$1" && osascript -e \'tell application "System Events" to keystroke "v" using command down\'', 'sh', f], 10000);
  else r = await runFile('sh', ['-c', 'xclip -selection clipboard < "$1" && xdotool key ctrl+v', 'sh', f], 10000);
  if (r.code !== 0) throw new Error((r.stderr || 'paste failed (exit ' + r.code + ')').slice(0, 200));
  return true;
});
