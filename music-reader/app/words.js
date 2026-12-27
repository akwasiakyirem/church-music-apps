/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   The words printed in a score. Pieces of text with their places on the page (from the PDF itself, or read from the picture by ocr.js)
   -> the syllable that belongs to each note: { verses: [[{ i, syl, kind, nl? }]], refrainFrom, voices?: { D: [...], B: [...], A: [...] } }.
   verses are the stanzas under the soprano; voices are words printed for another voice alone. i is the place of the note in music.parts. */
'use strict';
const Words = (() => {
  const LETTER = /\p{L}/u, HY = /^[-\u2010-\u2015\u2212\u00ad]+$/, EPS = 1e-3;
  const SAY = /^(rit|rall|riten|ritard|ritardando|rallentando|accel|cresc|crescendo|decresc|dim|diminuendo|poco|molto|a|tempo|al|fine|coda|segno|d\.?c|d\.?s|da|capo|dal|mf|mp|f{1,3}|p{1,3}|sfz?|fz|legato|dolce|solo|soli|tutti|unis|unison|des|desc|descant|soprano|alto|tenor|bass|satb|slowly|slower|moderato|andante|allegro|adagio|maestoso|largo|animato|marcato|espressivo|con|moto|brio|e)\.?$/i;
  const CHORD = /^[A-G][#b♯♭]?(m|maj|min|dim|sus|aug|add)?\d{0,2}(sus\d?|add\d)?(\/[A-G][#b♯♭]?)?$/;
  const SOLFA = /^[|:.,;'’‘`"\-–—_\s]*((d|r|m|f|s|l|t|de|re|fe|se|le|ra|ma|la|ta|ba)[|'’‘`¹₁,.:\-–—_\s]*)*$/;

  // old Twi typing has ) for ɔ and 3 for ɛ; Greek and look-alike letters are made the real ones
  function letters(s) {
    s = s.normalize('NFC').replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').replace(/[εє]/g, 'ɛ').replace(/[ΕЄ](?=\p{Ll})/gu, 'Ɛ').replace(/[ᴐͻ]/g, 'ɔ').replace(/[´`‘]/g, '’');
    if (!s.includes('(')) s = s.replace(/(\p{L})\)/gu, '$1ɔ').replace(/\)(?=\p{L})/gu, 'ɔ');
    return s.replace(/(?<=\p{L})3|3(?=\p{L})/gu, 'ɛ');
  }

  let pen = null; const widths = new Map();
  function width(s, serif) {
    const k = (serif ? 's' : 'n') + s; let w = widths.get(k);
    if (w == null) { pen = pen || document.createElement('canvas').getContext('2d'); pen.font = serif ? '100px "Times New Roman", serif' : '100px Arial, sans-serif'; w = pen.measureText(s).width || 1; widths.set(k, w); } return w;
  }
  // where a part of a piece of text stands
  const cut = (t, a, b) => { const all = width(t.s, t.serif), k = (t.x1 - t.x0) / all; return { ...t, s: t.s.slice(a, b), x0: t.x0 + width(t.s.slice(0, a), t.serif) * (a ? k : 0), x1: t.x0 + width(t.s.slice(0, b), t.serif) * k }; };

  /* items in one line of text -> words from left to right */
  function tokens(row) {
    const L = row.slice().sort((a, b) => a.x0 - b.x0), out = [];
    for (const t of L) {
      for (const m of t.s.matchAll(/\S+/g)) {
        const w = cut(t, m.index, m.index + m[0].length), p = out[out.length - 1];
        // a letter from another font is a piece of its own: join it again
        if (p && !m.index && w.x0 - p.x1 < 0.1 * w.h && w.x0 - p.x1 > -0.35 * w.h && !HY.test(w.s) && !HY.test(p.s) && !/_$/.test(p.s) && !/^_/.test(w.s)) { p.s += w.s; p.x1 = w.x1; } else out.push(w);
      }
    }
    for (const w of out) w.s = letters(w.s); return out;
  }
  function lines(items) {
    const rows = [];
    for (const t of items.slice().sort((a, b) => a.y - b.y)) { const r = rows[rows.length - 1]; if (r && Math.abs(t.y - r.y) < 0.4 * Math.max(t.h, r.h)) { r.items.push(t); if (LETTER.test(t.s)) { r.n++; r.y += (t.y - r.y) / r.n; r.h = Math.max(r.h, t.h); } } else rows.push({ y: t.y, h: t.h, n: 1, items: [t] }); }
    return rows;
  }
  function isWords(T) {
    const L = T.filter((t) => LETTER.test(t.s)); if (!L.length) return false; const bare = (t) => t.s.replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, '');
    const marks = T.filter((t) => /^[|:]|[:|]$|^\.\p{L}/u.test(t.s)).length;
    if (marks >= Math.max(2, 0.2 * T.length) && T.filter((t) => SOLFA.test(t.s)).length >= 0.6 * T.length) return false;
    if (L.every((t) => SAY.test(bare(t)) || bare(t) === '')) return !L.some((t) => bare(t).length > 1) && T.some((t) => HY.test(t.s));
    return !(L.length === T.length && L.every((t) => CHORD.test(t.s)) && (L.length > 1 || L[0].s.length > 1));
  }

  /* words -> syllables { s, a, b (left and right edge), before, after (a hyphen on that side), no (stanza number) } */
  function syllables(T) {
    const out = []; let hy = false, no = 0;
    for (const t of T) {
      if (HY.test(t.s)) { hy = true; if (out.length) out[out.length - 1].after = true; continue; }
      let w = t, m = w.s.match(/^\(?(\d{1,2})[.):,]?\s*(?=\p{L}|$)/u);
      if (m && !out.length) { no = +m[1]; if (m[0].length === w.s.length) continue; w = cut(w, m[0].length, w.s.length); }
      if (w.ocr) w = { ...w, s: w.s.replace(/^[.,:;|]+(?=\p{L})/u, '') };
      const s = w.s.replace(/_+/g, (x) => ' '.repeat(x.length)); if (!LETTER.test(s)) { if (out.length && /^[,.;:!?’'"”]+$/.test(s.trim())) out[out.length - 1].s += s.trim(); continue; }
      for (const p of s.matchAll(/[^\s\-\u2010-\u2015]+/g)) {
        if (!LETTER.test(p[0])) { if (out.length && /^[,.;:!?’'"”]+$/.test(p[0])) out[out.length - 1].s += p[0]; continue; }
        const q = cut({ ...w, s }, p.index, p.index + p[0].length), pre = /[-\u2010-\u2015]$/.test(s.slice(0, p.index)), post = /^[-\u2010-\u2015]/.test(s.slice(p.index + p[0].length));
        out.push({ s: p[0], a: q.x0, b: q.x1, h: w.h, before: hy || pre, after: post, low: w.low }); hy = false;
      }
    }
    if (hy && out.length) out[out.length - 1].after = true; return { L: out, no };
  }

  /* each syllable gets the note it stands under; two on one note only when there is no other way */
  function match(L, N, u) {
    const n = L.length, m = N.length; if (!n || !m) return null; const INF = 1e9, SHARE = 3.5;
    // a held syllable is printed from its note on, the others are centred on the note
    const far = (s, x) => Math.min(Math.abs((s.a + s.b) / 2 - x), Math.abs(s.a + 0.6 * u - x) + 0.35 * u) / u;
    const D = Array.from({ length: n }, () => new Float64Array(m).fill(INF)), B = Array.from({ length: n }, () => new Int32Array(m).fill(-1));
    for (let i = 0; i < n; i++) {
      let best = i ? INF : 0, at = -1;                       // the best way for the syllables before, all on earlier notes
      for (let j = 0; j < m; j++) {
        const c = far(L[i], N[j].x), k = c * Math.min(c, 4); let v = best + k, f = at;
        if (i && D[i - 1][j] + k + SHARE < v) { v = D[i - 1][j] + k + SHARE; f = j; }
        D[i][j] = v; B[i][j] = f; if (i && D[i - 1][j] < best) { best = D[i - 1][j]; at = j; }
      }
    }
    let j = 0; for (let q = 1; q < m; q++) if (D[n - 1][q] < D[n - 1][j]) j = q;
    const out = new Array(n); for (let i = n - 1; i >= 0; i--) { out[i] = { j, d: far(L[i], N[j].x) }; j = B[i][j]; } return out;
  }

  /* song: { music, under }, sys: [{ page, staves }], texts: items of each page */
  function place(music, under, sys, texts) {
    const n = under.length, main = {}, seen = [], doubts = [], bars = music.measures, last = {};
    sys.forEach((sy, si) => {
      const own = bars.filter((b) => b[3] === si); if (!own.length) return; const t0 = own[0][0], t1 = own[own.length - 1][0] + own[own.length - 1][1], items = texts[sy.page] || [];
      const xs = own.flatMap((b) => b[8]), xAt = (t) => { const p = xs.find((q) => Math.abs(q[0] - t) < 0.02); return p ? p[1] : null; };
      const notes = (v) => { const L = []; (music.parts[v] || []).forEach((e, i) => { if (e[0] < t0 - EPS || e[0] > t1 - EPS || (L.length && Math.abs(L[L.length - 1].t - e[0]) < EPS)) return; const x = xAt(e[0]); if (x != null) L.push({ i, t: e[0], e: e[0] + e[1], x }); }); return L; };
      sy.staves.forEach((s, k0) => {
        const k = sy.staves.length < n ? (sy.staves.length === 1 ? 0 : k0 + n - sy.staves.length) : k0, v = under[k]; if (!v) return;
        const u = s.u, mid = (s.x0 + s.x1) / 2, low = (x) => { const [t, q] = Omr.at(s, x); return t + 4 * q; };
        let next = Infinity; for (const o of sys) if (o.page === sy.page) for (const q of o.staves) if (q !== s && Math.min(q.x1, s.x1) > Math.max(q.x0, s.x0)) { const y = Omr.at(q, mid)[0]; if (y > low(mid) - 2 * u) next = Math.min(next, y - low(mid)); }
        const mine = items.filter((t) => { const x = (t.x0 + t.x1) / 2; if (x < s.x0 || t.x0 > s.x1 + 2 * u || t.h > 6 * u) return false; const y = t.y - low(x); return y > 0.8 * u && y < Math.min(next, 40 * u); }).map((t) => ({ ...t, y: t.y - low((t.x0 + t.x1) / 2) }));
        let R = lines(mine).map((r) => ({ ...r, T: tokens(r.items) })), end = 0; const keep = [];
        for (const r of R) { if (r.y - end > (end ? 3.2 : 1) * Math.max(r.h, end ? 0 : 13 * u)) break; end = r.y; if (isWords(r.T)) keep.push(r); }
        R = keep.map((r) => syllables(r.T)).filter((r) => r.L.length); if (R.length) seen.push({ si, v, R, N: notes(v), u, A: v === 'S' ? notes('A') : [], S: v === 'S' ? null : notes('S') });
      });
    });
    // the words may all stand under the lowest staff
    if (!seen.some((q) => q.v === 'S') && seen.some((q) => q.v === 'B')) for (const q of seen) if (q.v === 'B') { q.v = 'S'; q.N = q.S; }
    if (!seen.length) return null;
    unglue(seen);
    for (const v of ['S', 'D', 'B']) {
      const Q = seen.filter((q) => q.v === v), most = Math.max(0, ...Q.map((q) => q.R.length)); let order = null; const V = main[v] = [];
      for (const q of Q) {
        const no = q.R.map((r) => r.no); if (v === 'S' && no.filter(Boolean).length * 2 > no.length && no.every((x, i) => !x || !i || x > (no[i - 1] || 0))) order = no.map((x, i) => (x || i + 1) - 1);
        q.R.forEach((r, i) => {
          const g = order && order.length === q.R.length ? order[i] : i, k = v + g, before = last[k]; const M = match(r.L, q.N, q.u); if (!M) return;
          const put = V[g] = V[g] || [];
          r.L.forEach((s, x) => {
            const pv = x ? r.L[x - 1] : before, joined = !!pv && (s.before || pv.after); if (joined) { pv.after = true; s.before = true; } else { s.before = false; if (pv) pv.after = false; }
            // the soprano is silent here and the alto sings: the words are the alto's
            const c = (s.a + s.b) / 2, alt = !i && q.A.find((a) => Math.abs(a.x - c) < 1.3 * q.u), quiet = alt && M[x].d > 2 && !q.N.some((z) => z.t < alt.t + EPS && z.e > alt.t + EPS);
            const e = { i: quiet ? alt.i : q.N[M[x].j].i, s, no: x ? 0 : r.no }; if (quiet) (main.A = main.A || [[]])[0].push(e); else put.push(e);
            if (M[x].d > 2.2 && !quiet || (x && M[x].j === M[x - 1].j) || s.low) doubts.push(s.s);
          });
          last[k] = r.L[r.L.length - 1]; void most;
        });
      }
    }
    const done = {}; for (const v of Object.keys(main)) { const L = Array.from(main[v], (x) => (x && x.length ? finish(x, v) : null)); if (L.some(Boolean)) done[v] = L; }
    // an open score prints the same words under every voice
    const flat = (L) => (L || []).filter(Boolean).flat().map((e) => e.syl.toLowerCase().replace(/[^\p{L}]/gu, '')).join('');
    if (done.B && done.S && same(flat(done.B), flat(done.S))) delete done.B;
    if (!Object.keys(done).length) return null;
    const lyrics = { verses: done.S || [], refrainFrom: null }, voices = {}; for (const v of ['D', 'A', 'B']) if (done[v]) voices[v] = done[v]; if (Object.keys(voices).length) lyrics.voices = voices;
    return { lyrics, doubts: [...new Set(doubts)] };
  }
  const same = (a, b) => { if (!a) return true; const g = new Set(); for (let i = 0; i + 3 < b.length; i++) g.add(b.slice(i, i + 4)); let n = 0, k = 0; for (let i = 0; i + 3 < a.length; i++) { n++; if (g.has(a.slice(i, i + 4))) k++; } return a.length > 0.6 * b.length && n > 0 && k / n > 0.7; };
  // "theday" where the page prints two words too close together: both are words of this song by themselves
  function unglue(seen) {
    const bare = (s) => s.toLowerCase().replace(/[^\p{L}’']/gu, ''), had = new Map(); for (const q of seen) for (const r of q.R) for (const s of r.L) if (!s.before && !s.after) had.set(bare(s.s), (had.get(bare(s.s)) || 0) + 1);
    for (const q of seen) for (const r of q.R) r.L = r.L.flatMap((s) => { const b = bare(s.s); if (s.before || s.after || b.length < 5 || !s.s.toLowerCase().startsWith(b) || had.get(b) > 1) return [s]; for (let i = 2; i <= b.length - 2; i++) if (had.get(b.slice(0, i)) > 1 && had.get(b.slice(i)) > 1) { const x = s.a + (s.b - s.a) * i / b.length; return [{ ...s, s: s.s.slice(0, i), b: x, after: false }, { ...s, s: s.s.slice(i), a: x, before: false }]; } return [s]; });
  }
  function finish(L, v) {
    const out = [];
    for (const { i, s, no } of L) {
      const kind = s.before ? (s.after ? 'middle' : 'end') : s.after ? 'begin' : 'single', p = out[out.length - 1], syl = (v !== 'S' && no ? no + '.\u00a0' : '') + s.s;
      if (p && p.i === i) { const inner = p.kind === 'begin' || p.kind === 'middle'; p.syl += (inner ? '' : '\u00a0') + syl; p.kind = inner ? (kind === 'middle' ? (p.kind === 'begin' ? 'begin' : 'middle') : p.kind === 'begin' ? 'single' : 'end') : kind === 'begin' ? 'begin' : kind === 'single' ? p.kind : kind; } else out.push({ i, syl, kind });
    }
    const e = out[out.length - 1]; if (e.kind === 'begin') e.kind = 'single'; else if (e.kind === 'middle') e.kind = 'end';
    breaks(out); return out;
  }
  // the lines of a stanza, for the big screen: at a stop, or before a capital letter, when the line is long enough
  function breaks(L) {
    const W = []; let w = null; for (const e of L) { if (!w || e.kind === 'single' || e.kind === 'begin') W.push(w = { t: '', e }); w.t += e.syl; w.e = e; }
    let len = 0; W.forEach((x, k) => {
      len += x.t.length + 1; const nx = W[k + 1]; if (!nx) return; const stop = /[,;:.!?]["”’']?$/.test(x.t), cap = /^\p{Lu}\p{Ll}/u.test(nx.t) && !/^(Lord|God|Jesus|Christ|He|Him|His|Thee|Thou|Thy|Father|Spirit|Son|King|Nyame|Onyame|Yesu|Kristo|Awurade|Owura|Hene|Wo|Ne|No)\b/.test(nx.t);
      if (len >= 16 && (cap || (stop && len >= 22)) || len >= 46) { x.e.nl = 1; len = 0; }
    });
  }
  // are these really letters? some PDFs hold codes that mean nothing outside their own font
  function good(items) { const s = items.map((t) => t.s).join(''), L = s.match(/\p{L}/gu) || [], bad = s.match(/[\u0000-\u001f\ue000-\uf8ff\ufffd]|[^\u0000-\u024f\u0250-\u02ff\u0370-\u03ff\u0400-\u04ff\u1e00-\u1eff\u2000-\u20ff]/g) || []; return L.length > 3 && bad.length < 0.05 * s.length; }

  return { place, good, lines, letters };
})();
