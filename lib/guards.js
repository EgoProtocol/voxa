'use strict';
// Input validation for everything the window sends to the main process.
// Pure functions, no Electron imports, so they can be unit tested with plain Node.

const fail = m => { throw new Error(m); };
const str = (v, max, name) => (typeof v === 'string' && v.length <= max) ? v : fail('Invalid ' + name);

// True when `url` is exactly our page (ignoring #hash and ?query).
function sameDoc(url, appUrl) {
  if (typeof url !== 'string') return false;
  return url.split('#')[0].split('?')[0] === appUrl;
}

const isGroqKey = k => typeof k === 'string' && /^[A-Za-z0-9_\-]{20,200}$/.test(k);

// Saved app state (settings, history, dictionary). Must be a JSON object, capped in size.
function parseStore(json) {
  str(json, 10 * 1024 * 1024, 'data');
  const o = JSON.parse(json);
  if (!o || typeof o !== 'object' || Array.isArray(o)) fail('Invalid data');
  return o;
}

// Audio files the window may refer to, by name only.
const AUDIO = new Map([['hold', 'hold.wav'], ['native', 'native.wav'], ['web', 'rec.wav'],
  ['hold-0', 'hold-0.wav'], ['hold-1', 'hold-1.wav'], ['hold-2', 'hold-2.wav'], ['hold-3', 'hold-3.wav']]);
const audioName = s => AUDIO.get(s) || fail('Invalid audio source');

// WAV bytes recorded in the window (16 kHz mono). Capped at ~11 minutes.
function wavBytes(b) {
  if (!(b instanceof Uint8Array) || b.length < 44 || b.length > 32000 * 660 + 44) fail('Invalid audio');
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'RIFF' || String.fromCharCode(...b.subarray(8, 12)) !== 'WAVE') fail('Invalid audio');
  return Buffer.from(b);
}

const LANGS = new Set(['en', 'es', 'fr', 'de', 'pt', 'ko', 'ja', 'zh', 'it', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi']);
const lang = l => (l && l !== 'auto' && LANGS.has(l)) ? l : '';

// Spelling hint sent with the audio: words in any language (accents kept), spaces and , . -
const hint = h => typeof h === 'string' ? h.replace(/[^\p{L}\p{M}\p{N}_ ,.'\-]/gu, '').slice(0, 400) : '';

const prompt = p => str(p, 200000, 'prompt');
const text = t => str(t, 200000, 'text');

// Windows virtual-key codes for the talk key: 1 to 3 keys.
function vkList(keys) {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > 3) fail('Invalid keys');
  return keys.map(k => (Number.isInteger(k) && k > 0 && k < 255) ? k : fail('Invalid key'));
}

// Microphone name as reported by Windows. Must not look like a PowerShell parameter.
function mic(m) {
  if (m === undefined || m === null || m === '') return 'default';
  str(m, 128, 'microphone');
  if (/^-|[\u0000-\u001f"]/.test(m)) fail('Invalid microphone');
  return m;
}

// Window handle (number as text) of the note read in template mode.
const hwnd = h => (typeof h === 'string' && /^[1-9]\d{0,19}$/.test(h)) ? h : fail('Invalid window');

const PHASES = new Set(['idle', 'rec', 'busy']);
const phase = s => PHASES.has(s) ? s : 'idle';

// Local Whisper command template. Single line, must include {file}.
function cleanCmd(c) {
  str(c, 2000, 'command');
  c = c.trim();
  if (!c.includes('{file}')) fail('The command must include {file}.');
  if (/[\r\n\u0000]/.test(c)) fail('The command must be a single line.');
  return c;
}

module.exports = { hwnd, sameDoc, isGroqKey, parseStore, audioName, wavBytes, lang, hint, prompt, text, vkList, mic, phase, cleanCmd };
