/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   Reads the words of a scan or a photo. The lines of words between the staves are found here; the letters are read by
   Tesseract (Apache 2.0, compiled as tesseract.js-core) with omr/words.dat, taught for this app to know ɛ, ɔ and ŋ too. */
'use strict';
const Ocr = (() => {
  const WORK = `let api, M;
    onmessage = async (e) => { const m = e.data; try {
      if (m.open) { importScripts(m.open.js); M = await TesseractCore({ wasmBinary: m.open.wasm, locateFile: (f) => f, print() {}, printErr() {} }); M.FS.writeFile('/words.traineddata', new Uint8Array(m.open.dat)); api = new M.TessBaseAPI(); if (api.Init('/', 'words', 1)) throw new Error('the letters could not be opened'); api.SetPageSegMode(13); postMessage({ id: m.id }); return; }
      M.FS.writeFile('/input', m.pgm); api.SetImageFile(1, 0); api.SetSourceResolution(300); api.Recognize(null); postMessage({ id: m.id, r: api.GetTSVText(0) }); api.Clear();
    } catch (x) { postMessage({ id: m.id, e: String(x && x.message || x) }); } };`;
  let engine = null;
  function start() {
    return engine = engine || (async () => {
      const [js, wasm, dat] = await Promise.all(['words-core.js', 'words.wasm', 'words.dat'].map(async (f) => { const r = await fetch('omr/' + f); if (!r.ok) throw new Error('part of the word reader is missing (' + f + ')'); return r.arrayBuffer(); }));
      const w = new Worker(URL.createObjectURL(new Blob([WORK], { type: 'text/javascript' }))), wait = new Map(); let n = 0;
      const fail = (t) => { for (const q of wait.values()) q.no(new Error(t)); wait.clear(); };
      w.onmessage = (e) => { const q = wait.get(e.data.id); wait.delete(e.data.id); if (q) e.data.e ? q.no(new Error(e.data.e)) : q.ok(e.data.r); }; w.onerror = (e) => fail(e.message || 'the word reader stopped');
      const ask = (m, tr) => new Promise((ok, no) => { m.id = ++n; wait.set(m.id, { ok, no }); w.postMessage(m, tr || []); });
      await ask({ open: { js: URL.createObjectURL(new Blob([js], { type: 'text/javascript' })), wasm, dat } }, [wasm, dat]);
      return { read: (pgm) => ask({ pgm }, [pgm.buffer]), close() { w.terminate(); fail('stopped'); } };
    })().catch((e) => { engine = null; throw e; });
  }
  async function close() { const e = engine; engine = null; if (e) try { (await e).close(); } catch (x) { /* it never opened */ } }

  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

  /* the lines of words under one staff: [{ y (from the lowest line of the staff to the foot of the letters), up (height of a tall letter), words: [{ x0, x1 }], px }] */
  function rows(pg, staves, i) {
    const s = staves[i], u = s.u, X0 = Math.max(0, Math.round(s.x0 - 0.5 * u)), X1 = Math.min(pg.w, Math.round(s.x1 + 3 * u)), W = X1 - X0, low = (x) => { const [t, q] = Omr.at(s, x); return t + 4 * q; };
    let gap = 26 * u; const mid = (s.x0 + s.x1) / 2; for (const o of staves) if (o !== s && Math.min(o.x1, s.x1) > Math.max(o.x0, s.x0)) { const y = Omr.at(o, mid)[0]; if (y > low(mid)) gap = Math.min(gap, y - low(mid)); }
    const y0 = Math.round(0.7 * u), H = Math.min(Math.round(gap - 0.7 * u), pg.h - Math.round(low(mid)) - 2) - y0; if (H < 1.5 * u || W < 8 * u) return [];
    const G = new Uint8Array(W * H).fill(255), K = new Uint8Array(W * H);
    for (let x = 0; x < W; x++) { const b = Math.round(low(x + X0)) + y0; for (let y = 0; y < H; y++) { const Y = b + y; if (Y < 0 || Y >= pg.h) continue; const g = pg.d[Y * pg.w + x + X0]; G[y * W + x] = g; if (g < 172) K[y * W + x] = 1; } }
    // bar lines and stems run through the words: take the tall thin strokes out
    const tall = new Int32Array(W);
    for (let x = 0; x < W; x++) for (let y = 0; y < H;) { if (!K[y * W + x]) { y++; continue; } let e = y; while (e < H && K[e * W + x]) e++; if (e - y > 3 * u) { tall[x] += e - y; for (let q = y; q < e; q++) { K[q * W + x] = 0; G[q * W + x] = 255; } } y = e; }
    const line = (x) => { for (let q = Math.max(0, Math.round(x - 0.3 * u)); q <= Math.min(W - 1, x + 0.3 * u); q++) if (tall[q] > 0.4 * H) return true; return false; };
    // and the long flat ones: slurs' middles, lines after a held syllable
    for (let y = 0; y < H; y++) for (let x = 0; x < W;) { if (!K[y * W + x]) { x++; continue; } let e = x; while (e < W && K[y * W + e]) e++; if (e - x > 2.6 * u) for (let q = x; q < e; q++) { K[y * W + q] = 0; G[y * W + q] = 255; } x = e; }
    // pieces of ink that hang together
    const id = new Int32Array(W * H), C = [], stack = [];
    for (let p = 0; p < K.length; p++) {
      if (!K[p] || id[p]) continue; const c = { n: C.length + 1, x0: W, x1: 0, y0: H, y1: 0, a: 0 }; C.push(c); id[p] = c.n; stack.push(p);
      while (stack.length) { const q = stack.pop(), x = q % W, y = (q - x) / W; c.a++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const r = Y * W + X; if (K[r] && !id[r]) { id[r] = c.n; stack.push(r); } } }
    }
    for (const c of C) c.bar = c.x1 - c.x0 < 0.3 * u && c.y1 - c.y0 > 0.25 * u && line((c.x0 + c.x1) / 2);          // what is left of a bar line
    const big = C.filter((c) => { const h = c.y1 - c.y0 + 1, w = c.x1 - c.x0 + 1; return !c.bar && h > 0.55 * u && h < 3 * u && w < 7 * u && w > 0.08 * u && c.a > 0.04 * u * u && !(c.y0 === 0 && h < 2 * u) && !(c.y1 === H - 1); });
    // feet of letters that stand on one line
    const found = [], out = [], free = new Set(big);
    for (let go = 0; go < 14 && free.size > 1; go++) {
      const L = [...free]; let best = null; for (const c of L) { const on = L.filter((d) => Math.abs(d.y1 - c.y1) <= 0.16 * u + 0.5); const n = on.length; if (!best || n > best.n) best = { n, on }; }
      if (best.n < 2) break; const foot = med(best.on.map((c) => c.y1)), hs = best.on.map((c) => foot - c.y0 + 1).sort((a, b) => a - b), xh = hs[hs.length >> 2], up = Math.min(Math.max(hs[Math.floor(hs.length * 0.9)], xh * 1.35), xh * 1.7);
      const T = foot - 1.18 * up, B = foot + 0.42 * up; for (const c of L) if ((c.y0 + c.y1) / 2 > T && (c.y0 + c.y1) / 2 < B) free.delete(c); for (const c of best.on) free.delete(c);
      if (up < 2.6 * u && xh >= 4) found.push({ foot, up, n: best.n });
    }
    // the lines under one staff are printed in letters of one size
    const usual = med(found.flatMap((f) => Array(f.n).fill(f.up)));
    for (const f of found) {
      const { foot } = f, up = f.up < 0.8 * usual || f.up > 1.3 * usual ? usual : f.up, xh = up / 1.5, T = foot - 1.18 * up, B = foot + 0.42 * up;
      const mine = C.filter((c) => { const y = (c.y0 + c.y1) / 2; return !c.bar && y > T && y < B && c.y1 - c.y0 < 1.9 * up && c.x1 - c.x0 < 6 * up && c.y0 > T - 0.25 * up && c.y1 < B + 0.25 * up; }), solid = mine.filter((c) => c.y1 - c.y0 > 0.45 * xh); if (solid.length < 2) continue;
      mine.sort((a, b) => a.x0 - b.x0);
      const dash = (c) => c.x1 - c.x0 > 1.5 * (c.y1 - c.y0) && !mine.some((d) => d !== c && d.y1 - d.y0 > 0.45 * xh && d.x0 < c.x1 + 0.02 * up && d.x1 > c.x0 - 0.02 * up) && c.x1 - c.x0 > 0.16 * up && c.x1 - c.x0 < 1.2 * up && c.y1 - c.y0 < 0.2 * up && c.y1 < foot - 0.12 * up && c.y0 > foot - 0.75 * up;
      // the space between words, in this line: the widest step between the small gaps and the large ones
      const gaps = []; { let end = null; for (const c of mine) { if (end != null && c.x0 - end > 0 && !dash(c)) gaps.push((c.x0 - end) / up); end = Math.max(end == null ? -1e9 : end, c.x1); } } gaps.sort((a, b) => a - b);
      let space = 0.3, step = 0; for (let k = 1; k < gaps.length; k++) { const a = Math.max(gaps[k - 1], 0.1), b = Math.min(gaps[k], 0.75); if (b > 0.2 && a < 0.45 && b - a > step) { step = b - a; space = (a + b) / 2; } }
      const words = []; let after = false;
      for (const c of mine) { const p = words[words.length - 1], d = dash(c); if (p && !d && !after && c.x0 - p.x1 <= space * up) { p.x1 = Math.max(p.x1, c.x1); p.c.push(c); } else words.push({ x0: c.x0, x1: c.x1, c: [c], dash: d }); after = d; }
      const good = words.filter((w) => w.dash || w.c.some((c) => c.y1 - c.y0 > 0.45 * xh)); if (!good.length) continue;
      out.push({ foot, up, words: good.map((w) => ({ x0: w.x0, x1: w.x1, n: new Set(w.c.map((c) => c.n)) })) });
    }
    out.sort((a, b) => a.foot - b.foot);
    // one line of text of each: the words set close together, as in a book, so that the reader sees ordinary text
    return out.map((r) => {
      const { foot, up } = r, top = Math.max(0, Math.floor(foot - 1.3 * up)), bot = Math.min(H - 1, Math.ceil(foot + 0.5 * up)), k = Math.max(1, 26 / up), sp = 0.6 * up, pad = 0.5 * up; let x = pad; const at = [];
      for (const w of r.words) { at.push([x, x + w.x1 - w.x0 + 1]); x += w.x1 - w.x0 + 1 + sp; }
      const w0 = Math.ceil(x + pad), h0 = bot - top + 1, w = Math.ceil(w0 * k), h = Math.ceil((h0 + 0.3 * up) * k), src = new Uint8Array(w0 * h0).fill(255), px = new Uint8Array(w * h).fill(255);
      r.words.forEach((q, j) => { const a = Math.round(at[j][0]); for (let y = 0; y < h0; y++) for (let X = q.x0 - 1; X <= q.x1 + 1; X++) { if (X < 0 || X >= W) continue; const p = (top + y) * W + X, z = a + X - q.x0; if ((!id[p] || q.n.has(id[p])) && z >= 0 && z < w0) src[y * w0 + z] = G[p]; } });
      for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) { const fx = (X + 0.5) / k - 0.5, fy = (y + 0.5) / k - 0.5 - 0.15 * up, x1 = Math.floor(fx), y1 = Math.floor(fy), a = fx - x1, b = fy - y1, g = (p, q) => (p < 0 || q < 0 || p >= w0 || q >= h0 ? 255 : src[q * w0 + p]); px[y * w + X] = Math.round((g(x1, y1) * (1 - a) + g(x1 + 1, y1) * a) * (1 - b) + (g(x1, y1 + 1) * (1 - a) + g(x1 + 1, y1 + 1) * a) * b); }
      const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`), pgm = new Uint8Array(head.length + px.length); pgm.set(head); pgm.set(px, head.length);
      return { y: foot + y0, up, X0, low, pgm, w, h, k, words: r.words.map((q, j) => ({ x0: q.x0 + X0, x1: q.x1 + 1 + X0, a: at[j][0] * k, b: at[j][1] * k })) };
    });
  }

  /* -> items { s, x0, x1, y, h, low } for words.js */
  async function read(pg, staves, stop) {
    const all = staves.flatMap((s, i) => rows(pg, staves, i)); if (!all.length) return [];
    const e = await start(), out = [];
    for (const r of all) {
      if (stop && stop.on) return [];
      const T = (await e.read(r.pgm)).split('\n').map((l) => l.split('\t')).filter((c) => +c[0] === 5 && c[11] && c[11].trim()).map((c) => ({ a: +c[6], b: +c[6] + +c[8], conf: +c[10], s: c[11].trim() }));
      const L = T.filter((t) => /\p{L}/u.test(t.s)); if (!L.length || L.reduce((s, t) => s + t.conf * t.s.length, 0) / L.reduce((s, t) => s + t.s.length, 0) < 55) continue;
      // which words of the page each piece of text covers
      const n = T.length, m = r.words.length, take = r.words.map(() => []);
      if (n === m) T.forEach((t, i) => take[i].push(t)); else for (const t of T) { let b = 0, bo = -1e9; r.words.forEach((w, j) => { const o = Math.min(t.b, w.b) - Math.max(t.a, w.a); if (o > bo) { bo = o; b = j; } }); take[b].push(t); }
      r.words.forEach((w, j) => { if (!take[j].length) return; const s = take[j].map((t) => t.s).join(''), conf = Math.min(...take[j].map((t) => t.conf)); if (conf < 20 && s.length < 3) return; out.push({ s, x0: w.x0, x1: w.x1, y: r.y + r.low((w.x0 + w.x1) / 2), h: r.up / 0.7, serif: true, low: conf < 78, ocr: true }); });
    }
    return out;
  }
  return { read, close, rows };
})();
