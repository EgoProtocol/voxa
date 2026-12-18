'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/guards');

const APP = 'file:///C:/Users/me/AppData/Local/Programs/voxa/resources/app.asar/index.html';

test('sameDoc only accepts our page', () => {
  assert.ok(G.sameDoc(APP, APP));
  assert.ok(G.sameDoc(APP + '#settings', APP));
  assert.ok(!G.sameDoc('https://evil.example/index.html', APP));
  assert.ok(!G.sameDoc('file:///C:/Users/me/Downloads/index.html', APP));
  assert.ok(!G.sameDoc(undefined, APP));
});

test('audio sources are a fixed list of names', () => {
  assert.strictEqual(G.audioName('hold'), 'hold.wav');
  assert.throws(() => G.audioName('../../.ssh/id_rsa'));
  assert.throws(() => G.audioName('constructor'));
});

test('wav bytes must be a real WAV of sane size', () => {
  const ok = new Uint8Array(100); ok.set([...'RIFF'].map(c => c.charCodeAt(0)), 0); ok.set([...'WAVE'].map(c => c.charCodeAt(0)), 8);
  assert.strictEqual(G.wavBytes(ok).length, 100);
  assert.throws(() => G.wavBytes(new Uint8Array(100)));
  assert.throws(() => G.wavBytes('RIFF....WAVE'));
});

test('talk keys: 1 to 3 virtual-key codes', () => {
  assert.deepStrictEqual(G.vkList([0xA2, 0xA4]), [0xA2, 0xA4]);
  assert.throws(() => G.vkList([]));
  assert.throws(() => G.vkList([1, 2, 3, 4]));
  assert.throws(() => G.vkList(['17; calc.exe']));
  assert.throws(() => G.vkList([0, 999]));
});

test('microphone name cannot inject PowerShell parameters', () => {
  assert.strictEqual(G.mic(''), 'default');
  assert.strictEqual(G.mic('Microphone (Realtek(R) Audio)'), 'Microphone (Realtek(R) Audio)');
  assert.throws(() => G.mic('-Out C:\\Windows\\x.wav'));
  assert.throws(() => G.mic('mic"; calc'));
  assert.throws(() => G.mic('a'.repeat(500)));
});

test('language and hint are sanitized', () => {
  assert.strictEqual(G.lang('fr'), 'fr');
  assert.strictEqual(G.lang('auto'), '');
  assert.strictEqual(G.lang('fr" -F "x'), '');
  assert.strictEqual(G.hint('Claude Code, n8n" & calc'), 'Claude Code, n8n  calc');
  assert.strictEqual(G.hint({}), '');
  assert.strictEqual(G.hint('déploiement, œuvre, l\'API, Ñandú'), 'déploiement, œuvre, l\'API, Ñandú');
});

test('groq key format', () => {
  assert.ok(G.isGroqKey('gsk_' + 'a'.repeat(40)));
  assert.ok(!G.isGroqKey('gsk_abc" && calc'));
  assert.ok(!G.isGroqKey('short'));
});

test('local command template', () => {
  assert.strictEqual(G.cleanCmd('  whisper -f "{file}" '), 'whisper -f "{file}"');
  assert.throws(() => G.cleanCmd('calc.exe'));
  assert.throws(() => G.cleanCmd('whisper "{file}"\ncalc'));
});

test('stored data must be a JSON object', () => {
  assert.deepStrictEqual(G.parseStore('{"cfg":{}}'), { cfg: {} });
  assert.throws(() => G.parseStore('[1]'));
  assert.throws(() => G.parseStore('nope'));
  assert.throws(() => G.parseStore(42));
});

test('overlay phase', () => {
  assert.strictEqual(G.phase('rec'), 'rec');
  assert.strictEqual(G.phase('../../x'), 'idle');
});
