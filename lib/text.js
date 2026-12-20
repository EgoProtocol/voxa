// Text pipeline helpers shared by the page (as window.VoxaText) and the unit tests (as a Node module).
// Pure functions only: no DOM, no Electron.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoxaText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Word edges that also work for triggers starting or ending with a symbol ("@mail", "sig.").
  const W = '[\\p{L}\\p{N}_]';

  // A snippet trigger must be at least 2 characters and contain a letter or digit.
  // Single letters or blanks would match almost every dictation.
  function cleanTrigger(t) {
    if (typeof t !== 'string') return '';
    t = t.replace(/\s+/g, ' ').trim();
    return t.length >= 2 && /[\p{L}\p{N}]/u.test(t) ? t : '';
  }

  function applyDict(s, dict) {
    for (const d of dict || []) {
      if (!d || !d.from) continue;
      s = s.replace(new RegExp('\\b' + escRe(d.from) + '\\b', 'gi'), d.to);
    }
    return s;
  }

  // Replace spoken snippet triggers with [[S0]], [[S1]]... tokens so the clean-up step
  // (basic formatting or AI) can't change the snippet text. restoreSnips() puts the text back.
  function tokenizeSnips(s, snips) {
    const list = [];
    for (const n of snips || []) {
      const trig = cleanTrigger(n && n.trigger);
      if (!trig) continue;
      const re = new RegExp('(?<!' + W + ')' + escRe(trig).replace(/ /g, '\\s+') + '(?!' + W + ')[.!]?', 'giu');
      s = s.replace(re, () => { list.push(String(n.text == null ? '' : n.text)); return '[[S' + (list.length - 1) + ']]'; });
    }
    return { s, list };
  }
  const hasAllSnips = (s, list) => list.every((_, i) => s.includes('[[S' + i + ']]'));
  const onlySnips = s => /^(\s*\[\[S\d+\]\]\s*)+$/.test(s);
  const restoreSnips = (s, list) => s.replace(/\[\[S(\d+)\]\]/g, (m, i) => (list[+i] !== undefined ? list[+i] : m));

  const FILL = /\b(um+|uh+|erm|uhm|you know|i mean|sort of|kind of)\b[,.]?\s*/gi;
  // Light clean-up: remove fillers, fix spacing, capitalize, end with a period.
  // A text ending with a snippet token gets no added period.
  function basic(s) {
    s = s.replace(FILL, '').replace(/\s+([,.!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    if (!s) return s;
    s = s[0].toUpperCase() + s.slice(1);
    if (!/[.!?]$/.test(s) && !/\[\[S\d+\]\]$/.test(s)) s += '.';
    return s;
  }

  // Retry policy for the AI clean-up. The first failure retries on the next dictation;
  // after that, pause 30 s, 60 s, 120 s... up to 10 min. A success resets everything.
  function makeBackoff(now) {
    now = now || (() => Date.now());
    const st = Object.create(null);
    return {
      ready: k => !st[k] || now() >= st[k].until,
      get: k => st[k] || null,
      fail(k, err) {
        const s = st[k] || (st[k] = { n: 0, until: 0, err: '' });
        s.n++; s.err = String(err || '').slice(0, 160);
        s.until = s.n < 2 ? 0 : now() + Math.min(600000, 30000 * 2 ** (s.n - 2));
        return s;
      },
      ok: k => { delete st[k]; }
    };
  }

  // A recording made while the previous one was still being processed continues it:
  // join with a space unless one of the two sides already has whitespace.
  const joinContinuation = (prevOut, out) => (prevOut && !/\s$/.test(prevOut) && !/^\s/.test(out) ? ' ' + out : out);

  /* ---------- template mode ---------- */
  // Lowercase, no accents, no punctuation, single spaces: "C'est un Modèle !" -> "c est un modele"
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  const TEMPLATE_PHRASES = ['ceci est un template', 'c est un template', 'ceci est un modele', 'c est un modele',
    'mode template', 'remplis le template', 'this is a template', 'template mode', 'fill the template'];
  const TEMPLATE_END = ['fin du template', 'template termine', 'stop template', 'sortir du template', 'end template', 'template done', 'exit template'];

  // Does the dictation start with one of the phrases? Tolerates small transcription errors
  // (about 1 wrong letter in 5). Returns the rest of the dictation ('' if nothing follows), or null.
  function matchPhrase(raw, phrases) {
    raw = String(raw || '');
    const words = norm(raw).split(' ').filter(Boolean);
    let best = null;
    for (const ph of phrases) {
      const p = norm(ph); if (!p) continue;
      const pw = p.split(' ').length;
      for (let k = Math.max(1, pw - 1); k <= Math.min(words.length, pw + 1); k++) {
        const d = lev(words.slice(0, k).join(' '), p);
        if (d <= Math.floor(p.length / 5) && (!best || d < best.d)) best = { d, k };
      }
    }
    if (!best) return null;
    // Rest of the original text after the matched words, keeping its case and accents.
    // Count words the same way norm() splits them, so "c'est" counts as two.
    const toks = raw.normalize('NFD').match(/[\p{L}\p{M}\p{N}]+/gu) || [];
    const nfd = raw.normalize('NFD');
    let pos = 0;
    for (let i = 0; i < best.k && i < toks.length; i++) pos = nfd.indexOf(toks[i], pos) + toks[i].length;
    return nfd.slice(pos).normalize('NFC').replace(/^[\s,.:;!?'’\-]+/, '').trim();
  }
  const matchTemplateStart = (raw, custom) => matchPhrase(raw, [custom, ...TEMPLATE_PHRASES].filter(Boolean));
  // The end phrase must be (almost) the whole dictation, so a sentence that merely starts with it doesn't stop the mode.
  const matchTemplateEnd = raw => { const r = matchPhrase(raw, TEMPLATE_END); return r !== null && norm(r).split(' ').filter(Boolean).length <= 1; };

  function templatePrompt(note, answers) {
    return [
      'You fill in a note template with dictated answers.',
      'Rules:',
      '- Return the WHOLE note, unchanged except for the fields the answers fill or update.',
      '- Fill a field when the answers clearly give its value. If the field already has a value, the new value replaces it.',
      '- Never invent a value. Leave every field the answers do not mention exactly as it is, filled or empty.',
      '- Keep everything else character for character: headings, YAML properties between --- lines, [[links]], #tags, Templater or {{handlebars}} syntax, blank lines, order.',
      '- Put each value where the template expects it: after "Label:" or "Label::", in an empty property ("key: "), in place of a placeholder such as {{name}}, [name], <name> or ___, or under a heading.',
      '- Match answers to fields by meaning, in any language ("nom" fills "Name", "first name" fills "Prénom").',
      '- Write values as dictated, with normal capitalization.',
      'Reply in exactly this format, nothing before or after:',
      '<<<NOTE',
      '(the whole note)',
      'NOTE>>>',
      'EMPTY: (number of fields still empty)',
      'Template:',
      '"""' + note + '"""',
      'Dictated answers:',
      '"""' + answers + '"""'
    ].join('\n');
  }
  // Returns { note, empty } or null when the reply is not in the expected format.
  function parseTemplateReply(reply) {
    reply = String(reply || '');
    const m = /<<<NOTE\r?\n?([\s\S]*?)\r?\n?NOTE>>>/.exec(reply);
    if (!m) return null;
    const e = /EMPTY:\s*(\d+)/i.exec(reply.slice(m.index + m[0].length));
    return { note: m[1], empty: e ? +e[1] : null };
  }
  // What identifies a line regardless of its value: the label for "Label : value", "Label:: value"
  // and "key: value" lines, otherwise the start of the line (headings, links, free text).
  function lineKey(l) {
    const m = /^(.{1,60}?)\s*(::|:)(?!\/\/)/.exec(l);
    return m ? { field: true, k: m[1].trim().toLowerCase() + m[2] } : { field: false, k: l.slice(0, Math.min(12, l.length)).toLowerCase() };
  }
  // Safety net before replacing the whole note. Values can be filled or changed, but every field
  // ("Label :", "key:") must still be there, and nearly all other lines (headings, text, links).
  function filledLooksSafe(template, filled) {
    if (!filled || !filled.trim()) return false;
    if (filled.length < template.length * 0.5) return false;
    const keys = s => s.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(lineKey);
    const have = new Set(keys(filled).map(x => x.k)), want = keys(template);
    const fields = want.filter(x => x.field), other = want.filter(x => !x.field);
    if (!fields.every(x => have.has(x.k))) return false;
    return other.filter(x => have.has(x.k)).length >= other.length * 0.85;
  }

  return { cleanTrigger, applyDict, tokenizeSnips, hasAllSnips, onlySnips, restoreSnips, basic, FILL, makeBackoff, joinContinuation,
    matchTemplateStart, matchTemplateEnd, templatePrompt, parseTemplateReply, filledLooksSafe, TEMPLATE_PHRASES };
});
