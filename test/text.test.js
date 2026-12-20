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

/* ---------- template mode ---------- */
test('template trigger: phrase variants, accents, small transcription errors', () => {
  const m = r => T.matchTemplateStart(r, 'ceci est un template');
  assert.strictEqual(m('Ceci est un template.'), '');
  assert.strictEqual(m("C'est un template, nom Julie, prénom Morane."), 'nom Julie, prénom Morane.');
  assert.strictEqual(m('Ceci est une template'), '');
  assert.strictEqual(m('Ceci est un modèle : prénom Élodie, société Crave'), 'prénom Élodie, société Crave');
  assert.strictEqual(m('This is a template'), '');
  assert.strictEqual(T.matchTemplateStart('Société template, nom Julie', 'société template'), 'nom Julie', 'a custom phrase is honoured');
});

test('template trigger: ordinary sentences do not trigger it', () => {
  const m = r => T.matchTemplateStart(r, 'ceci est un template');
  assert.strictEqual(m('Le template de la page est cassé'), null);
  assert.strictEqual(m('Ceci est un test'), null);
  assert.strictEqual(m('Société template'), null);
  assert.strictEqual(m(''), null);
});

test('template end phrase must be the whole dictation', () => {
  assert.ok(T.matchTemplateEnd('Fin du template.'));
  assert.ok(T.matchTemplateEnd('Template terminé'));
  assert.ok(!T.matchTemplateEnd("Fin du template de la page d'accueil"));
  assert.ok(!T.matchTemplateEnd('Nom Julie'));
});

const NOTE = '---\ntags: [contact]\nentreprise: \n---\n# Fiche contact\nNom :\nPrénom :\nTéléphone :\nNotes : [[Crave]]';
test('template reply parsing and safety net', () => {
  const filled = NOTE.replace('Nom :', 'Nom : Julie').replace('Prénom :', 'Prénom : Morane');
  const r = T.parseTemplateReply('<<<NOTE\n' + filled + '\nNOTE>>>\nEMPTY: 2');
  assert.deepStrictEqual(r, { note: filled, empty: 2 });
  assert.ok(T.filledLooksSafe(NOTE, r.note));
  assert.strictEqual(T.parseTemplateReply('Sure! Here is the note: Nom : Julie'), null);
  assert.ok(!T.filledLooksSafe(NOTE, 'Nom : Julie\nPrénom : Morane'), 'a reply that drops most of the note is refused');
  assert.ok(!T.filledLooksSafe(NOTE, ''));
  const p = T.templatePrompt(NOTE, 'nom Julie');
  assert.ok(p.includes(NOTE) && p.includes('nom Julie') && p.includes('<<<NOTE'));
});

test('template: changing values that are already filled is accepted', () => {
  const before = '# Fiche\nNom : Julie\nPrénom : Morane\nEntreprise :';
  assert.ok(T.filledLooksSafe(before, '# Fiche\nNom : Dupont\nPrénom : Moretti\nEntreprise :'));
  // a long value replaced by a short one
  const long = 'Nom : Julie\nEntreprise : International Business Machines Corporation\nVille : Cotonou';
  assert.ok(T.filledLooksSafe(long, 'Nom : Julie\nEntreprise : IBM\nVille : Cotonou'));
  assert.ok(T.templatePrompt(before, 'nom Dupont').includes('the new value replaces it'));
});

test('template: a half-filled note only gets its empty field filled', () => {
  const half = 'Nom : Julie\nPrénom : Morane\nEntreprise :';
  assert.ok(T.filledLooksSafe(half, 'Nom : Julie\nPrénom : Morane\nEntreprise : Voxa AI'));
});

test('template: a reply that drops or renames lines is still refused', () => {
  const note = '---\nentreprise: \n---\n# Fiche\nNom :\nPrénom :\nTéléphone :\nEmail :\nNotes : [[Crave]]';
  assert.ok(!T.filledLooksSafe(note, '# Fiche\nNom : Julie\nPrénom : Morane'), 'dropped lines');
  assert.ok(!T.filledLooksSafe(note, 'Name: Julie\nFirst name: Morane\nPhone:\nE-mail:\nNotes:\nCompany:\nTitle\nX\nY'), 'renamed labels');
  assert.ok(T.filledLooksSafe(note, note.replace('Nom :', 'Nom : Julie').replace('entreprise: ', 'entreprise: Crave')));
  // "Nom" must not be satisfied by "Prénom"
  assert.ok(!T.filledLooksSafe('Nom :\nPrénom :\nA :\nB :\nC :\nD :\nE :', 'Prénom : Morane\nA :\nB :\nC :\nD :\nE :'));
});
