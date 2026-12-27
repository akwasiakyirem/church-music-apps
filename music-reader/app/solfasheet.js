/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   The author uses the same file in SDA Hymnal Studio under other terms. */
/* Sol-fa laid out as print does, and music as PDF pages. Copyright (C) 2026 Emmanuel Akyirem. */
'use strict';

/* Lays the sol-fa out as print does: S and A, the words, then T and B; one column for each beat. */
const SolfaSheet = {
  FONT: "HymnSans, 'Noto Sans', 'Segoe UI', Roboto, Arial, sans-serif",
  _w: new Map(),
  fonts() { return (this._f = this._f || Promise.all([400, 600, 700].map((w) => document.fonts.load(`${w} 20px HymnSans`, 'dɔ'))).catch(() => {})); },
  tw(s, size, bold) {
    if (!s) return 0; const k = (bold ? 'b' : 'n') + s; let w = this._w.get(k);
    if (w == null) { this._c = this._c || document.createElement('canvas').getContext('2d'); this._c.font = `${bold ? 700 : 400} 100px ${this.FONT}`; w = this._c.measureText(s).width / 100; this._w.set(k, w); }
    return w * size;
  },
  /* -> { w, h, systems: [{ y, h, a, b, items }] } ; item = text { x, y, s, z, b, c, t, e, p, mk } | line { x, y, x2, y2, lw } | hit { x, y, w, h, t } */
  make(music, o) {
    const ch = Solfa.chart(music), F = o.size, W = o.width, lyr = o.lyrics && o.lyrics.verses ? o.lyrics.verses.slice() : [], nv = Math.max(lyr.length, 1), own = o.lyrics && o.lyrics.voices || {};
    // rows of words: the stanzas first, then the words of a voice alone, which stand under that voice
    const rowsW = lyr.map((v) => ({ p: 'S', v })), under = { D: [], B: [] }; while (rowsW.length < nv) rowsW.push({ p: 'S', v: null });
    for (const p of ['D', 'B']) (own[p] || []).forEach((v) => { if (v) { under[p].push(rowsW.length); rowsW.push({ p, v }); } });
    const left = F * 1.5, right = F * 0.3, lz = F * 0.86, rh = F * 1.55, lh = lz * 1.36, beats = [];
    ch.bars.forEach((b, bi) => b.beats.forEach((p, j) => beats.push({ ...p, bar: bi, j, end: b.b })));
    // where the syllables stand: at the beat and the part of the beat of their note
    const syl = beats.map(() => []), all = rowsW.map((r, k) => ({ ...r, k })).concat((own.A || []).slice(0, 1).map((v) => ({ p: 'A', v, k: 0 })));
    all.forEach(({ p, v, k }) => (v || []).forEach((e) => { const n = (music.parts[p] || [])[e.i]; if (!n) return; let q = beats.findIndex((p) => n[0] < p.e - 1e-3); if (q < 0) return; const u = Math.max(0, Math.min(11, Math.round((n[0] - beats[q].t) / ch.pulse * 12))); syl[q].push({ k, u, s: e.syl + (e.kind === 'begin' || e.kind === 'middle' ? '-' : ''), w: this.tw(e.syl, lz) + (e.kind === 'begin' || e.kind === 'middle' ? this.tw('-', lz) : lz * 0.3) }); }));
    const rows = Object.keys(ch.rows), mk = {}; for (const r of rows) mk[r] = ch.rows[r].map((c) => Solfa.marks(c));
    const pad = F * 0.62, tail = F * 0.34, tok = (m) => this.tw(m.s, F, 1) + (m.o ? F * 0.36 : 0);
    // width of each beat
    const need = beats.map((p, q) => {
      let w = F * 1.7;
      for (const r of rows) { const M = mk[r][q]; M.forEach((m, i) => { const nx = M[i + 1], du = ((nx ? nx.u : 12) - m.u) / 12; w = Math.max(w, (tok(m) + (nx ? F * 0.5 : tail)) / du + pad); }); }
      return w;
    });
    // the words may ask for more room; bars are kept whole, so each bar is measured by itself
    const bar = ch.bars.map((b, bi) => {
      const Q = beats.map((p, q) => q).filter((q) => beats[q].bar === bi), w = Q.map((q) => need[q]), at = (i, u, x) => x[i] + pad * 0.9 + u / 12 * (w[i] - pad);
      const run = rowsW.map((v, k) => Q.flatMap((q, i) => syl[q].filter((s) => s.k === k).sort((a, b) => a.u - b.u).map((s) => ({ i, u: s.u, w: s.w })))).filter((v) => v.length);
      for (let go = 0, more = true; more && go < 30; go++) {
        more = false;
        for (const v of run) v.forEach((s, n) => {
          const x = [0]; w.forEach((q) => x.push(x[x.length - 1] + q)); const nx = v[n + 1], miss = at(s.i, s.u, x) + s.w - (nx ? at(nx.i, nx.u, x) : x[w.length] + pad * 0.5);
          if (miss > 0.05) { w[s.i] += nx && nx.i === s.i ? miss * 12 / (nx.u - s.u) : miss / (1 - s.u / 12); more = true; }
        });
      }
      return { Q, w, sum: w.reduce((a, c) => a + c, 0) };
    });
    const room = W - left - right, widest = Math.max(...bar.map((b) => b.sum));
    if (widest > room && F > 9 && !o._min) return this.make(music, { ...o, size: Math.max(9, F * Math.max(0.6, room / widest * 0.985)), _min: F * room / widest < 9 });
    const lines = []; let cur = null;
    bar.forEach((b, i) => { if (!cur || cur.sum + b.sum > room) lines.push(cur = { sum: 0, L: [] }); cur.L.push(i); cur.sum += b.sum; });
    const systems = []; let y = 0;
    lines.forEach((ln, li) => {
      const items = [], stretch = li === lines.length - 1 && ln.sum < room * 0.72 ? 1 : room / ln.sum, first = ln.L[0], lastBar = ln.L[ln.L.length - 1];
      const has = (r) => r.length === 1 || ln.L.some((i) => bar[i].Q.some((q) => ch.rows[r][q].some((c) => c.k !== 'r')));
      const used = (k) => ln.L.some((i) => bar[i].Q.some((q) => syl[q].some((s) => s.k === k))), words = Array.from({ length: nv }, (_, k) => k).filter(used), WY = {};
      const up = rows.filter((r) => 'DSA'.includes(r[0]) && has(r)), dn = rows.filter((r) => 'TB'.includes(r[0]) && has(r));
      const change = ln.L.some((i) => ch.bars[i].change), top = F * 0.95 + (change ? F * 0.95 : 0), Y = {};
      let yy = top; const own = (p) => { const L = under[p].filter(used); if (!L.length) return; yy += lh * 0.08; for (const k of L) { WY[k] = yy + lh * 0.78; yy += lh; } yy += lh * 0.18; };
      for (const r of up) { Y[r] = yy + rh * 0.72; yy += rh; if (r[0] === 'D' && !up.some((x) => x[0] === 'D' && x > r)) own('D'); } const u1 = yy; const wy = yy + (words.length ? lh * 0.12 : F * 0.12); if (words.length) yy = wy + words.length * lh + lh * 0.18; else yy = wy; const d0 = yy; for (const r of dn) { Y[r] = yy + rh * 0.72; yy += rh; } words.forEach((k, i) => { WY[k] = wy + lh * (i + 0.78); });
      const d1 = yy; own('B'); const bottom = yy, blocks = [[top, u1], ...(dn.length ? [[d0, d1]] : [])];
      for (const r of [...up, ...dn]) items.push({ x: F * 0.12, y: Y[r], s: r[0] === 'D' ? (music.top || 'Descant')[0] : r[0], z: F * 0.78, b: 1, p: r[0], lab: 1 });
      let x = left;
      ln.L.forEach((bi) => {
        const b = ch.bars[bi], q0 = bar[bi];
        for (const [a, c] of blocks) items.push({ line: 1, x, y: a, x2: x, y2: c, lw: F * 0.075 });
        if (!b.pickup) items.push({ x: x + F * 0.1, y: top - F * 0.22 - (change ? 0 : 0), s: String(b.n), z: F * 0.56, c: 'dim' });
        if (b.change) items.push({ x: x + F * 0.1, y: F * 0.85, s: 'Doh is ' + this.doh(b.key, o), z: F * 0.74, b: 1 });
        q0.Q.forEach((q, i) => {
          const p = beats[q], w = q0.w[i] * stretch, x0 = x;
          items.push({ hit: 1, x: x0, y: 0, w, h: bottom, t: p.t });
          if (i) { if (p.k % ch.group === 0) for (const r of [...up, ...dn]) items.push({ line: 1, x: x0, y: Y[r] - F * 0.62, x2: x0, y2: Y[r] + F * 0.06, lw: F * 0.06, c: 'mid' }); else for (const r of [...up, ...dn]) items.push({ x: x0 - F * 0.02, y: Y[r], s: ':', z: F, mid: 1 }); }
          for (const r of [...up, ...dn]) mk[r][q].forEach((m) => {
            const tx = x0 + pad + m.u / 12 * (w - pad), c = ch.rows[r][q].find((z) => z.u <= m.u && m.u < z.v);
            if (m.pre) items.push({ x: tx - F * (m.pre.length > 1 ? 0.56 : 0.4), y: Y[r], s: m.pre, z: F });
            if (m.s) items.push({ x: tx, y: Y[r], s: m.s, z: F, b: m.k === 'n', mk: m.o, p: r[0], t: p.t + m.u / 12 * ch.pulse, e: p.t + (m.k === 'n' || m.k === 'h' ? c.v : m.v) / 12 * ch.pulse, id: m.x && m.x.id });
          });
          for (const s of syl[q]) { if (WY[s.k] != null) items.push({ x: x0 + pad * 0.9 + s.u / 12 * (w - pad), y: WY[s.k], s: s.s, z: lz, w: 1 }); }
          x += w;
        });
      });
      const end = lastBar === ch.bars.length - 1;
      for (const [a, c] of blocks) { items.push({ line: 1, x: end ? x - F * 0.26 : x, y: a, x2: end ? x - F * 0.26 : x, y2: c, lw: F * 0.075 }); if (end) items.push({ line: 1, x, y: a, x2: x, y2: c, lw: F * 0.17 }); }
      systems.push({ y, h: bottom + F * 0.5, a: ch.bars[first].a, b: ch.bars[lastBar].b, items }); y += bottom + F * (o.gap || 1.1);
    });
    return { w: W, h: y, systems, size: F, ch };
  },
  /* the key that doh is, moved with the transposition */
  doh(fifths, o) { const s = o.semis || 0; return s ? keyName(fifths, s) : Solfa.keyName(fifths); },
  head(ch, o) { const k = o.key || Solfa.keyName(ch.key), lah = ch.minor ? `, Lah is ${NOTE_NAMES[(KEY_PC[k] + 9) % 12]}` : ''; return `Doh is ${k}${lah}`; },

  svg(sh) {
    const n = (v) => Math.round(v * 10) / 10, F = sh.size;
    const it = (i) => {
      if (i.hit) return `<rect class="sh" x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" data-t="${i.t}"/>`;
      if (i.line) return `<line x1="${n(i.x)}" y1="${n(i.y)}" x2="${n(i.x2)}" y2="${n(i.y2)}" stroke-width="${n(i.lw * 10) / 10}"/>`;
      const o = i.mk ? `<tspan font-size="${n(F * 0.6)}" dy="${n(i.mk > 0 ? -F * 0.42 : F * 0.2)}">${Math.abs(i.mk)}</tspan>` : '';
      return `<text x="${n(i.x)}" y="${n(i.y)}" font-size="${n(i.z)}"${i.b ? ' font-weight="700"' : ''}${i.mid ? ' text-anchor="middle"' : ''}${i.t != null ? ` class="sn" data-t="${Math.round(i.t * 1e4) / 1e4}" data-e="${Math.round(i.e * 1e4) / 1e4}" data-p="${i.p}"` : i.lab ? ` class="sl" data-p="${i.p}"` : i.c ? ` class="${i.c}"` : i.w ? ' class="sw"' : ''}>${esc(i.s)}${o}</text>`;
    };
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(sh.w)}" height="${n(sh.h)}" viewBox="0 0 ${n(sh.w)} ${n(sh.h)}">${sh.systems.map((s) => `<g class="system" transform="translate(0 ${n(s.y)})">${s.items.map(it).join('')}</g>`).join('')}</svg>`;
  },
  draw(c, s, x, y, F) {           // one system on a canvas, black on white
    c.fillStyle = c.strokeStyle = '#000'; c.textBaseline = 'alphabetic';
    for (const i of s.items) {
      if (i.hit) continue;
      if (i.line) { c.lineWidth = i.lw; c.beginPath(); c.moveTo(x + i.x, y + i.y); c.lineTo(x + i.x2, y + i.y2); c.stroke(); continue; }
      c.font = `${i.b ? 700 : 400} ${i.z}px ${this.FONT}`; c.textAlign = i.mid ? 'center' : 'left'; c.fillText(i.s, x + i.x, y + i.y);
      if (i.mk) { const w = c.measureText(i.s).width; c.font = `700 ${F * 0.6}px ${this.FONT}`; c.fillText(String(Math.abs(i.mk)), x + i.x + w, y + i.y + (i.mk > 0 ? -F * 0.42 : F * 0.2)); }
    }
  },
};

