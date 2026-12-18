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

  return { cleanTrigger, applyDict, tokenizeSnips, hasAllSnips, onlySnips, restoreSnips, basic, FILL, makeBackoff, joinContinuation };
});
