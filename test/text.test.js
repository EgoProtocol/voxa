'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/text');

// Same steps as finish() in renderer.js, without the AI call.
function pipeline(raw, snips, { ai } = {}) {
  const sn = T.tokenizeSnips(raw, snips);
  let out;
  if (T.onlySnips(sn.s)) out = sn.s;
  else {
    out = ai ? ai(sn.s) : null;
    if (out == null || !T.hasAllSnips(out, sn.list)) out = T.basic(sn.s);
  }
  return T.restoreSnips(out, sn.list);
}
const EMAIL = [{ trigger: 'my email', text: 'jun@example.com' }];

test('a snippet alone is pasted exactly, no capital, no period (YouTube feedback)', () => {
  assert.strictEqual(pipeline('my email', EMAIL), 'jun@example.com');
  assert.strictEqual(pipeline('My email.', EMAIL), 'jun@example.com');
});

test('a snippet inside a sentence keeps its exact text', () => {
  assert.strictEqual(pipeline('send it to my email', EMAIL), 'Send it to jun@example.com');
  assert.strictEqual(pipeline('my email is where you write', EMAIL), 'jun@example.com is where you write.');
});

test('if the AI drops or changes a snippet token, fall back to basic clean-up', () => {
  assert.strictEqual(pipeline('please write to my email today', EMAIL, { ai: () => 'Please write to me today.' }), 'Please write to jun@example.com today.');
  assert.strictEqual(pipeline('please write to my email today', EMAIL, { ai: s => s.replace('please', 'Kindly') }), 'Kindly write to jun@example.com today');
});

test('single-letter or blank triggers are ignored instead of matching everything', () => {
  const bad = [{ trigger: ' ', text: 'SIG' }, { trigger: 'a', text: 'SIG' }, { trigger: '..', text: 'SIG' }];
  assert.strictEqual(pipeline('this is a normal sentence', bad), 'This is a normal sentence.');
  assert.strictEqual(T.cleanTrigger('  my   sig '), 'my sig');
  assert.strictEqual(T.cleanTrigger('a'), '');
  assert.strictEqual(T.cleanTrigger('!!'), '');
  assert.strictEqual(T.cleanTrigger(undefined), '');
});

test('triggers match whole words only, also with symbols and extra spaces', () => {
  const s = [{ trigger: 'sig', text: '-- Jun' }, { trigger: '@home', text: '12 rue X' }];
  assert.strictEqual(T.restoreSnips(T.tokenizeSnips('signal sig', s).s, T.tokenizeSnips('signal sig', s).list), 'signal -- Jun');
  const r = T.tokenizeSnips('ship to @home now', s);
  assert.strictEqual(T.restoreSnips(r.s, r.list), 'ship to 12 rue X now');
  const m = T.tokenizeSnips('send to my   email', EMAIL);
  assert.strictEqual(T.restoreSnips(m.s, m.list), 'send to jun@example.com');
});

test('snippet text containing $ or token-like text is inserted literally', () => {
  const s = [{ trigger: 'price', text: 'costs $1 & $& [[S9]]' }];
  const r = T.tokenizeSnips('the price', s);
  assert.strictEqual(T.restoreSnips(r.s, r.list), 'the costs $1 & $& [[S9]]');
});

test('basic clean-up is unchanged for text without snippets', () => {
  assert.strictEqual(T.basic('um so i think uh we should go'), 'So i think we should go.');
  assert.strictEqual(T.basic('done!'), 'Done!');
  assert.strictEqual(T.basic(''), '');
});

test('AI back-off: retry once, then pause 30 s, 60 s... and reset on success', () => {
  let t = 0; const b = T.makeBackoff(() => t);
  assert.ok(b.ready('small'));
  b.fail('small', 'rate limit'); assert.ok(b.ready('small'), 'first failure retries right away');
  b.fail('small', 'rate limit'); assert.ok(!b.ready('small')); assert.strictEqual(b.get('small').until, 30000);
  t = 30000; assert.ok(b.ready('small'));
  b.fail('small', 'x'); assert.strictEqual(b.get('small').until, 30000 + 60000);
  for (let i = 0; i < 10; i++) b.fail('small', 'x');
  assert.ok(b.get('small').until - t <= 600000, 'capped at 10 min');
  b.ok('small'); assert.ok(b.ready('small')); assert.strictEqual(b.get('small'), null);
  assert.ok(b.ready('big'), 'models are tracked separately');
});

test('a recording made during processing continues the previous text', () => {
  assert.strictEqual(T.joinContinuation('First part.', 'Second part.'), ' Second part.');
  assert.strictEqual(T.joinContinuation('Line\n', 'Next.'), 'Next.');
  assert.strictEqual(T.joinContinuation('', 'Alone.'), 'Alone.');
});
