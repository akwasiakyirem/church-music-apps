/* PDF, photo or picture of printed music -> songs, on this device and without the internet.
   Pages are drawn with pdf.js, the lines of music are found by omr.js, and each line is read either by the
   Android app itself (fast) or, elsewhere, by the same reader compiled for the browser (a worker). */
'use strict';

const OmrRun = (() => {
  const SCAN = /\.(pdf|png|jpe?g|webp|heic|heif|bmp|gif|tiff?)$/i;
  const native = () => !!(window.Android && Android.omrRead);

  /* ---------- the reader inside the Android app ---------- */
  const waiting = new Map(); let seq = 0;
  window.__omr = (id, json, err) => { const w = waiting.get(id); if (!w) return; waiting.delete(id); if (err) w.no(new Error(err)); else w.ok(json); };
  // It works in a process of its own. If Android stops that ("reader gone"), it is started once more, in its lighter way.
  function nativeReader(light) {
    const call = (b64) => new Promise((ok, no) => { const id = String(++seq); waiting.set(id, { ok, no }); Android.omrRead(id, b64, !!light); });
    const GONE = /^reader gone/; let open = true;
    return {
      async read(px) {
        const b = b64of(px), once = () => call(b).catch((e) => { e.gone = GONE.test(e.message); throw e; }); let r;
        try { r = await once(); } catch (e) { if (!open || light || !e.gone) throw e; light = true; r = await once(); }
        return typeof r === 'string' ? JSON.parse(r) : r;
      },
      close() { open = false; try { Android.omrClose(); } catch (e) { /* closed */ } for (const w of waiting.values()) w.no(new Error('stopped')); waiting.clear(); },
    };
  }
  function b64of(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }

  /* ---------- the same reader in a worker ---------- */
  const WORK = `
    let enc, dec;
    const T = (type, data, dims) => new ort.Tensor(type, data, dims), I = (v) => T('int64', BigInt64Array.from([BigInt(v)]), [1, 1]);
    const best = (a) => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
    async function open(m) {
      importScripts(m.ort);
      ort.env.wasm.numThreads = m.threads; ort.env.wasm.wasmBinary = m.wasm; ort.env.wasm.wasmPaths = { mjs: m.mjs }; ort.env.logLevel = 'error';
      const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      enc = await ort.InferenceSession.create(new Uint8Array(m.enc), o); dec = await ort.InferenceSession.create(new Uint8Array(m.dec), o);
    }
    async function read(g) {
      const f = new Float32Array(g.length); for (let i = 0; i < f.length; i++) f[i] = (g[i] / 255 - 0.7931) / 0.1738;
      const c = (await enc.run({ [enc.inputNames[0]]: T('float32', f, [1, 1, 256, 1280]) }))[enc.outputNames[0]], c1 = T('float32', c.data.slice(0, 512), [1, 1, 512]);
      let cache = []; for (let i = 0; i < 32; i++) cache.push(T('float32', new Float32Array(0), [1, 8, 0, 64]));
      let r = 1, p = 0, l = 0, a = 0, s = 0; const out = { r: [], p: [], l: [], pos: [], a: [], s: [], x: [], y: [] };
      for (let n = 0; n < 608; n++) {
        const q = { rhythms: I(r), pitchs: I(p), lifts: I(l), articulations: I(a), slurs: I(s), context: n ? c1 : c, cache_len: T('int64', BigInt64Array.from([BigInt(n)]), [1]) };
        for (let i = 0; i < 32; i++) q['cache_in' + i] = cache[i];
        const o = await dec.run(q); for (const t of cache) t.dispose && t.dispose(); r = best(o.out_rhythms.data); if (r === 2) break;
        p = best(o.out_pitchs.data); l = best(o.out_lifts.data); a = best(o.out_articulations.data); s = best(o.out_slurs.data);
        out.r.push(r); out.p.push(p); out.l.push(l); out.pos.push(best(o.out_positions.data)); out.a.push(a); out.s.push(s); out.x.push(Math.round(o.attention.data[0])); out.y.push(Math.round(o.attention.data[1]));
        for (let i = 0; i < 32; i++) cache[i] = o['cache_out' + i];
      }
      return out;
    }
    onmessage = async (e) => { const m = e.data; try { postMessage({ id: m.id, r: m.open ? await open(m.open) : await read(m.px) }); } catch (x) { postMessage({ id: m.id, e: String(x && x.message || x) }); } };`;
  async function workerReader() {
    const get = async (f) => { const r = await fetch('omr/' + f); if (!r.ok) throw new Error('part of the music reader is missing (' + f + ')'); return r.arrayBuffer(); };
    const js = (b) => URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
    const [a, b, wasm, enc, dec] = await Promise.all(['ort.js', 'ort-wasm.js', 'ort.wasm', 'enc.onnx', 'dec.onnx'].map(get));
    const w = new Worker(js(WORK)), wait = new Map(); let n = 0;
    w.onmessage = (e) => { const q = wait.get(e.data.id); wait.delete(e.data.id); if (q) e.data.e ? q.no(new Error(e.data.e)) : q.ok(e.data.r); };
    w.onerror = (e) => { for (const q of wait.values()) q.no(new Error(e.message || 'the music reader stopped')); wait.clear(); };
    const ask = (m, tr) => new Promise((ok, no) => { m.id = ++n; wait.set(m.id, { ok, no }); w.postMessage(m, tr || []); });
    const threads = window.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    await ask({ open: { ort: js(a), mjs: js(b), wasm, enc, dec, threads } }, [wasm, enc, dec]);
    return { read: (px) => ask({ px }), close() { w.terminate(); for (const q of wait.values()) q.no(new Error('stopped')); wait.clear(); } };
  }

  /* ---------- pages ---------- */
  const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function grey(c) {
    const { width: w, height: h } = c, a = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, d = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = (a[j] * 77 + a[j + 1] * 151 + a[j + 2] * 28) >> 8;
    return { w, h, d };
  }
  // fonts that hold notes and signs, not letters
  const MUSIC = /opus(?!.*text)|maestro|petrucci|bravura|leland|emmentaler|gonville|feta|sonata|engraver|musejazz|mscore|inkpen2(?!.*(text|script))|helsinki(?!.*text)|reprise(?!.*text)|norfolk|november|campania|jazz(?!.*text)|finale|ash|broadway|sebastian|notemusic|musical|wingdings|symbol/i;
  let pdfWorker = '';
  async function openPdf(file) {
    const lib = await import('./omr/pdf.js'); if (!pdfWorker) pdfWorker = URL.createObjectURL(new Blob([await (await fetch('omr/pdf.worker.js')).arrayBuffer()], { type: 'text/javascript' })); lib.GlobalWorkerOptions.workerSrc = pdfWorker;
    let doc;
    try { doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; } catch (e) {
      throw new Error(/password/i.test(e.name + e.message) ? 'This PDF is locked with a password.' : 'This file could not be opened as a PDF.');
    }
    let title = ''; try { const t = await (await doc.getPage(1)).getTextContent(); title = titleFrom(t.items); } catch (e) { /* scanned: no text */ }
    return { n: doc.numPages, title, sharp: true, close: () => doc.destroy(), async page(i, width) {
      const p = await doc.getPage(i + 1), v = p.getViewport({ scale: 1 }), s = Math.min(width / Math.min(v.width, v.height * 0.9), 5200 / Math.max(v.width, v.height)), q = p.getViewport({ scale: s }), c = canvasOf(Math.round(q.width), Math.round(q.height)), x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: x, viewport: q }).promise; p.cleanup(); return c;
    },
    // the words the PDF itself holds, placed on a page drawn w wide; none for a scan
    async text(i, w) {
      const p = await doc.getPage(i + 1), v = p.getViewport({ scale: 1 }), k = w / v.width; await p.getOperatorList(); const t = await p.getTextContent(), out = [], fonts = {};
      for (const f in t.styles) { let n = ''; try { n = p.commonObjs.get(f).name || ''; } catch (e) { /* not known */ } fonts[f] = { music: MUSIC.test(n.replace(/^[A-Z]{6}\+/, '')), serif: /times|roman|georgia|garamond|book|serif|minion|cambria|schola|palatino|edwin/i.test(n) && !/sans/i.test(n) }; }
      for (const q of t.items) {
        const f = fonts[q.fontName] || {}; if (!q.str || !q.str.trim() || f.music) continue;
        const m = lib.Util.transform(v.transform, q.transform), h = Math.hypot(m[2], m[3]); if (Math.abs(m[1]) > 0.05 * Math.abs(m[0]) || m[0] <= 0) continue;      // text that lies on its side
        out.push({ s: q.str, x0: m[4] * k, x1: (m[4] + q.width) * k, y: m[5] * k, h: h * k, serif: f.serif });
      }
      p.cleanup(); return out;
    } };
  }
  // the biggest line of text near the top of the first page
  function titleFrom(items) {
    const L = []; for (const t of items) { const s = t.str.trim(); if (!s || !/[a-zɛɔ]{2}/i.test(s)) continue; const h = Math.hypot(t.transform[2], t.transform[3]), y = t.transform[5], l = L.find((o) => Math.abs(o.y - y) < h * 0.4 && Math.abs(o.h - h) < h * 0.2); if (l) l.s += ' ' + s; else L.push({ y, h, s }); }
    if (!L.length) return ''; const top = Math.max(...L.map((l) => l.y)), low = Math.min(...L.map((l) => l.y)), near = L.filter((l) => l.y > top - (top - low) * 0.25);
    const b = near.sort((a, c) => c.h - a.h || c.y - a.y)[0]; return b && b.s.length < 80 && !/[`{}|\\^~<>=]|[a-zɛɔ][A-ZƐƆ]/.test(b.s) ? b.s.replace(/\s+/g, ' ') : '';      // some PDFs hold scrambled letters: use the file name
  }
  async function openImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { throw new Error('This picture could not be opened. Try a JPG or PNG picture, or a PDF.'); }
    return { n: 1, title: '', close: () => bmp.close(), async page(i, width) {
      const s = Math.min(1, width * 1.25 / Math.min(bmp.width, bmp.height)), c = canvasOf(Math.round(bmp.width * s), Math.round(bmp.height * s)), x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); return c;
    } };
  }
  async function openImages(files) {
    const all = []; for (const f of files) all.push(await openImage(f));
    return { n: all.length, title: '', close: () => all.forEach((x) => x.close()), page: (i, width) => all[i].page(0, width) };
  }
  function turned(c, quarter) { const o = quarter % 2 ? canvasOf(c.height, c.width) : canvasOf(c.width, c.height), x = o.getContext('2d', { willReadFrequently: true }); x.translate(o.width / 2, o.height / 2); x.rotate(quarter * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return o; }
  const breathe = () => new Promise((r) => setTimeout(r, 0));

  // a page drawn so that its lines of music are about the size the reader knows
  async function prepare(src, i, reader) {
    let width = 1500, c = await src.page(i, width), pg = Omr.clean(grey(c)), st = Omr.findStaves(pg);
    const u = st.length ? Omr.med(st.map((s) => s.u)) : 0;
    if (u && u < 12.5) { const w2 = Math.min(3200, width * 15 / u), c2 = await src.page(i, w2); if (c2.width > c.width * 1.1) { const pg2 = Omr.clean(grey(c2)), st2 = Omr.findStaves(pg2); if (st2.length >= st.length) { c = c2; pg = pg2; st = st2; } } }
    if (!st.length) {                                            // a photo lying on its side
      for (const q of [1, 3]) {
        const t = turned(c, q), g = Omr.clean(grey(t)), s = Omr.findStaves(g); if (!s.length) break;
        const k = await reader.read(Omr.canvas(g, s, 0).d); if (k.r.slice(0, 4).some((r) => /^clef/.test(OMR_VOCAB.r[r]))) return { c: t, pg: g, st: s, turned: true };
      }
    }
    return { c, pg, st };
  }
  // two pages in one picture, side by side
  function halves(st, w) {
    for (let k = 0; k < 9; k++) { const x = w * (0.4 + k * 0.025), L = st.filter((s) => s.x1 < x), R = st.filter((s) => s.x0 > x); if (L.length > 1 && R.length > 1 && L.length + R.length === st.length) return [L, R]; }
    return [st];
  }
  const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));

  /* file -> [{ title, music, check, pages: [{ w, h, y0, y1, blob }] }] ; say(text, share) reports progress; stop.on ends it */
  async function read(file, tell, stop, ask, light) {      // file: a PDF or picture, or a list of pictures that are the pages of one song
    let reader = null, src = null; const say = (text, ...a) => { api.step = text; tell(text, ...a); };
    const halt = () => { if (stop.on) throw new Error('stopped'); };
    try {
      say('Opening the music reader…', 0);
      const many = Array.isArray(file) && file.length > 1 ? file : null; if (Array.isArray(file)) file = file[0];
      src = many ? await openImages(many) : /\.pdf$/i.test(file.name) || file.type === 'application/pdf' || (await file.slice(0, 5).text()) === '%PDF-' ? await openPdf(file) : await openImage(file);
      halt();
      let want = Array.from({ length: src.n }, (_, i) => i);
      if (src.n > 6 && ask) { want = await ask(src.n); if (!want || !want.length) { stop.on = true; halt(); } }
      const open = async () => { reader = native() ? nativeReader(light) : await workerReader(); stop.close = () => reader && reader.close(); };
      await open(); halt();
      const pages = [], pics = [], texts = [], t0 = Date.now(); let done = 0;
      for (let i = 0; i < want.length; i++) {
        const P = src.n > 1 ? (want.length === src.n ? `Page ${i + 1} of ${src.n}` : `Page ${want[i] + 1} (${i + 1} of ${want.length})`) : 'Reading the music'; say(P + ': finding the lines of music…', i / want.length); await breathe(); halt();
        const { c, pg, st, turned: turnedPage } = await prepare(src, want[i], reader); halt();
        const k = [];
        for (let j = 0; j < st.length; j++) {
          say(`${P}: line ${j + 1} of ${st.length}`, (i + j / st.length) / want.length, t0, done); await breathe();
          const v = Omr.canvas(pg, st, j); let r;
          try { r = await reader.read(v.d); } catch (e) {
            if (stop.on || !(window.Android && Android.omrRead) || reader.plain) throw e;
            // stopped twice on a small phone: the other way needs even more memory, inside the app itself
            if (e.gone && (navigator.deviceMemory || 4) <= 4) throw Object.assign(new Error('The phone does not have enough free memory to read this music. Close your other apps, or restart the phone, and try again.'), { detail: e.message });
            reader.close(); reader = await workerReader(); reader.plain = true; r = await reader.read(v.d);          // the phone's own way failed: use the other one
          }
          halt(); r.pt = r.x.map((x, n) => v.page(x, r.y[n])); k.push(r); done++;
        }
        // the picture kept with the song: small, but clear
        const s = Math.min(1, 2000 / Math.min(c.width, c.height)), big = src.sharp && c.width < 1900 ? await src.page(want[i], 2000) : null, keep = big && Math.abs(big.height / big.width - c.height / c.width) < 0.01 ? big : null, o = keep || (s < 1 ? canvasOf(Math.round(c.width * s), Math.round(c.height * s)) : c);
        if (!keep && s < 1) { const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); }
        pics.push({ w: o.width, h: o.height, s: o.width / c.width, blob: (await toBlob(o, 'image/webp', 0.8)) || (await toBlob(o, 'image/png')) }); if (big) big.width = big.height = 0;
        let text = []; if (st.length) {
          if (src.text && !turnedPage) try { text = await src.text(want[i], c.width); } catch (e) { /* no text in this page */ }
          if (!Words.good(text)) { say(`${P}: reading the words`, (i + 1) / want.length - 0.02, t0, done); await breathe(); try { text = await Ocr.read(pg, st, stop); } catch (e) { text = []; } halt(); }
        }
        const links = Omr.links(pg, st);
        for (const part of halves(st, pg.w)) { const at = part.map((q) => st.indexOf(q)); pages.push({ staves: part, links: part.length === st.length ? links : Omr.links(pg, part), k: at.map((q) => k[q]), pg: { w: pg.w, h: pg.h, ink: pg.ink }, pic: i }); texts.push(text); }
        c.width = c.height = 0;
      }
      if (!done) throw new Error('No lines of music were found. The reader needs printed staff notation, with the whole page in the picture and in good light.');
      say('Putting the bars together…', 1); await breathe();
      return songs(pages, pics, texts, want[0] === 0 ? src.title : '', file.name);
    } finally { if (reader) reader.close(); if (src) src.close(); Ocr.close(); stop.close = null; }
  }

  function songs(pages, pics, texts, title, name) {
    const list = Omr.assemble(pages, OMR_VOCAB), base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(), out = [];
    list.forEach((P, n) => {
      const { music, check, under } = Omr.toSong(P); if (!'SATB'.split('').some((v) => music.parts[v].length)) return;
      let words = null; try { words = Words.place(music, under, P.lines, texts); } catch (e) { console.warn('words', e); }      // the notes are worth having without them
      const used = [], idx = new Map();
      for (const m of music.measures) {
        const i = pages[m[2]].pic, q = pics[i]; if (!idx.has(i)) { idx.set(i, used.length); used.push({ i, w: q.w, h: q.h, blob: q.blob, top: 1e9, low: 0 }); }
        const s = q.s; m[2] = idx.get(i); for (let k = 4; k < 8; k++) m[k] = +(m[k] * s).toFixed(1); m[8] = m[8].map(([t, x]) => [t, +(x * s).toFixed(1)]);
        const g = used[m[2]]; g.top = Math.min(g.top, m[6]); g.low = Math.max(g.low, m[7]);
      }
      out.push({ title: list.length > 1 ? `${base} (${n + 1})` : title || base, music, check, lyrics: words && words.lyrics, doubts: words ? words.doubts : [], pages: used });
    });
    // a file with one song keeps every page, also those with words only
    if (out.length === 1) { const g = out[0], had = new Set(g.pages.map((p) => p.i)); pics.forEach((q, i) => { if (!had.has(i)) g.pages.push({ i, w: q.w, h: q.h, blob: q.blob, top: 0, low: q.h }); }); const old = g.pages.slice(); g.pages.sort((a, b) => a.i - b.i); for (const m of g.music.measures) m[2] = g.pages.indexOf(old[m[2]]); }
    // two songs on one page: each shows its own part of the page
    for (const s of out) for (const g of s.pages) {
      const near = out.filter((o) => o !== s).flatMap((o) => o.pages).filter((o) => o.i === g.i), above = near.filter((o) => o.low <= g.top).map((o) => o.low), below = near.filter((o) => o.top >= g.low).map((o) => o.top);
      g.y0 = above.length ? Math.min(g.top - 40, Math.max(...above) + 24) / g.h : 0;
      g.y1 = below.length ? Math.max(g.low + 40, Math.min(...below) - (Math.min(...below) - g.low) * 0.62) / g.h : 1;
    }
    return out.map((s) => ({ ...s, pages: s.pages.map(({ w, h, blob, y0, y1 }) => ({ w, h, blob, y0: +y0.toFixed(4), y1: +y1.toFixed(4) })) }));
  }

  /* "3, 5-7" -> [2, 4, 5, 6] */
  function pagesFrom(text, n) { const out = new Set(); for (const x of String(text).split(/[^\d-]+/)) { const m = x.match(/^(\d+)(?:-(\d+))?$/); if (m) for (let i = +m[1]; i <= Math.min(n, +(m[2] || m[1])); i++) if (i > 0) out.add(i - 1); } return [...out].sort((a, b) => a - b); }

  const api = { read, pagesFrom, SCAN, native, step: '', _songs: songs }; return api;
})();
