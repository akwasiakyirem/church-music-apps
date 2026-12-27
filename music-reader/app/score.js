/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   The author uses the same file in SDA Hymnal Studio under other terms. */
/* ScoreXML: turns the app's hymn music (S/A/T/B note lists in quarter notes)
   into a two-staff MusicXML piano score that Verovio can engrave in any key.
   Every note gets an id "<part><index>" (e.g. "S12") so playback can light it up. */
const ScoreXML = (() => {
  const DIV = 24;                                   // divisions per quarter
  const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const STEP_PC = [0, 2, 4, 5, 7, 9, 11];
  const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

  // spelling of the 12 pitch classes for a key signature (fifths)
  function spelling(fifths) {
    const acc = {}; STEPS.forEach((s) => { acc[s] = 0; });
    if (fifths > 0) SHARP_ORDER.slice(0, fifths).forEach((s) => { acc[s] = 1; });
    if (fifths < 0) SHARP_ORDER.slice().reverse().slice(0, -fifths).forEach((s) => { acc[s] = -1; });
    const map = {};
    STEPS.forEach((s, i) => { map[(STEP_PC[i] + acc[s] + 12) % 12] = [s, acc[s]]; });
    // chromatic notes: raise a scale step in sharp keys (and C), lower one in flat keys,
    // but prefer the common chromatic spellings (♭7, ♯4, ♯5, ♯1, ♯2 relative to the key)
    for (let pc = 0; pc < 12; pc++) {
      if (map[pc]) continue;
      const below = (pc + 11) % 12, above = (pc + 1) % 12;
      const up = map[below] && [map[below][0], map[below][1] + 1];
      const dn = map[above] && [map[above][0], map[above][1] - 1];
      const tonic = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5][(fifths + 12) % 12];
      const rel = (pc - tonic + 12) % 12;
      let pick = fifths < 0 ? (dn || up) : (up || dn);
      if (rel === 10 && dn) pick = dn;            // ♭7 (e.g. B♭ in C)
      if ((rel === 6 || rel === 8 || rel === 1) && up && Math.abs(up[1]) <= 1) pick = up; // ♯4, ♯5, ♯1
      if (Math.abs(pick[1]) > 1) pick = pick === up ? dn : up;
      map[pc] = pick;
    }
    return map;
  }

  // note values that can be written without ties: [divisions, type, dots, tuplet]
  const VALUES = [
    [144, 'whole', 1], [96, 'whole', 0], [72, 'half', 1], [48, 'half', 0], [36, 'quarter', 1],
    [24, 'quarter', 0], [18, 'eighth', 1], [12, 'eighth', 0], [9, '16th', 1], [6, '16th', 0], [3, '32nd', 0],
  ];
  const TRIP = { 32: 'half', 16: 'quarter', 8: 'eighth', 4: '16th' };

  // split a duration into writable pieces, respecting the beat grid
  function pieces(start, dur, beatDiv) {
    const out = [];
    let pos = start, left = dur;
    let guard = 0;
    while (left > 0 && guard++ < 32) {
      if (TRIP[left] && left < beatDiv * 2 && (pos % 8 === 0 || pos % 4 === 0) && !VALUES.some((v) => v[0] === left)) {
        out.push([left, TRIP[left], 0, true]); pos += left; left = 0; break;
      }
      // largest value that fits and does not cross a beat boundary awkwardly
      let chosen = null;
      for (const v of VALUES) {
        if (v[0] > left) continue;
        const inBeat = pos % beatDiv;
        if (inBeat !== 0 && inBeat + v[0] > beatDiv && v[0] !== left) continue;
        chosen = v; break;
      }
      if (!chosen) {
        const t = Object.keys(TRIP).map(Number).sort((a, b) => b - a).find((d) => d <= left);
        if (t) { out.push([t, TRIP[t], 0, true]); pos += t; left -= t; continue; }
        out.push([left, '32nd', 0, false]); break;
      }
      out.push([chosen[0], chosen[1], chosen[2], false]); pos += chosen[0]; left -= chosen[0];
    }
    return out;
  }

  const KIND = {
    '': ['major', ''], m: ['minor', 'm'], 7: ['dominant', '7'], maj7: ['major-seventh', 'maj7'], m7: ['minor-seventh', 'm7'],
    dim: ['diminished', 'dim'], dim7: ['diminished-seventh', 'dim7'], m7b5: ['half-diminished', 'm7b5'], aug: ['augmented', '+'],
    sus4: ['suspended-fourth', 'sus4'], sus2: ['suspended-second', 'sus2'], 6: ['major-sixth', '6'], m6: ['minor-sixth', 'm6'], 9: ['dominant-ninth', '9'],
  };

  /* ---- hymns read from the printed page (music.src === 'print') ----
     note = [start, length, midi, diatonic step (C0 = 0), written pieces | 0, layer, 1 = a sharp, flat or natural is printed here]
     pieces: the printed values of tied notes, e.g. [2, 1]; layer 1 = a second line with its own stems,
     2 = a chord note drawn on the stem of the outer part. Nothing is guessed: rests appear only where they are printed. */
  const PC7 = [0, 2, 4, 5, 7, 9, 11];
  const printed = (music) => music.src === 'print';
  const written = (n) => [STEPS[n[3] % 7], n[2] - 12 * (Math.floor(n[3] / 7) + 1) - PC7[n[3] % 7], Math.floor(n[3] / 7)];
  const EXTRA = [[84, 'half', 2], [42, 'quarter', 2], [21, 'eighth', 2]];
  let alias = new Map();
  function buildPrinted(music, opts) {
    const fifths = music.key || 0, beats = music.beats || 4, bt = music.beatType || 4;
    const D = (q) => Math.round(q * DIV), full = Math.round(DIV * 4 * beats / bt);
    alias = new Map();
    // a bar that runs over the end of a line is one bar
    const ms = [];
    let open = false;
    for (const m of music.measures) {
      if (open) ms[ms.length - 1].b = D(m[0] + m[1]); else ms.push({ a: D(m[0]), b: D(m[0] + m[1]) });
      open = !!m[9];
    }
    // every printed note head: { p, i, s, e, first, tieIn, tieOut }
    const heads = [];
    for (const p of 'DSATB') (music.parts[p] || []).forEach((n, i) => {
      const segs = n[4] || [n[1]]; let t = n[0];
      segs.forEach((d, j) => { heads.push({ id: p + i, p, i, n, s: D(t), e: D(t + d), j, tieIn: j > 0, tieOut: j < segs.length - 1, w: written(n), lay: n[5] || 0 }); t += d; });
    });
    const rests = [];
    for (const p of 'DSATB') for (const [t, d] of ((music.rests || {})[p] || [])) rests.push({ p, s: D(t), e: D(t + d) });
    const lyr = {};
    const under = (p, V) => (V || []).forEach((v, k) => { if (v) for (const e of v) (lyr[p + e.i] = lyr[p + e.i] || [])[k] = e; });
    if (opts.lyrics) { under('S', opts.lyrics.verses); for (const p of Object.keys(opts.lyrics.voices || {})) under(p, opts.lyrics.voices[p]); }
    const chords = opts.chords || [], spell = spelling(fifths);
    // the key printed at each bar (a few hymns change key on the way)
    let sig = fifths;
    const keyAt = (t) => (music.keys || []).reduce((k, x) => (D(x[0]) <= t ? x[1] : k), fifths);
    let ci, hi, ri, xml = '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="3.1"><part-list>' + (music.parts.D ? '<score-part id="P0"><part-name print-object="no">Descant</part-name></score-part>' : '') + '<score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list>';
    heads.sort((x, y) => x.s - y.s); rests.sort((x, y) => x.s - y.s);
    // a descant or solo printed above the choir: a part of its own, on one staff, with the chord names over it
    if (music.parts.D) part('P0', [[1, 'D', '']], chords);
    part('P1', [[1, 'S', 'A'], [2, 'T', 'B']], music.parts.D ? [] : chords);
    return xml + '</score-partwise>';

    function part(id, staves, chords) {
    ci = hi = ri = 0; sig = fifths; xml += `<part id="${id}">`;
    ms.forEach((m, mi) => {
      const len = m.b - m.a, H = [], R = [];
      while (hi < heads.length && heads[hi].s < m.b) H.push(heads[hi++]);
      while (ri < rests.length && rests[ri].s < m.b) R.push(rests[ri++]);
      xml += `<measure number="${mi + 1}"${len < full ? ' implicit="yes"' : ''}>`;
      if (mi === 0) xml += `<attributes><divisions>${DIV}</divisions><key><fifths>${fifths}</fifths></key><time${music.noTime ? ' print-object="no"' : ''}><beats>${beats}</beats><beat-type>${bt}</beat-type></time><staves>${staves.length}</staves><clef number="1"><sign>G</sign><line>2</line></clef>${staves[1] ? '<clef number="2"><sign>F</sign><line>4</line></clef>' : ''}</attributes>`;
      else if (keyAt(m.a) !== sig) xml += `<attributes><key><fifths>${keyAt(m.a)}</fifths></key></attributes>`;
      sig = keyAt(m.a);
      const hs = [];
      while (ci < chords.length && D(chords[ci].t) < m.b) { if (D(chords[ci].t) >= m.a) hs.push(chords[ci]); ci++; }
      let first = true;
      for (const [staff, up, dn] of staves) {
        const mine = H.filter((h) => h.p === up || h.p === dn);
        // sharps, flats and naturals: left to right, both voices together
        const state = {};
        mine.slice().sort((x, y) => x.s - y.s || y.n[3] - x.n[3]).forEach((h) => {
          if (h.tieIn) return;
          const [step, alter, oct] = h.w, k = step + oct;
          if (h.n[6] || alter !== (k in state ? state[k] : keyAlt(step))) h.acc = true;
          state[k] = alter;
        });
        const outer = staff === 1 ? up : dn, voices = [[], [], [], []];      // up stems, down stems, second lines
        const put = (v, h, rest) => {
          let it = voices[v].find((x) => x.s === h.s && !!x.rest === !!rest);
          if (it) { if (it.e !== h.e) return false; } else if (!rest && voices[v].some((x) => !x.rest && x.s < h.e && h.s < x.e)) return false; else voices[v].push(it = { s: h.s, e: h.e, hs: [], rest });
          if (!rest) it.hs.push(h);
          return true;
        };
        const later = [];
        for (const h of mine) {
          const v = h.lay === 1 ? (h.p === up ? 2 : 3) : (h.lay === 2 ? outer : h.p) === up ? 0 : 1;
          if (!put(v, h)) later.push(h);
        }
        for (const h of later) if (!put(h.p === up ? 2 : 3, h)) put(h.p === up ? 3 : 2, h);
        for (const r of R) if (r.p === up || r.p === dn) put(r.p === up ? 0 : 1, r, true);
        // both voices move together: one stem, as printed
        const A = voices[0], B = voices[1], beat = bt === 8 && beats % 3 === 0 ? 36 : 24, join = new Map(), lone = new Set();
        for (const x of A) { const y = B.find((z) => z.s === x.s && z.e === x.e && !!z.rest === !!x.rest); if (y) join.set(x, y); }
        const joined = new Set(join.values());
        for (const x of [...A, ...B]) if (x.e - x.s < 24 && !x.rest && !join.has(x) && !joined.has(x)) lone.add(Math.floor((x.s - m.a) / beat));
        for (const [x, y] of join) {
          if (!x.rest && x.e - x.s < 24 && lone.has(Math.floor((x.s - m.a) / beat))) continue;      // keep a beam in one voice
          for (const h of y.hs) {
            const twin = x.hs.find((g) => g.n[3] === h.n[3] && g.n[2] === h.n[2]);
            if (twin && twin.tieIn === h.tieIn && twin.tieOut === h.tieOut) { if (!h.tieIn) alias.set(h.id, twin.id); } else if (twin) { twin.tieIn = twin.tieIn || h.tieIn; twin.tieOut = twin.tieOut || h.tieOut; if (!h.tieIn) alias.set(h.id, twin.id); } else x.hs.push(h);
          }
          x.both = true; B.splice(B.indexOf(y), 1);
        }
        if (!dn) for (const x of A) x.both = true;
        voices.forEach((v, k) => {
          if (!v.length && k) return;
          if (!first) xml += `<backup><duration>${len}</duration></backup>`;
          first = false;
          xml += voiceXml(v.sort((x, y) => x.s - y.s), m, (staff - 1) * 4 + k + 1, staff, k % 2 ? 'down' : 'up', k === 0 && staff === 1 ? hs : []);
        });
      }
      if (mi === ms.length - 1) xml += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
      xml += '</measure>';
    });
    xml += '</part>';
    }

    function keyAlt(step) {
      if (sig > 0 && SHARP_ORDER.slice(0, sig).includes(step)) return 1;
      if (sig < 0 && SHARP_ORDER.slice().reverse().slice(0, -sig).includes(step)) return -1;
      return 0;
    }
    function voiceXml(items, m, voice, staff, stem, harm) {
      let out = '', pos = m.a, hk = 0, acc = 0, on = false;
      const flat = [];
      for (const it of items) {
        if (it.s < pos) continue;
        if (it.s > pos) flat.push({ skip: it.s - pos, s: pos });
        const d = it.e - it.s, whole = it.rest && it.s === m.a && it.e === m.b;
        const one = whole ? [d, 'whole', 0] : VALUES.concat(EXTRA).find((v) => v[0] === d) || (TRIP[d] ? [d, TRIP[d], 0, true] : null);
        const segs = one ? [one] : pieces(it.s - m.a, d, 24);
        let s = it.s;
        segs.forEach((sg, j) => { flat.push({ it, sg, s, j, last: j === segs.length - 1, whole }); s += sg[0]; });
        pos = it.e;
      }
      if (pos < m.b) flat.push({ skip: m.b - pos, s: pos });
      flat.forEach((f, x) => {                       // triplet groups
        if (f.skip || !f.sg[3]) { on = false; acc = 0; return; }
        f.t0 = !on; on = true; acc += f.sg[0];
        const nx = flat[x + 1];
        if (acc % 24 === 0 || !nx || nx.skip || !nx.sg[3]) { f.t1 = true; on = false; acc = 0; }
      });
      const beat = bt === 8 && beats % 3 === 0 ? 36 : 24, marks = (d) => (d >= 24 || d === 16 ? 0 : d >= 12 || d === 8 ? 1 : d >= 6 || d === 4 ? 2 : 3), shift = m.b - m.a < full && m === ms[0] ? full - (m.b - m.a) : 0;
      const can = (f) => f && !f.skip && !f.it.rest && marks(f.sg[0]) > 0, at = (f) => Math.floor((f.s - m.a + shift) / beat);
      flat.forEach((f, x) => {                       // eighths and shorter inside one beat share a beam
        if (!can(f)) return;
        const pv = flat[x - 1], nx = flat[x + 1], L = can(pv) && at(pv) === at(f), R = can(nx) && at(nx) === at(f), k = marks(f.sg[0]);
        f.beam = '';
        if (!L && !R) return;
        for (let b = 1; b <= k; b++) { const l = L && marks(pv.sg[0]) >= b, r = R && marks(nx.sg[0]) >= b; f.beam += `<beam number="${b}">${l && r ? 'continue' : l ? 'end' : r ? 'begin' : L ? 'backward hook' : 'forward hook'}</beam>`; }
      });
      for (const f of flat) {
        const d = f.skip || f.sg[0];
        while (hk < harm.length && D(harm[hk].t) < f.s + d) { out += harmony(harm[hk], Math.max(0, D(harm[hk].t) - f.s), spell); hk++; }
        if (f.skip) { out += `<forward><duration>${d}</duration><voice>${voice}</voice><staff>${staff}</staff></forward>`; continue; }
        const { it, sg, j, last } = f;
        (it.rest ? [null] : it.hs.slice().sort((x, y) => x.n[3] - y.n[3])).forEach((h, gi) => {
          out += '<note' + (h ? ` id="${h.id}${h.j || j ? `_${h.j * 4 + j}` : ''}"` : '') + '>' + (gi ? '<chord/>' : '');
          if (!h) out += f.whole ? '<rest measure="yes"/>' : '<rest/>';
          else out += `<pitch><step>${h.w[0]}</step>${h.w[1] ? `<alter>${h.w[1]}</alter>` : ''}<octave>${h.w[2]}</octave></pitch>`;
          out += `<duration>${sg[0]}</duration>`;
          const stop = h && (j > 0 || h.tieIn), start = h && (!last || h.tieOut);
          if (stop) out += '<tie type="stop"/>';
          if (start) out += '<tie type="start"/>';
          out += `<voice>${voice}</voice><type>${sg[1]}</type>` + '<dot/>'.repeat(sg[2]);
          if (h && h.acc && j === 0) out += `<accidental>${{ '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' }[h.w[1]]}</accidental>`;
          if (sg[3]) out += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
          if (h && !it.both) out += `<stem>${stem}</stem>`;
          out += `<staff>${staff}</staff>` + (h && !gi ? f.beam || '' : '');
          const tup = gi ? '' : (f.t0 ? '<tuplet type="start" bracket="yes"/>' : '') + (f.t1 ? '<tuplet type="stop"/>' : '');
          if (stop || start || tup) out += '<notations>' + (stop ? '<tied type="stop"/>' : '') + (start ? '<tied type="start"/>' : '') + tup + '</notations>';
          if (h && h.j === 0 && j === 0 && lyr[h.id]) lyr[h.id].forEach((e, v) => { if (e) out += `<lyric number="${v + 1}"><syllabic>${e.kind}</syllabic><text>${esc(e.syl)}</text></lyric>`; });
          out += '</note>';
        });
      }
      return out;
    }
  }
  function harmony(ch, offset, spell) {
    const [rs, ra] = spell[ch.root], k = KIND[ch.kind] || KIND[''];
    let x = '<harmony print-frame="no"><root><root-step>' + rs + '</root-step>' + (ra ? `<root-alter>${ra}</root-alter>` : '') + `</root><kind text="${k[1]}">${k[0]}</kind>`;
    if (ch.bass != null) { const [bs, ba] = spell[ch.bass]; x += `<bass><bass-step>${bs}</bass-step>${ba ? `<bass-alter>${ba}</bass-alter>` : ''}</bass>`; }
    return x + (offset ? `<offset>${offset}</offset>` : '') + '</harmony>';
  }

  /* the notes as written: times on the engraving grid (divisions), slivers left out */
  function grid(music) {
    const parts = {};
    for (const p of 'SATB') parts[p] = tidy((music.parts[p] || []).map((n, i) => ({ s: snap(n[0]), e: snap(n[0] + n[1]), m: n[2], i, p })));
    // snap to the 16th grid, or to the triplet grid when that is clearly closer
    function snap(q) {
      const a = Math.round(q * 4) / 4, b = Math.round(q * 3) / 3;
      return Math.round((Math.abs(b - q) < 0.03 && Math.abs(a - q) > 0.06 ? b : a) * DIV);
    }
    // played (MIDI) notes are often released early: write them legato as printed,
    // and drop grace-like slivers
    function tidy(list) {
      const out = list.filter((n) => n.e - n.s >= DIV / 8 || list.length < 3);
      out.forEach((n, k) => {
        if (n.e <= n.s) n.e = n.s + DIV / 4;
        const nx = out[k + 1];
        // released early (as played): hold until the next note, as printed
        if (nx && nx.s > n.e && nx.s - n.e <= DIV && (nx.s - n.e <= DIV / 2 || n.e - n.s < 0.6 * (nx.s - n.s))) n.e = nx.s;
        if (nx && n.e > nx.s) n.e = nx.s;
      });
      return out.filter((n) => n.e > n.s);
    }
    return parts;
  }
  /* id -> written start (quarter notes) of every note that is drawn */
  function drawn(music) {
    if (printed(music)) { const all = new Map(); for (const p of 'DSATB') (music.parts[p] || []).forEach((n, i) => all.set(p + i, n[0])); return all; }
    const out = new Map(), parts = grid(music);
    for (const p of 'SATB') for (const n of parts[p]) out.set(n.p + n.i, n.s / DIV);
    return out;
  }

  /* music: app music JSON. opts: { lyrics: HymnLyrics result|null, chords: [{t,root,kind,bass}]|null } */
  function build(music, opts = {}) {
    if (printed(music)) return buildPrinted(music, opts);
    alias = new Map();
    const fifths = music.key || 0;
    const spell = spelling(fifths);
    const beats = music.beats || 4, bt = music.beatType || 4;
    const compound = bt === 8 && beats % 3 === 0;
    const beatDiv = compound ? 36 : Math.round(DIV * 4 / bt);
    // bars for engraving: the printed bar list, unless its lengths disagree with the time
    // signature (bad bar lines in the source); then re-bar regularly from the pickup
    let ms = music.measures;
    const full = beats * 4 / bt;
    const odd = ms.slice(1, -1).filter((m) => Math.abs(m[1] - full) > 0.01).length;
    if (odd && ms.length) {
      const end = ms[ms.length - 1][0] + ms[ms.length - 1][1];
      let pick = ms[0][1] % full; if (pick < 0.01 || full - pick < 0.01) pick = 0;
      ms = []; let t = 0;
      if (pick) { ms.push([0, pick]); t = pick; }
      while (t < end - 0.01) { const d = Math.min(full, end - t); ms.push([t, d]); t += d; }
    }
    const toD = (q) => Math.round(q * DIV);
    // lyrics by S index
    const lyr = {};
    if (opts.lyrics && opts.lyrics.verses) {
      opts.lyrics.verses.forEach((v, k) => { if (v) for (const e of v) (lyr[e.i] = lyr[e.i] || [])[k] = e; });
    }
    const parts = grid(music);

    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="3.1"><part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list><part id="P1">';
    const chords = opts.chords || [];
    let ci = 0;
    let lastTs = null;
    ms.forEach((m, mi) => {
      const ms0 = toD(m[0]), ms1 = toD(m[0] + m[1]);
      const len = ms1 - ms0;
      xml += `<measure number="${mi + 1}"${mi === 0 && len < beats * Math.round(DIV * 4 / bt) ? ' implicit="yes"' : ''}>`;
      if (mi === 0) {
        xml += `<attributes><divisions>${DIV}</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${bt}</beat-type></time><staves>2</staves>` +
          '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
        lastTs = beats + '/' + bt;
      }
      // chord symbols in this bar
      const hs = [];
      while (ci < chords.length && toD(chords[ci].t) < ms1) { if (toD(chords[ci].t) >= ms0) hs.push(chords[ci]); ci++; }
      let first = true;
      for (const [staff, voices] of [[1, ['S', 'A']], [2, ['T', 'B']]]) {
        const evs = voices.map((p) => slice(parts[p], ms0, ms1));
        // sharps, flats and naturals are decided note by note from left to right, both voices together
        const acc = {}, shown = new Set();
        evs.flat().filter((ev) => ev.n && !ev.tieIn).sort((x, y) => x.s - y.s || 'SATB'.indexOf(x.n.p) - 'SATB'.indexOf(y.n.p)).forEach(({ n }) => {
          const [step, alter, oct] = pitch(n.m), k = step + oct;
          if (alter !== (k in acc ? acc[k] : keyAlter(step))) shown.add(n);
          acc[k] = alter;
        });
        // same rhythm in both voices → write as chords in one voice (cleaner, like a hymnal)
        const same = evs[0].length && evs[0].length === evs[1].length && evs[0].every((a, k) => a.s === evs[1][k].s && a.e === evs[1][k].e && a.n && evs[1][k].n && a.tieIn === evs[1][k].tieIn && a.tieOut === evs[1][k].tieOut);
        const streams = same ? [[evs[0], evs[1]]] : [[evs[0]], [evs[1]]];
        streams.forEach((st, si) => {
          if (!first) xml += `<backup><duration>${len}</duration></backup>`;
          first = false;
          const voice = staff === 1 ? 1 + si : 3 + si;
          const stem = same ? '' : si === 0 ? 'up' : 'down';
          xml += writeVoice(st, ms0, voice, staff, stem, shown, staff === 1 && si === 0 ? hs : []);
        });
      }
      if (mi === ms.length - 1) xml += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
      xml += '</measure>';
    });
    xml += '</part></score-partwise>';
    return xml;

    // events of one part inside [a,b): notes (clipped, with tie flags) and rests filling the gaps
    function slice(list, a, b) {
      const out = []; let pos = a;
      for (const n of list) {
        if (n.e <= a || n.s >= b) continue;
        const s = Math.max(a, n.s), e = Math.min(b, n.e);
        if (s < pos) continue;                      // overlapping note (bad data): skip
        if (s > pos) out.push({ s: pos, e: s });
        out.push({ s, e, n, tieIn: n.s < a, tieOut: n.e > b });
        pos = e;
      }
      if (pos < b) out.push({ s: pos, e: b });
      return out;
    }

    function writeVoice(streams, ms0, voice, staff, stem, shown, harm) {
      let out = '';
      const main = streams[0];
      let hk = 0;
      const flat = [];
      main.forEach((ev, k) => { const segs = pieces(ev.s - ms0, ev.e - ev.s, beatDiv); segs.forEach((sg, j) => flat.push({ ev, k, sg, j, segs })); });
      // triplet groups need explicit start/stop marks or engravers time them as plain notes
      let inGrp = false, tacc = 0;
      flat.forEach((f, x) => {
        if (!f.sg[3]) { inGrp = false; tacc = 0; return; }
        f.tStart = !inGrp; inGrp = true; tacc += f.sg[0];
        const nx = flat[x + 1];
        if (!nx || !nx.sg[3] || tacc % 24 === 0 || tacc % 32 === 0) { f.tStop = true; inGrp = false; tacc = 0; }
      });
      let lastEv = null, pos = 0;
      flat.forEach(({ ev, k, sg, j, segs, tStart: tupS, tStop: tupE }) => {
        if (ev !== lastEv) { pos = ev.s; lastEv = ev; }
        {
          while (hk < harm.length && Math.round(harm[hk].t * DIV) < pos + sg[0]) {
            out += harmonyXml(harm[hk], Math.max(0, Math.round(harm[hk].t * DIV) - pos)); hk++;
          }
          const isRest = !ev.n;
          const group = isRest ? [null] : streams.map((st) => st[k].n);
          group.forEach((n, gi) => {
            out += '<note' + (n && j === 0 && gi < 9 ? ` id="${n.p}${n.i}"` : n ? ` id="${n.p}${n.i}_${j}"` : '') + (isRest && voice % 2 === 0 ? ' print-object="no"' : '') + '>';
            if (gi > 0) out += '<chord/>';
            if (isRest) out += '<rest/>';
            else {
              const [step, alter, oct] = pitch(n.m);
              out += `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch>`;
            }
            out += `<duration>${sg[0]}</duration>`;
            const tStart = n && (j > 0 || ev.tieIn), tStop = n && (j < segs.length - 1 || ev.tieOut);
            if (tStart) out += '<tie type="stop"/>';
            if (tStop) out += '<tie type="start"/>';
            out += `<voice>${voice}</voice><type>${sg[1]}</type>` + '<dot/>'.repeat(sg[2]);
            if (n) {
              const alter = pitch(n.m)[1];
              if (j === 0 && !ev.tieIn && shown.has(n)) out += `<accidental>${{ '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' }[alter]}</accidental>`;
            }
            if (sg[3]) out += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
            if (stem && n) out += `<stem>${stem}</stem>`;
            out += `<staff>${staff}</staff>`;
            const tupX = gi === 0 ? (tupS ? '<tuplet type="start" bracket="yes"/>' : '') + (tupE ? '<tuplet type="stop"/>' : '') : '';
            if (tStart || tStop || tupX) out += '<notations>' + (tStart ? '<tied type="stop"/>' : '') + (tStop ? '<tied type="start"/>' : '') + tupX + '</notations>';
            if (n && n.p === 'S' && j === 0 && !ev.tieIn && lyr[n.i]) {
              lyr[n.i].forEach((e, v) => { if (e) out += `<lyric number="${v + 1}"><syllabic>${e.kind}</syllabic><text>${esc(e.syl)}</text></lyric>`; });
            }
            out += '</note>';
          });
          pos += sg[0];
        }
      });
      return out;
    }

    function keyAlter(step) {
      const k = fifths;
      if (k > 0 && SHARP_ORDER.slice(0, k).includes(step)) return 1;
      if (k < 0 && SHARP_ORDER.slice().reverse().slice(0, -k).includes(step)) return -1;
      return 0;
    }
    function pitch(midi) {
      const [step, alter] = spell[midi % 12];
      const pc = STEP_PC[STEPS.indexOf(step)];
      const oct = Math.round((midi - alter - pc) / 12) - 1;
      return [step, alter, oct];
    }
    function harmonyXml(ch, offset) { return harmony(ch, offset, spell); }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* the name a note has in the drawn score: midi as stored, moved from one key to another */
  function noteName(midi, fifths, keyTo, semis, dn) {
    const T = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'], F = ['C', 'F', 'B♭', 'E♭', 'A♭', 'D♭', 'G♭', 'C♭'], from = fifths < 0 ? F[-fifths] : T[fifths];
    const [step, alter0] = dn != null ? written([0, 0, midi, dn]) : spelling(fifths)[midi % 12];
    let i = STEPS.indexOf(step), alter = alter0;
    if (semis) { i = (i + STEPS.indexOf(keyTo[0]) - STEPS.indexOf(from[0]) + 7) % 7; alter = ((midi + semis - STEP_PC[i]) % 12 + 18) % 12 - 6; }
    return STEPS[i] + ({ '-2': '♭♭', '-1': '♭', 0: '', 1: '♯', 2: '♯♯' }[alter] || '');
  }

  return { build, spelling, grid, drawn, noteName, idOf: (id) => alias.get(id) || id };
})();
if (typeof module !== 'undefined') module.exports = ScoreXML;