/* A PDF made of pages drawn on a canvas (A4, 200 dots an inch, grey) */
const PdfFile = {
  W: 1654, H: 2339,
  page() { const c = document.createElement('canvas'); c.width = this.W; c.height = this.H; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return x; },
  async make(pages) {
    const enc = new TextEncoder(), parts = [], off = []; let len = 0;
    const put = (b) => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); len += u.length; }, obj = (n, f) => { off[n] = len; put(`${n} 0 obj\n`); f(); put('\nendobj\n'); };
    put('%PDF-1.4\n%\u00e2\u00e3\n');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((p, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
    for (let i = 0; i < pages.length; i++) {
      const c = pages[i], d = c.getImageData(0, 0, this.W, this.H).data, g = new Uint8Array(this.W * this.H); for (let k = 0; k < g.length; k++) g[k] = d[k * 4];
      const z = new Uint8Array(await new Response(new Blob([g]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), n = 3 + i * 3, s = 'q 595 0 0 842 0 0 cm /I Do Q';
      obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`));
      obj(n + 1, () => { put(`<< /Type /XObject /Subtype /Image /Width ${this.W} /Height ${this.H} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${z.length} >>\nstream\n`); put(z); put('\nendstream'); });
      obj(n + 2, () => put(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`));
    }
    const at = len; put(`xref\n0 ${off.length}\n0000000000 65535 f \n${off.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${off.length} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  },
  /* the music as A4 pages, kind 'solfa' or 'score'; o = { title, key, semis, lyrics, chords, tk: the engraver, for the score } */
  async sheet(kind, m, o) {
    await SolfaSheet.fonts(); const W = this.W, H = this.H, mg = 110, pages = [], { title, key, semis = 0, lyrics = null } = o;
    const foot = (c, i) => { c.fillStyle = '#000'; c.font = `400 24px ${SolfaSheet.FONT}`; c.textAlign = 'right'; c.fillText(`${title.replace(/\s+/g, ' ')}  ·  ${i}`, W - mg, H - 56); };
    const top = (c, line) => { let z = 52; c.textAlign = 'center'; c.fillStyle = '#000'; do { c.font = `700 ${z}px ${SolfaSheet.FONT}`; z -= 2; } while (z > 26 && c.measureText(title).width > W - 2 * mg); c.fillText(title, W / 2, 150); if (line) { c.font = `600 32px ${SolfaSheet.FONT}`; c.textAlign = 'left'; c.fillText(line, mg, 214); if (!m.noTime) { c.textAlign = 'right'; c.fillText(`${m.beats}/${m.beatType}`, W - mg, 214); } } };
    if (kind === 'solfa') {
      const p = { width: W - 2 * mg, size: 32, lyrics, semis, key, gap: 1.2 }, sh = SolfaSheet.make(m, p); let c = this.page(), y = 250; top(c, SolfaSheet.head(sh.ch, p)); pages.push(c);
      for (const s of sh.systems) { if (y + s.h > H - 100) { foot(c, pages.length); c = this.page(); pages.push(c); y = 110; } SolfaSheet.draw(c, s, mg, y, sh.size); y += s.h + sh.size * 0.75; } foot(c, pages.length);
    } else {
      const tk = o.tk, scale = 62, sign = semis ? (semis < 0 ? '-' : '+') + key.replace('♭', 'b').replace('♯', '#') : '';
      tk.setOptions({ transpose: sign, scale, pageWidth: Math.round((W - 2 * mg) * 100 / scale), pageHeight: Math.round((H - 340) * 100 / scale), adjustPageHeight: false, adjustPageWidth: false, breaks: 'auto', header: 'none', footer: 'none', pageMarginLeft: 0, pageMarginRight: 0, pageMarginTop: 20, pageMarginBottom: 20, lyricSize: 4.2, lyricWordSpace: 1.9, spacingSystem: 10, svgViewBox: false, mnumInterval: 0, justifyVertically: false });
      if (!tk.loadData(ScoreXML.build(m, { lyrics, chords: o.chords || null }))) throw new Error('This music could not be drawn.');
      for (let i = 1; i <= tk.getPageCount(); i++) { const c = this.page(), url = URL.createObjectURL(new Blob([tk.renderToSVG(i, { xmlDeclaration: true })], { type: 'image/svg+xml' })), im = new Image(); await new Promise((r, j) => { im.onload = r; im.onerror = () => j(new Error('The page could not be drawn.')); im.src = url; }); if (i === 1) top(c); c.drawImage(im, mg, i === 1 ? 190 : 110); URL.revokeObjectURL(url); foot(c, i); pages.push(c); }
    }
    return this.make(pages);
  },
  sheetName(kind, title, key) { return `${title} (${kind === 'solfa' ? 'sol-fa' : 'score'}, ${key.replace('♭', ' flat').replace('♯', ' sharp')}).pdf`; },
};
