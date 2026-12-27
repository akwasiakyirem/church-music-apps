/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   The author uses the same file in SDA Hymnal Studio under other terms. */
/* Solfa: tonic sol-fa from the app's music, and the app's music from written tonic sol-fa.
   Notation: | bar, ¦ or | medium accent, : beat, . half beat, , quarter beat, ‘ thirds of a beat, – held, blank = rest;
   d r m f s l t, sharpened de re fe se le, flattened ra ma la ta, ba = sharpened fah in minor;
   d¹ = the octave above, d₁ = the octave below. Unmarked doh lies between middle C and the B above it;
   tenor and bass are written an octave higher than they sound, as in printed sol-fa. */
const Solfa = (() => {
  const LET = 'drmfslt', MAJ = [0, 2, 4, 5, 7, 9, 11];
  const TONIC = { '-7': [11, 0], '-6': [6, 4], '-5': [1, 1], '-4': [8, 5], '-3': [3, 2], '-2': [10, 6], '-1': [5, 3], 0: [0, 0], 1: [7, 4], 2: [2, 1], 3: [9, 5], 4: [4, 2], 5: [11, 6], 6: [6, 3], 7: [1, 0] };   // pitch class, letter
  const NAMES = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
  const keyName = (f) => NAMES[f + 7];
  const keyOf = (s) => { const m = String(s).trim().match(/^([A-Ga-g])\s*(♭|b|flat|♯|#|sharp)?$/i); if (!m) return null; const i = NAMES.indexOf(m[1].toUpperCase() + (!m[2] ? '' : /♭|b|flat/i.test(m[2]) ? '♭' : '♯')); return i < 0 ? null : i - 7; };
  const EPS = 1e-3, R = (x) => Math.round(x * 1e4) / 1e4;
  const low = (row) => row[0] === 'T' || row[0] === 'B';
  /* unmarked doh of a voice: [midi, diatonic step] */
  const doh = (fifths, row) => { const [pc, let_] = TONIC[fifths], o = fifths === -7 ? 1 : 0; return [60 + pc - (low(row) ? 12 : 0), 28 + let_ + (o ? 7 : 0) - (low(row) ? 7 : 0)]; };
  const NAME = { '1,1': 0, 0: ['d', 'r', 'm', 'f', 's', 'l', 't'], 1: ['de', 're', null, 'fe', 'se', 'le', null], '-1': [null, 'ra', 'ma', null, null, 'la', 'ta'] };
  const CHROM = [['d', 0], ['de', 1], ['r', 0], ['ma', -1], ['m', 0], ['f', 0], ['fe', 1], ['s', 0], ['se', 1], ['l', 0], ['ta', -1], ['t', 0]];

  /* the syllable of a note: { s: 'fe', o: octave marks up (+) or down (-) } */
  function syl(midi, dn, fifths, row) {
    const [d, ds] = doh(fifths, row);
    if (dn != null) {
      const k = dn - ds, deg = ((k % 7) + 7) % 7, o = Math.floor(k / 7), alt = midi - (d + 12 * o + MAJ[deg]), n = NAME[alt] && NAME[alt][deg];
      if (n) return { s: n, o };
    }
    const k = midi - d, o = Math.floor(k / 12); return { s: CHROM[k - 12 * o][0], o };
  }
  const SUP = ['', '¹', '²', '³'], SUB = ['', '₁', '₂', '₃'], mark = (o) => (o > 0 ? SUP[Math.min(3, o)] : SUB[Math.min(3, -o)]);

  /* ---------- music -> beats ---------- */
  function bars(music) {          // a bar carried on to the next line, or cut in two by a repeat or a double bar, is one bar
    const full = 4 * (music.beats || 4) / (music.beatType || 4);
    const out = []; let open = false;
    (music.measures || []).forEach((m, i) => { if (open) out[out.length - 1].b = R(m[0] + m[1]); else out.push({ a: R(m[0]), b: R(m[0] + m[1]), i }); open = !!m[9]; });
    for (let i = 2; i < out.length; i++) { const x = out[i - 1], y = out[i]; if (x.b - x.a < full - EPS && y.b - y.a < full - EPS && Math.abs(y.b - x.a - full) < EPS) { x.b = y.b; out.splice(i, 1); } }
    return out;
  }
  function rowsOf(music) {        // one line for each voice, and more where a voice divides
    const spell = music.src === 'print' ? null : ScoreXML.spelling(music.key || 0), rows = {}, grid = spell && ScoreXML.grid(music);
    for (const p of 'DSATB') {
      let L = (music.parts[p] || []).map((n, i) => ({ id: p + i, i, t: n[0], e: n[0] + n[1], m: n[2], dn: n[3], lay: n[5] || 0, n }));
      if (spell && p !== 'D') L = grid[p].map((g) => { const [step, alt] = spell[g.m % 12], pc = MAJ['CDEFGAB'.indexOf(step)]; return { id: p + g.i, i: g.i, t: g.s / 24, e: g.e / 24, m: g.m, dn: 'CDEFGAB'.indexOf(step) + 7 * (Math.round((g.m - alt - pc) / 12) - 1), lay: 0, n: music.parts[p][g.i] }; });
      if (!L.length) continue;
      const R0 = [[]];
      for (const x of L.slice().sort((a, b) => (a.lay ? 1 : 0) - (b.lay ? 1 : 0) || a.t - b.t || (low(p) ? a.m - b.m : b.m - a.m))) {
        let k = 0; while (R0[k] && R0[k].some((y) => y.t < x.e - EPS && x.t < y.e - EPS)) k++;
        (R0[k] = R0[k] || []).push(x);
      }
      R0.forEach((r, k) => { rows[p + (k ? k + 1 : '')] = r.sort((a, b) => a.t - b.t); });
    }
    return rows;
  }
  const keyAt = (music, t) => (music.keys || []).reduce((k, x) => (x[0] <= t + EPS ? x[1] : k), music.key || 0);

  /* { pulse, per (beats in a bar), group (beats from one accent to the next), key, bars: [{ a, b, n (number), key, change, beats: [{ t, e, k (place in the bar) }] }], rows: { S: [cell per beat] } }
     cell = [{ u, v, k: 'n' | 'h' | 'r', x }] in twelfths of the beat */
  function chart(music) {
    const rows = rowsOf(music), B = bars(music), bt = music.beatType || 4, beats = music.beats || 4;
    let pulse = 4 / bt, per = beats;
    const place = (t) => { const b = B.find((x) => t < x.b - EPS) || B[B.length - 1]; return b ? t - b.a - (b.b - b.a) % pulse * (b === B[0] ? 1 : 0) : t; };
    const fits = () => B.every((b, i) => { const x = (b.b - b.a) / pulse; return !i && b.b - b.a < 4 * beats / bt - EPS || Math.abs(x - Math.round(x)) < EPS; }) && Object.values(rows).every((L) => L.every((x) => [x.t, x.e].every((t) => { const u = ((place(t) / pulse) % 1 + 1) % 1 * 12; return [0, 3, 4, 6, 8, 9, 12].some((g) => Math.abs(g - u) < 0.12); })));
    for (let i = 0; i < 2 && !fits(); i++) { pulse /= 2; per *= 2; }
    const f = per / beats, group = f * (bt >= 8 || beats === 6 || beats === 9 || beats === 12 ? (beats % 3 === 0 && beats > 3 ? 3 : beats) : beats === 4 ? 2 : beats === 8 ? 4 : beats);
    const full = per * pulse, out = []; let no = 0, key = music.key || 0;
    B.forEach((b, i) => {
      const len = b.b - b.a, n = Math.max(1, Math.ceil(len / pulse - EPS)), first = len < full - EPS && i === 0, k0 = first ? per - n : 0, k = keyAt(music, b.a);
      if (!first) no++;
      const Bt = []; for (let j = 0; j < n; j++) { const t = first ? b.b - (n - j) * pulse : b.a + j * pulse; Bt.push({ t: R(t), e: R(t + pulse), k: k0 + j }); }
      out.push({ a: b.a, b: b.b, n: no, i: b.i, key: k, change: k !== key, beats: Bt, pickup: first }); key = k;
    });
    const all = out.flatMap((b) => b.beats.map((x) => ({ ...x, key: b.key, end: b.b, from: b.a }))), cells = {};
    for (const [row, L] of Object.entries(rows)) {
      cells[row] = all.map((p) => {
        const c = []; let u = 0;
        const at = (t) => { const v = (t - p.t) / pulse * 12, g = [0, 3, 4, 6, 8, 9, 12].reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)); return g; };
        for (const x of L) {
          if (x.e <= p.t + EPS || x.t >= p.e - EPS || x.t >= p.end - EPS && x.t >= p.e - EPS) continue;
          const s = x.t <= p.t + EPS ? 0 : at(x.t), e = x.e >= p.e - EPS ? 12 : at(x.e);
          if (e <= s || s < u) continue;
          if (s > u) c.push({ u, v: s, k: 'r' });
          c.push({ u: s, v: e, k: x.t < p.t - EPS ? 'h' : 'n', x, ...(x.t < p.t - EPS ? {} : syl(x.m, x.dn, p.key, row)) }); u = e;
        }
        if (u < 12) c.push({ u, v: 12, k: 'r' });
        return c;
      });
    }
    return { pulse, per, group, beats, beatType: bt, key: music.key || 0, bars: out, rows: cells, notes: rows, minor: minor(music) };
  }
  /* a tune in a minor key ends on lah in the bass */
  function minor(music) { const L = music.parts.B && music.parts.B.length ? music.parts.B : music.parts.S || []; const n = L[L.length - 1]; if (!n) return false; const k = keyAt(music, n[0]); return ((n[2] - TONIC[k][0]) % 12 + 12) % 12 === 9; }

  /* what is written in one beat: [{ u, pre (the marks before it), s, o, x, k }] */
  function marks(cell) {
    const at = {}; for (const c of cell) at[c.u] = c;
    const over = (u) => cell.find((c) => c.u <= u && u < c.v), out = [];
    const put = (u, pre) => { const c = at[u]; if (c) out.push({ u, pre, k: c.k, s: c.k === 'n' ? c.s : c.k === 'h' ? '–' : '', o: c.k === 'n' ? c.o : 0, x: c.x, v: c.v }); else { const o = over(u); out.push({ u, pre, k: o.k === 'r' ? 'r' : 'h', s: o.k === 'r' ? '' : '–', o: 0, x: o.x, v: o.v }); } };
    if (cell.some((c) => c.u === 4 || c.u === 8)) { put(0, ''); put(4, '‘'); put(8, '‘'); return out; }
    put(0, ''); if (at[3]) put(3, ',');
    if (at[6]) { put(6, '.'); if (at[9]) put(9, ','); }
    else if (at[9]) { if (at[3]) { put(6, '.'); put(9, ','); } else put(9, '.,'); }
    else if (at[3]) put(6, '.');
    return out;
  }
  const cellText = (cell) => marks(cell).map((m) => m.pre + (m.k === 'r' ? (cell.length > 1 ? '0' : '') : m.s + mark(m.o))).join('');

  /* ---------- music -> text ---------- */
  function rowText(ch, row, perLine) {
    let i = 0, out = ''; const C = ch.rows[row];
    ch.bars.forEach((b, bi) => {
      out += b.pickup && !bi ? '' : (bi && !(perLine && bi % perLine === 0) ? ' ' : '') + '|';
      if (b.change) out += `[${keyName(b.key)}]`;
      b.beats.forEach((p, j) => { out += (j ? (p.k % ch.group === 0 ? ' ¦' : ' :') : b.pickup && !bi ? ':' : '') + (C ? cellText(C[i]) : ''); i++; });
      if (perLine && (bi + 1) % perLine === 0 && bi < ch.bars.length - 1) out += ' |\n';
    });
    return out + ' ||';
  }
  function toText(music, title) {
    const ch = chart(music), n = Math.max(1, Math.round(16 / ch.per)), rows = Object.keys(ch.rows), T = rows.map((r) => rowText(ch, r, n).split('\n'));
    let out = `${title ? 'Title: ' + title + '\n' : ''}Key: ${keyName(ch.key)}\nTime: ${ch.beats}/${ch.beatType}\n${ch.per !== ch.beats ? `Beats: ${ch.per}\n` : ''}${music.tempo ? `Tempo: ${music.tempo}\n` : ''}`;
    for (let i = 0; i < T[0].length; i++) out += '\n' + rows.map((r, k) => r + ' ' + T[k][i]).join('\n') + '\n';
    return out;
  }

  /* ---------- text -> music ---------- */
  const LONG = { doh: 'd', ray: 'r', me: 'm', fah: 'f', soh: 's', lah: 'l', te: 't', di: 'de', ri: 're', fi: 'fe', si: 'se', li: 'le', ba: 'fe', taw: 'ta', maw: 'ma', raw: 'ra', law: 'la' };
  const DEG = { d: [0, 0], de: [0, 1], ra: [1, -1], r: [1, 0], re: [1, 1], ma: [2, -1], m: [2, 0], f: [3, 0], fe: [3, 1], sa: [4, -1], s: [4, 0], se: [4, 1], la: [5, -1], l: [5, 0], le: [5, 1], ta: [6, -1], t: [6, 0] };
  const UP = { "'": 1, '’': 1, '′': 1, '^': 1, 1: 1, '¹': 1, '²': 2, 2: 2, '³': 3 }, DOWN = { '₁': 1, '₂': 2, '₃': 3, _: 1, ',': 1 };
  function note(s) {              // 'fe¹' -> { deg, alt, o }
    const m = s.match(/^([a-z]+)(.*)$/i); if (!m) return null; let w = m[1].toLowerCase(); w = LONG[w] || w; const d = DEG[w]; if (!d) return null;
    let o = 0; for (const c of m[2]) { if (UP[c]) o += UP[c]; else if (DOWN[c]) o -= DOWN[c]; else return null; }
    return { deg: d[0], alt: d[1], o };
  }
  /* one beat -> [{ u, v, k, n }] or a string that says what is wrong */
  function beat(src) {
    let s = src.replace(/\s+/g, '').replace(/[—−-]/g, '–').replace(/[`‛´]/g, '‘').replace(/"/g, "''");
    // a comma right after a note is a low octave, unless another note or a held sound follows it in the same half beat
    s = s.replace(/([a-z])(['’¹²³₁₂₃_1]*)(,+)(?=(.?))/gi, (all, a, oct, c, nx) => { const sep = /[a-z–0]/i.test(nx) ? 1 : 0; return a + oct + '₁'.repeat(c.length - sep) + (sep ? ',' : ''); }).replace(/–,(?=$|\.)/g, '–');
    const el = (x, u, v) => { if (x === '' || /^[0x]$/i.test(x)) return { u, v, k: 'r' }; if (/^–+$/.test(x)) return { u, v, k: 'h' }; const n = note(x); return n ? { u, v, k: 'n', n } : x; };
    const go = (L) => L.find((x) => typeof x === 'string') !== undefined ? `“${L.find((x) => typeof x === 'string')}” is not a sol-fa note` : L;
    const th = s.includes('‘') ? s.split('‘') : s.includes('/') ? s.split('/') : null;
    if (th) { if (th.length !== 3) return 'thirds of a beat need three notes, such as d‘r‘m'; return go([el(th[0], 0, 4), el(th[1], 4, 8), el(th[2], 8, 12)]); }
    const H = s.split('.'); if (H.length > 2) return 'too many full stops in one beat';
    const out = [];
    H.forEach((h, i) => {
      const u = i * 6, w = H.length === 1 ? 12 : 6, Q = h.split(',');
      if (Q.length > 2 || (Q.length === 2 && H.length === 1)) { out.push(h); return; }
      if (Q.length === 1) { out.push(el(h, u, u + w)); return; }
      if (Q[0] === '' && i) { const p = out[out.length - 1]; out.push({ u, v: u + 3, k: p && p.k === 'r' ? 'r' : 'h' }); } else out.push(el(Q[0], u, u + 3));
      out.push(el(Q[1], u + 3, u + 6));
    });
    return go(out);
  }
  /* one voice -> { bars: [[beat texts]], keys: { bar: fifths }, half: true when | also marks the medium accent, pickup } */
  function split(text, per, group) {
    const lines = String(text || '').replace(/[‖∥]/g, '||').split(/\n+/).map((x) => x.trim()).filter(Boolean);
    let s = ''; for (const l of lines) s += (s && !/\|$/.test(s) && !/^\|/.test(l) ? '|' : '') + l;
    if (!s) return { bars: [], keys: {} };
    const barred = /^\|/.test(s), med = s.includes('¦'), keys = {};
    let seg = s.replace(/^\|+/, '').replace(/\|+\s*$/, '').split(/\|+/);
    let B = seg.map((x, i) => { const k = x.match(/^\s*\[([^\]]*)\]/); if (k) { const f = keyOf(k[1]); if (f != null) keys[i] = f; x = x.slice(k[0].length); } if (!i && !barred) x = x.replace(/^\s*:/, ''); return x.split(/[:¦]/).map((y) => y.trim()); });
    const n = (k) => B.filter((x) => x.length === k).length;
    if (!med && group < per && n(group) > n(per)) {     // | at every accent: join the pieces into bars
      const P = B, K = { ...keys }; B = []; Object.keys(keys).forEach((k) => delete keys[k]); let cur = [], from = 0;
      const lead = P[0].length < group ? 1 : 0; if (lead) B.push(P[0]);
      for (let i = lead; i < P.length; i++) { if (!cur.length) from = i; if (K[i] != null) keys[B.length] = K[i]; cur = cur.concat(P[i]); if ((i - from + 1) * group >= per || i === P.length - 1) { B.push(cur); cur = []; } }
    }
    return { bars: B, keys };
  }
  /* o = { key: fifths, beats, beatType, per?, tempo, voices: { S: text, ... } } -> { music, problems: [{ row, bar, beat?, text }] } */
  function toMusic(o) {
    const bt = o.beatType || 4, beats = o.beats || 4, per = o.per || beats, pulse = 4 * beats / bt / per;
    const f = per / beats, group = f * (bt >= 8 || beats === 6 || beats === 9 || beats === 12 ? (beats % 3 === 0 && beats > 3 ? 3 : beats) : beats === 4 ? 2 : beats === 8 ? 4 : beats);
    const problems = [], V = {}, rows = Object.keys(o.voices).filter((r) => String(o.voices[r] || '').replace(/[|\s:¦]/g, ''));
    for (const r of rows) V[r] = split(o.voices[r], per, group);
    const count = Math.max(0, ...rows.map((r) => V[r].bars.length)), music = { key: o.key || 0, beats, beatType: bt, tempo: o.tempo || 90, measures: [], parts: { S: [], A: [], T: [], B: [] }, rests: { S: [], A: [], T: [], B: [] }, conf: 1, src: 'print' };
    if (!count) return { music, problems, count: 0 };
    // the length of each bar: what most voices agree on
    const vote = (i) => { const c = {}; let best = per, k = 0; for (const r of rows) { const b = V[r].bars[i]; if (b) { c[b.length] = (c[b.length] || 0) + 1; if (c[b.length] > k || (c[b.length] === k && b.length === per)) { k = c[b.length]; best = b.length; } } } return best; };
    const pick = Math.min(per, vote(0)), last = Math.min(per, vote(count - 1));
    // a bar of another length inside the song is right when all the voices have it
    const agree = Array.from({ length: count }, (_, i) => { const L = rows.map((r) => V[r].bars[i]).filter(Boolean).map((b) => b.length); return (L.length > 1 || rows.length === 1) && L.every((x) => x === L[0]) ? L[0] : per; });
    const len = (i) => (i === 0 && count > 1 && pick < per ? pick : i === count - 1 && last < per ? last : agree[i]);
    const no = (i) => (pick < per && count > 1 ? i : i + 1), keys = {}; for (const r of rows) Object.assign(keys, V[r].keys);
    let t = 0; const start = [], K = []; let key = music.key;
    for (let i = 0; i < count; i++) { if (keys[i] != null) { if (!i) music.key = keys[0]; else if (keys[i] !== key) (music.keys = music.keys || []).push([R(t), keys[i]]); key = keys[i]; } start.push(R(t)); K.push(key); const d = len(i) * pulse; music.measures.push([R(t), R(d), 0, 0, 0, 0, 0, 0, []]); t += d; }
    const end = R(t);
    for (const row of rows) {
      const p = row[0], ev = [], B = V[row].bars;
      if (B.length !== count) problems.push({ row, bar: B.length, text: `has ${B.length} bars, the others have ${count}`, kind: 'count' });
      for (let i = 0; i < count; i++) {
        const b = B[i]; if (!b) { ev.push({ t: start[i], e: R(start[i] + len(i) * pulse), k: 'r' }); continue; }
        if (b.length !== len(i) || (rows.length === 1 && i && i < count - 1 && b.length !== per)) problems.push({ row, bar: no(i), i, text: `has ${b.length} beat${b.length === 1 ? '' : 's'} instead of ${rows.length === 1 ? per : len(i)}` });
        for (let j = 0; j < len(i); j++) {
          const a = start[i] + j * pulse, c = j < b.length ? beat(b[j]) : [{ u: 0, v: 12, k: 'r' }];
          if (typeof c === 'string') { problems.push({ row, bar: no(i), i, beat: j + 1, text: `beat ${j + 1}: ${c}` }); ev.push({ t: a, e: a + pulse, k: 'r' }); continue; }
          for (const x of c) ev.push({ t: a + x.u / 12 * pulse, e: a + x.v / 12 * pulse, k: x.k, n: x.n, key: K[i], i, no: no(i) });
        }
      }
      const N = [], Q = []; let cur = null;             // cur: what is sounding (or silent) now
      for (const e of ev) {
        if (e.k === 'n') { const [dm, ds] = doh(e.key, row), m = dm + 12 * e.n.o + MAJ[e.n.deg] + e.n.alt; cur = { t: e.t, e: e.e, m, dn: ds + 7 * e.n.o + e.n.deg }; N.push(cur); }
        else if (e.k === 'h') { if (cur) cur.e = e.e; else { problems.push({ row, bar: e.no, i: e.i, text: 'a held sound (–) has no note before it' }); cur = null; } }
        else { cur = null; const l = Q[Q.length - 1]; if (l && Math.abs(l[1] - e.t) < EPS && !music.measures.some((m) => Math.abs(m[0] - e.t) < EPS)) l[1] = e.e; else Q.push([e.t, e.e]); }
      }
      const extra = row.length > 1; music.parts[p] = music.parts[p] || []; music.rests[p] = music.rests[p] || [];
      for (const n of N) {        // a note held over a bar line is written as tied notes
        const cut = music.measures.map((m) => m[0]).filter((x) => x > n.t + EPS && x < n.e - EPS), at = [n.t, ...cut, n.e];
        const same = extra && music.parts[p].some((y) => Math.abs(y[0] - n.t) < EPS && Math.abs(y[0] + y[1] - n.e) < EPS);
        music.parts[p].push([R(n.t), R(n.e - n.t), n.m, n.dn, cut.length ? at.slice(1).map((x, i) => R(x - at[i])) : 0, extra ? (same ? 2 : 1) : 0, 0]);
      }
      if (!extra) for (const [a, b] of Q) music.rests[p].push([R(a), R(b - a)]);
    }
    for (const p of Object.keys(music.parts)) music.parts[p].sort((a, b) => a[0] - b[0] || a[5] - b[5]);
    return { music, problems, count, end };
  }
  /* a whole sheet in text -> { title, key, beats, beatType, per, tempo, voices, words }. Lines may start with S A T B (or S2, D, W for words);
     without them every block of four lines is taken as soprano, alto, tenor and bass. */
  function readText(text) {
    const r = { voices: {} }, L = String(text).replace(/\r/g, '').split('\n'); let block = [], any = false; const W = [];
    const add = (v, s) => { r.voices[v] = (r.voices[v] ? r.voices[v] + '\n' : '') + s.trim(); };
    const flush = () => { if (!any && block.length) { const v = block.length >= 4 ? 'SATB' : block.length === 3 ? 'SAT' : block.length === 2 ? 'SA' : 'S'; block.slice(0, 4).forEach((s, i) => add(v[i], s)); } block = []; };
    any = L.some((l) => /^\s*[SATBD]\d?\s*[.)]?(\s|:|\|)/.test(l) && /[:|]/.test(l));
    for (const l of L) {
      let m; if (!l.trim()) { flush(); continue; }
      if ((m = l.match(/^\s*title\s*:\s*(.+)$/i))) { r.title = m[1].trim(); continue; }
      if ((m = l.match(/^\s*tempo\s*:?\s*(\d+)/i))) { r.tempo = +m[1]; continue; }
      if ((m = l.match(/^\s*beats\s*:\s*(\d+)\s*$/i))) { r.per = +m[1]; continue; }
      if ((m = l.match(/(?:^|\s)(?:key|doh\s+is|doh\s*=|do\s*=)\s*:?\s*([A-G]\s*(?:♭|b|♯|#|flat|sharp)?)(?![a-z])/i)) && !/\|/.test(l)) { const k = keyOf(m[1]); if (k != null) { r.key = k; const q = l.match(/(\d+)\s*\/\s*(\d+)/); if (q) { r.beats = +q[1]; r.beatType = +q[2]; } continue; } }
      if ((m = l.match(/^\s*(?:time\s*:?\s*)?(\d+)\s*\/\s*(\d+)\s*$/i))) { r.beats = +m[1]; r.beatType = +m[2]; continue; }
      if ((m = l.match(/^\s*([SATBD]\d?)(?:[.):](?=\s))?(?=\s|:|\|)(.*)$/)) && any) { add(m[1], m[2]); continue; }
      if (/^\s*W\d?\s*[.):]?\s/.test(l)) { W.push(l.replace(/^\s*W\d?\s*[.):]?\s*/, '')); continue; }
      if (!any && /[:|]/.test(l)) block.push(l);
    }
    flush(); if (W.length) r.words = W.join('\n');
    return r;
  }

  /* ---------- words under the notes ---------- */
  /* lyrics = { verses: [[{ i, syl, kind, nl? }]], refrainFrom, voices? }. i = the place of the note in parts.S; nl = the line of words ends here.
     voices = words of another voice alone, such as { D: [[...]] } for a descant, where i counts in the part of that voice.
     As text: Ye-su ka wo ho, one syllable for each note; _ lets a syllable go on over another note, _12 over twelve, ~ sings two words on one note. */
  const cleanVerses = (text) => String(text || '').replace(/\r/g, '').replace(/_(\d{1,3})/g, (m, n) => '_'.repeat(+n)).split(/\n\s*\n/).map((x) => x.trim().replace(/^\d+[.)](?!~)\s*/, '').replace(/[ \t]+-+(?=\s)|-+(?=\s+\S)/g, '-').replace(/-\s+(?=\S)/g, '-').replace(/[ \t]*\n[ \t]*/g, '\n')).filter(Boolean);
  // one place for each moment a voice begins a note, also where the voice divides
  const heads = (music, p) => { const L = []; let t = null; (music.parts[p] || []).forEach((n, i) => { if (t == null || n[0] - t > EPS) { L.push(i); t = n[0]; } }); return L; };
  function placeWords(text, music, part) {
    const H = heads(music, part || 'S'), out = [], counts = [];
    for (const v of cleanVerses(text)) {
      const L = []; let i = 0, n = 0;
      v.split('\n').forEach((line, k, all) => {
        for (const w of line.split(/\s+/)) {
          if (!w) continue; if (/^_+$/.test(w)) { i += w.length; continue; }
          const P = w.split(/(?<=[^-])-(?=[^-]|$)/).filter((x) => x !== '');
          P.forEach((s, k) => { const hold = (s.match(/_+$/) || [''])[0].length, b = s.replace(/_+$/, ''); n++; if (i < H.length) L.push({ i: H[i], syl: b.replace(/~/g, '\u00a0'), kind: P.length === 1 ? 'single' : k === 0 ? 'begin' : k === P.length - 1 ? 'end' : 'middle' }); i += 1 + hold; });
        }
        if (k < all.length - 1 && L.length) L[L.length - 1].nl = 1;
      });
      out.push(L.length ? L : null); counts.push({ used: i, notes: H.length, syllables: n });
    }
    return { lyrics: out.some(Boolean) ? { verses: out, refrainFrom: null } : null, counts };
  }
  const plainWords = (text) => cleanVerses(text).map((v) => v.replace(/~/g, ' ').replace(/(^|\s)_+(?=\s|$)/g, ' ').replace(/_+/g, '').replace(/(\S)-(?=\S)/g, '$1').replace(/[ \t]+/g, ' ').trim());
  function wordsText(lyrics, music, part) {
    const go = (n) => n > 4 ? '_' + n : '_'.repeat(n), V = part && part !== 'S' ? lyrics && lyrics.voices && lyrics.voices[part] : lyrics && lyrics.verses; if (!V) return '';
    const H = heads(music, part || 'S'), at0 = new Map(H.map((i, k) => [i, k]));
    return V.filter(Boolean).map((v) => { let s = '', at = 0; for (const e of v) { const q = at0.has(e.i) ? at0.get(e.i) : e.i, gap = q - at; if (gap > 0) { if (/-$/.test(s)) s = s.slice(0, -1) + go(gap) + '-'; else { const nl = /\n$/.test(s); s = s.replace(/[ \n]$/, '') + go(gap) + (nl ? '\n' : ' '); } } s += e.syl.trim().replace(/\s+/g, '~') + (e.kind === 'begin' || e.kind === 'middle' ? '-' : e.nl ? '\n' : ' '); at = q + 1; } return s.trim(); }).join('\n\n');
  }
  /* the words as they are read: { verses, refrain? }. What only the first stanza has, after all the others have ended, is the refrain */
  const plainVerse = (L) => L.map((e) => e.syl.replace(/\u00a0/g, ' ') + (e.kind === 'begin' || e.kind === 'middle' ? '' : e.nl ? '\n' : ' ')).join('').trim();
  function songWords(lyrics) {
    const V = (lyrics && lyrics.verses || []).filter((v) => v && v.length); if (!V.length) return null;
    if (V.length > 1) {
      const end = Math.max(...V.slice(1).map((L) => L[L.length - 1].i)), more = V[0].filter((e) => e.i > end), rest = V[0].filter((e) => e.i <= end);
      if (more.length >= 5 && rest.length && (more[0].kind === 'single' || more[0].kind === 'begin')) return { verses: [rest, ...V.slice(1)].map(plainVerse), refrain: plainVerse(more) };
    }
    return { verses: V.map(plainVerse) };
  }
  /* the notes were changed: each syllable stays at its moment in the music */
  function moveWords(lyrics, from, to) {
    if (!lyrics) return lyrics;
    const go = (V, p) => {
      const A = heads(from, p), B = heads(to, p), a = from.parts[p] || [], b = to.parts[p] || [], order = new Map(A.map((i, k) => [i, k])), end = (L) => L.reduce((x, n) => Math.max(x, n[0] + n[1]), 0);
      if (!B.length) return null; if (A.length === B.length && A.every((i, k) => Math.abs(a[i][0] - b[B[k]][0]) < EPS || Math.abs(end(a) - end(b)) > EPS)) return V.map((L) => L && L.map((e) => (order.has(e.i) ? { ...e, i: B[order.get(e.i)] } : e)));
      return V.map((L) => { if (!L) return L; const out = []; for (const e of L) { const n = a[e.i]; if (!n) continue; let i = B[0]; for (const q of B) if (Math.abs(b[q][0] - n[0]) < Math.abs(b[i][0] - n[0]) - EPS) i = q; const l = out[out.length - 1]; if (l && l.i >= i) { l.syl += (l.kind === 'begin' || l.kind === 'middle' ? '' : '\u00a0') + e.syl; l.kind = (l.kind === 'middle' || l.kind === 'end') ? (e.kind === 'begin' || e.kind === 'middle' ? 'middle' : 'end') : (e.kind === 'begin' || e.kind === 'middle' ? 'begin' : 'single'); if (e.nl) l.nl = 1; } else out.push({ ...e, i }); } return out.length ? out : null; });
    };
    const out = { ...lyrics, verses: go(lyrics.verses || [], 'S') || [] };
    if (lyrics.voices) { out.voices = {}; for (const p of Object.keys(lyrics.voices)) { const V = go(lyrics.voices[p], p); if (V) out.voices[p] = V; } if (!Object.keys(out.voices).length) delete out.voices; }
    return out;
  }

  return { chart, marks, mark, cellText, rowText, toText, toMusic, readText, beat, split, syl, keyName, keyOf, placeWords, plainWords, wordsText, songWords, plainVerse, moveWords, heads, bars, doh };
})();
if (typeof module !== 'undefined') module.exports = Solfa;
