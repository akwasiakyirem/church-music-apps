/* Reads printed music from a picture of a page, on this device.
   Page -> staves -> each staff straightened onto a canvas -> music reader (Reader) -> symbols -> bars and notes.
   The reader is the "homr" transformer (AGPL-3.0, github.com/liebharc/homr), run by omr-run.js. */
'use strict';
const Omr = (() => {
  const med = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

  /* ---------- picture ---------- */
  // darkness compared with the paper around it, so shadows and yellow paper do not matter
  function clean(img) {
    const { w, h, d } = img, W = w + 1, sum = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += d[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + r; } }
    const k = Math.max(12, Math.round(w / 45)), ink = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const a = Math.max(0, y - k) * W, b = Math.min(h, y + k + 1) * W, ny = (b - a) / W;
      for (let x = 0; x < w; x++) {
        const l = Math.max(0, x - k), r = Math.min(w, x + k + 1), m = (sum[b + r] - sum[a + r] - sum[b + l] + sum[a + l]) / (ny * (r - l));
        const g = d[y * w + x], i = y * w + x;
        ink[i] = g < m * 0.86 - 4 ? 1 : 0;
        // paper becomes white; the mean is a little darker than the paper itself where there is much ink
        const paper = Math.min(255, Math.max(m * 1.06, g)); out[i] = paper < 30 ? g : Math.min(255, Math.round(g / paper * 255));
      }
    }
    for (const side of [0, 1]) edge(out, ink, w, h, side);
    return { w, h, d: out, ink };
  }
  // the dark strip a scanner leaves along the side of a page
  function edge(out, ink, w, h, right) {
    const X = (x) => (right ? w - 1 - x : x), skip = Math.round(w * 0.012), run = new Int32Array(h), R = Math.round(w / 40);
    for (let y = 0; y < h; y++) { let x = 0; while (x < skip && !ink[y * w + X(x)]) x++; const a = x; while (x < w / 8 && ink[y * w + X(x)]) x++; run[y] = x - a > 3 ? x : 0; }
    for (let y = 0; y < h; y++) {
      const l = Array.from(run.subarray(Math.max(0, y - R), Math.min(h, y + R + 1))).sort((a, b) => a - b), m = l[l.length >> 1]; if (m < 5) continue;
      const to = Math.min(run[y] || m, m + 4) + 1; for (let x = 0; x < to; x++) { out[y * w + X(x)] = 255; ink[y * w + X(x)] = 0; }
    }
  }

  /* ---------- staves ---------- */
  function findStaves(pg) {
    const st = staves(pg); return st.length && mend(pg, st) ? staves(pg) : st;
  }
  /* A poor scan can lose one line of a staff from end to end. Where four lines stand alone the bar lines still show where the fifth was:
     it is drawn on the page again, so that everything after this sees a whole staff. Says how many were drawn. */
  function mend(pg, st) {
    const { w, h, ink } = pg, U = med(st.map((s) => s.u)), W = med(st.map((s) => s.x1 - s.x0)), slope = med(st.map((s) => (at(s, s.x1)[0] - at(s, s.x0)[0]) / (s.x1 - s.x0))), rows = new Map(), c = new Float32Array(h), tol = Math.max(1.3, U * 0.16); let drawn = 0;
    for (let x = 1; x < w - 1; x += 2) {
      let n = 0;
      for (let y = 0; y < h;) { if (!ink[y * w + x]) { y++; continue; } let e = y; while (e < h && ink[e * w + x]) e++; if (e - y <= Math.max(2, U * 0.45)) c[n++] = (y + e - 1) / 2; y = e; }
      for (let i = 0; i + 3 < n; i++) {
        const g = [1, 2, 3].map((k) => (c[i + k] - c[i + k - 1]) / U), one = (q) => Math.abs(q - 1) * U < tol, two = (q) => Math.abs(q - 2) * U < tol, m = g.every(one) ? 0 : [1, 2, 3].find((k) => g.every((q, j) => (j === k - 1 ? two(q) : one(q)))); if (m === undefined) continue;
        const key = Math.round((c[i] - slope * x) / (U * 0.5)); for (const k of [key, key + 1]) { const a = k + ':' + (m ? 1 : 0) + ':' + m; if (!rows.has(a)) rows.set(a, []); rows.get(a).push({ x, y: c[i], u: (c[i + 3] - c[i]) / (m ? 4 : 3) }); }
      }
    }
    const done = st.map((s) => s);
    for (const [name, p] of [...rows].sort((a, b) => b[1].length - a[1].length)) {
      if (p.length * 2 < 0.3 * W) break; const s = shape(p, U), m = +name.split(':')[2], mid = (s.x0 + s.x1) / 2; if (s.x1 - s.x0 < 0.6 * W) continue;
      if (done.some((k) => Math.min(k.x1, s.x1) > Math.max(k.x0, s.x0) && Math.abs(at(k, mid)[0] - at(s, mid)[0]) < 5 * U)) continue;
      let k = m;
      if (!m) {                                                // four lines with even spaces: is the top one gone, or the bottom one? the bar lines end there
        let up = 0, dn = 0; const on = (x, y) => { y = Math.round(y); return y >= 0 && y < h && (ink[y * w + x] || ink[y * w + x - 1] || ink[y * w + x + 1]); };
        for (let x = Math.max(2, Math.round(s.x0 - U)), last = -9; x < Math.min(w - 2, s.x1 + U); x++) {
          const [t, u] = at(s, x); let whole = true; for (let y = t; y <= t + 3 * u && whole; y++) whole = on(x, y); if (!whole || x - last < U) continue;
          let a = t, b = t + 3 * u; while (on(x, a - 1)) a--; while (on(x, b + 1)) b++; const A = (t - a) / u, B = (b - t - 3 * u) / u, atA = Math.abs(A - 1) < 0.3, atB = Math.abs(B - 1) < 0.3; if (A < 0.3 && B < 0.3) continue;
          if (atA && !atB) up++; else if (atB && !atA) dn++; last = x;
        }
        if (Math.max(up, dn) < 2 || Math.min(up, dn) * 2 > Math.max(up, dn)) continue; k = up > dn ? -1 : 4;
      }
      const t2 = Math.max(1, Math.round(U * 0.12));
      for (let x = Math.max(0, Math.round(s.x0)); x <= Math.min(w - 1, s.x1); x++) { const [t, u] = at(s, x), y0 = Math.round(t + k * u - (t2 - 1) / 2); for (let y = y0; y < y0 + t2; y++) if (y >= 0 && y < h) { ink[y * w + x] = 1; pg.d[y * w + x] = Math.min(pg.d[y * w + x], 40); } }
      done.push(k < 0 ? { ...s, bins: s.bins.map((b) => [b[0], b[1] - b[2], b[2]]) } : s); drawn++;
    }
    return drawn;
  }
  function staves(pg) {
    const { w, h, ink } = pg, cand = [];
    const step = w > 1200 ? 2 : 1, c = new Float32Array(h), len = new Int32Array(h);
    for (let x = 1; x < w - 1; x += step) {
      let n = 0;
      for (let y = 0; y < h;) { if (!ink[y * w + x]) { y++; continue; } let e = y; while (e < h && ink[e * w + x]) e++; c[n] = (y + e - 1) / 2; len[n++] = e - y; y = e; }
      for (let i = 0; i + 4 < n; i++) {
        const u = (c[i + 4] - c[i]) / 4; if (u < 4 || u > h / 12) continue;
        const tol = Math.max(1.1, u * 0.14); let ok = true;
        for (let k = 0; k < 5 && ok; k++) if (len[i + k] > Math.max(2, u * 0.45) || (k < 4 && Math.abs(c[i + k + 1] - c[i + k] - u) > tol)) ok = false;
        if (ok) cand.push({ x, y: c[i], u });
      }
    }
    if (!cand.length) return [];
    // the usual line distance on this page
    const hist = new Float64Array(400); for (const q of cand) hist[Math.min(399, Math.round(q.u * 4))]++;
    let bu = 0; for (let i = 1; i < 399; i++) if (hist[i - 1] + hist[i] + hist[i + 1] > hist[bu ? bu - 1 : 0] + hist[bu] + hist[bu + 1]) bu = i;
    const U = bu / 4;
    let chains = [];
    for (const q of cand) {
      if (q.u < U * 0.6 || q.u > U * 1.5) continue;
      let best = null, bd = 1e9;
      for (const ch of chains) {
        if (q.x - ch.x > 14 * U || q.x === ch.x) continue;
        const d = Math.abs(ch.y + ch.s * (q.x - ch.x) - q.y);
        if (d < 0.42 * U && Math.abs(ch.u - q.u) < 0.15 * U && d < bd) { bd = d; best = ch; }
      }
      if (!best) { best = { x: q.x, y: q.y, u: q.u, s: 0, p: [] }; chains.push(best); }
      best.p.push(q);
      const p = best.p, m = p.length, r = Math.min(m, 60), a = p[m - r];      // slope over the last stretch
      best.x = q.x; best.y += (q.y - best.y) * (m < 4 ? 1 : 0.35); best.u += (q.u - best.u) * 0.2;
      if (q.x - a.x > 6 * U) { const q1 = p.slice(m - r, m - (r >> 1)), q2 = p.slice(m - (r >> 1)); const mx = (l) => l.reduce((s, z) => s + z.x, 0) / l.length, my = (l) => med(l.map((z) => z.y)); const dx = mx(q2) - mx(q1); best.s = dx > U ? Math.max(-0.12, Math.min(0.12, (my(q2) - my(q1)) / dx)) : 0; }
    }
    chains = chains.filter((ch) => ch.p.length * step >= 2 * U);
    let st = chains.map((ch) => shape(ch.p, U));
    // pieces of one staff
    st.sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
      const a = st[i], b = st[j]; if (b.x0 < a.x1 - 2 * U) continue;
      const mid = (a.x1 + b.x0) / 2; if (Math.abs(at(a, mid)[0] - at(b, mid)[0]) > 0.6 * U + 0.01 * (b.x0 - a.x1) || Math.abs(a.u - b.u) > 0.15 * U) continue;
      if (st.some((z) => z !== a && z !== b && z.x0 >= a.x1 && z.x1 <= b.x0 && Math.abs(at(z, mid)[0] - at(a, mid)[0]) < U)) continue;
      const g = shape(a.p.concat(b.p), U); let hit = 0, n = 0;
      for (let x = Math.ceil(a.x1); x <= b.x0; x += 2) { n++; if (lineHits(pg, g, x) >= 3) hit++; }
      if (n && hit / n < 0.55) continue;
      st[i] = g; st.splice(j, 1); j = i;
    }
    for (const s of st) stretch(pg, s, U);
    // a shifted copy (ledger lines) or lines of a table: keep the one with the most support
    st.sort((a, b) => b.p.length - a.p.length);
    const keep = [];
    for (const s of st) {
      if (s.x1 - s.x0 < 9 * U || s.p.length * step < 0.08 * (s.x1 - s.x0)) continue;
      const m = (s.x0 + s.x1) / 2;
      if (keep.some((k) => Math.min(k.x1, s.x1) - Math.max(k.x0, s.x0) > 0 && Math.abs(at(k, m)[0] - at(s, m)[0]) < 4.6 * U)) continue;
      keep.push(s);
    }
    keep.sort((a, b) => a.top - b.top);
    return keep;
  }
  // points of a staff -> a smooth line for its top and its line distance
  function shape(p, U) {
    p.sort((a, b) => a.x - b.x);
    const bins = []; let i = 0;
    while (i < p.length) { const e = p[i].x + 3 * U, b = []; while (i < p.length && p[i].x < e) b.push(p[i++]); if (b.length >= 2 || p.length < 8) bins.push([med(b.map((z) => z.x)), med(b.map((z) => z.y)), med(b.map((z) => z.u))]); }
    if (!bins.length) bins.push([p[0].x, p[0].y, p[0].u]);
    const u = med(p.map((z) => z.u));
    for (const b of bins) b[2] = u + Math.max(-0.12 * u, Math.min(0.12 * u, b[2] - u));
    return { p, bins, u, x0: p[0].x, x1: p[p.length - 1].x, top: med(bins.map((b) => b[1])) };
  }
  // [top line, line distance] at x
  function at(s, x) {
    const b = s.bins, n = b.length;
    if (n === 1) return [b[0][1], b[0][2]];
    if (x <= b[0][0] || x >= b[n - 1][0]) {
      const l = x <= b[0][0], a = l ? b[0] : b[n - 1], far = Math.min(n - 1, 5), z = l ? b[far] : b[n - 1 - far];
      return [a[1] + (a[1] - z[1]) / (a[0] - z[0]) * (x - a[0]), a[2]];
    }
    let i = 1; while (b[i][0] < x) i++;
    const f = (x - b[i - 1][0]) / (b[i][0] - b[i - 1][0]);
    return [b[i - 1][1] + (b[i][1] - b[i - 1][1]) * f, b[i - 1][2] + (b[i][2] - b[i - 1][2]) * f];
  }
  function lineHits(pg, s, x) {
    const [t, u] = at(s, x); let n = 0; x = Math.round(x); if (x < 0 || x >= pg.w) return 0;
    for (let k = 0; k < 5; k++) { const y = Math.round(t + k * u); if (y < 1 || y >= pg.h - 1) continue; if (pg.ink[y * pg.w + x] || pg.ink[(y - 1) * pg.w + x] || pg.ink[(y + 1) * pg.w + x]) n++; }
    return n;
  }
  // all black between the lines too: a thick bar or the dark edge of a scan, not a staff
  function solid(pg, s, x) {
    const [t, u] = at(s, x); x = Math.round(x);
    for (let k = 0; k < 4; k++) { const y = Math.round(t + (k + 0.5) * u); if (y < 0 || y >= pg.h || !pg.ink[y * pg.w + x]) return false; }
    return true;
  }
  function stretch(pg, s, U) {
    for (const d of [-1, 1]) {
      let x = d < 0 ? s.x0 : s.x1, last = x, miss = 0;
      while (x > 0 && x < pg.w - 1 && miss < 3 * U) { x += d; if (lineHits(pg, s, x) >= 4 && !solid(pg, s, x)) { if (miss < 1.5 * U) last = x; miss = 0; } else miss++; }
      if (d < 0) s.x0 = last; else s.x1 = last;
    }
  }

  /* ---------- one staff, straightened, on the reader's canvas ---------- */
  const CW = 1280, CH = 256;
  function canvas(pg, staves, i) {
    const s = staves[i], u = s.u, x0 = s.x0 - 2 * u, x1 = s.x1 + 2 * u;
    let up = 4 * u, dn = 4 * u;                          // room above and below, up to the next staff
    const mid = (s.x0 + s.x1) / 2, t = at(s, mid)[0];
    for (const o of staves) {
      if (o === s || o.x0 > s.x1 || o.x1 < s.x0) continue;
      const [ot, ou] = at(o, mid);
      if (ot < t) up = Math.min(up, Math.max(u, t - (ot + 4 * ou))); else dn = Math.min(dn, Math.max(u, ot - (t + 4 * u)));
    }
    const W = x1 - x0, H = up + 4 * u + dn, k = Math.min(CW / W, CH / H), w = Math.floor(W * k), h = Math.floor(H * k), oy = (CH - h) >> 1;
    const out = new Uint8Array(CW * CH).fill(255), n = Math.max(1, Math.min(4, Math.ceil(1 / k)));
    for (let x = 0; x < w; x++) {
      const [top, uu] = at(s, x0 + (x + 0.5) / k), r = uu / u;
      for (let y = 0; y < h; y++) {
        let v = 0;
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) v += px(pg, x0 + (x + (a + 0.5) / n) / k, top + ((y + (b + 0.5) / n) / k - up) * r);
        out[(y + oy) * CW + x] = Math.round(v / (n * n));
      }
    }
    const page = (cx, cy) => { const X = x0 + cx / k, [top, uu] = at(s, X); return [X, top + ((cy - oy) / k - up) * uu / u]; };
    return { d: out, page };
  }
  function px(pg, x, y) {
    x -= 0.5; y -= 0.5; const X = Math.floor(x), Y = Math.floor(y); if (X < 0 || Y < 0 || X >= pg.w - 1 || Y >= pg.h - 1) return 255;
    const i = Y * pg.w + X, d = pg.d, f = x - X, g = y - Y;
    return (d[i] * (1 - f) + d[i + 1] * f) * (1 - g) + (d[i + pg.w] * (1 - f) + d[i + pg.w + 1] * f) * g;
  }

  /* ---------- systems: staves played together ---------- */
  // is staff a joined to the staff below it by a line at the left edge?
  function joined(pg, a, b) {
    const x0 = (a.x0 + b.x0) / 2, u = a.u; if (Math.abs(a.x0 - b.x0) > 5 * u) return false;
    let best = 0;
    for (let dx = -2.5 * u; dx <= 1.5 * u; dx++) {
      const xa = a.x0 + dx, xb = b.x0 + dx, y0 = at(a, xa)[0] + 4 * a.u, y1 = at(b, xb)[0]; let n = 0, hit = 0;
      for (let y = y0 + 2; y < y1 - 2; y++) {
        const x = Math.round(xa + (xb - xa) * (y - y0) / (y1 - y0)), i = Math.round(y) * pg.w + x; n++;
        if (x < 2 || x > pg.w - 3 || !(pg.ink[i] || pg.ink[i - 1] || pg.ink[i + 1])) continue;
        let l = x, r = x; while (l > 0 && x - l < 2 * u && (pg.ink[i - x + l - 1] || l === x)) l--; while (r < pg.w - 1 && r - x < 2 * u && (pg.ink[i - x + r + 1] || r === x)) r++;
        if (r - l < 1.2 * u) hit++;                       // thicker: the dark edge of a scan
      }
      if (n) best = Math.max(best, hit / n);
    }
    return best > 0.8;
  }
  const links = (pg, st) => st.map((s, i) => i + 1 < st.length && joined(pg, s, st[i + 1]));
  // how much of a bar line stands at x in this staff (0 to 1)
  function barInk(pg, s, x) {
    let best = 0; const u = s.u;
    for (let dx = -1.3 * u; dx <= 1.3 * u; dx++) {
      const X = Math.round(x + dx), [t, uu] = at(s, X); let n = 0, hit = 0;
      for (let y = Math.round(t); y <= t + 4 * uu; y++) { n++; const i = y * pg.w + X; if (X > 0 && X < pg.w - 1 && (pg.ink[i] || pg.ink[i - 1] || pg.ink[i + 1])) hit++; }
      if (n) best = Math.max(best, hit / n);
    }
    return best;
  }

  /* ---------- symbols -> notes with times ---------- */
  const EPS = 1e-3, STEP = 'CDEFGAB', PC = [0, 2, 4, 5, 7, 9, 11], SHARPS = [3, 0, 4, 1, 5, 2, 6];
  const same = (a, b) => Math.abs(a - b) < EPS;
  // length in quarter notes of a symbol such as "note_8." (12 = a triplet eighth)
  function quarters(r) {
    const k = r.split('_')[1]; if (/G/.test(k)) return 0;
    const n = parseInt(k, 10), dots = (k.match(/\./g) || []).length; if (!n) return 4;
    return 4 / n * (2 - Math.pow(0.5, dots));
  }
  const plain = (d) => { for (const [a, b] of [[3, 2], [5, 4], [7, 4]]) for (const v of [4, 2, 1, 0.5, 0.25]) for (const dot of [1, 1.5]) if (same(d, v * dot * b / a)) return v * dot; return d; };
  function readStaff(k, V) {
    const groups = []; let join = false;
    k.r.forEach((r, i) => {
      const t = V.r[r]; if (t === 'chord') { join = true; return; }
      const o = { r: t, p: V.p[k.p[i]], l: V.l[k.l[i]], pos: V.pos[k.pos[i]], s: V.s[k.s[i]], a: V.a[k.a[i]], x: k.pt[i][0], y: k.pt[i][1] };
      if (join && groups.length) groups[groups.length - 1].push(o); else groups.push([o]);
      join = false;
    });
    const st = { clef: null, keys: [], bt: null, bars: [], startRepeat: false };
    let bar = null, t = 0, sounding = [], free = {}, shift = 0, oct = 0, nk = null, x = null;
    const open = () => { if (!bar) { bar = { ev: [], rests: [], end: null, x: null }; t = 0; sounding = []; free = {}; } return bar; };
    const close = (type, X) => {
      if (!bar || (!bar.ev.length && !bar.rests.length)) {
        if (/Start$/.test(type)) { if (st.bars.length && type === 'repeatEndStart') st.bars[st.bars.length - 1].end = 'repeatEnd'; st.next = true; } else if (st.bars.length && /repeat|double/.test(type)) st.bars[st.bars.length - 1].end = type;
        return;
      }
      bar.end = type === 'repeatEndStart' ? 'repeatEnd' : type === 'repeatStart' ? 'doublebarline' : type; bar.x = X; bar.len = Math.max(...bar.ev.map((e) => e.t + e.d), ...bar.rests.map((e) => e.t + e.d));
      if (/Start$/.test(type)) st.next = true;
      st.bars.push(bar); bar = null;
    };
    for (const g of groups) {
      const timed = g.filter((o) => /^(note|rest)_/.test(o.r) && !/^rest_\d+m$/.test(o.r));
      for (const o of g) {
        if (/^clef/.test(o.r) && !/^lower/.test(o.pos)) { if (!st.clef) st.clef = o.r; shift = /8va$/.test(o.r) ? 1 : /8vb$/.test(o.r) ? -1 : 0; }
        else if (/^keySignature/.test(o.r)) { const v = +o.r.split('_')[1]; if (!st.keys.length || st.keys[st.keys.length - 1].k !== v) { st.keys.push({ bar: st.bars.length + (bar && bar.ev.length ? 1 : 0), k: v }); } }
        else if (/^timeSignature/.test(o.r)) { const v = +o.r.split('/')[1]; (st.times = st.times || []).push({ bar: st.bars.length, bt: v }); if (!st.bt) st.bt = v; }
        else if (/^octaveShift_/.test(o.r)) oct = /8va/.test(o.r) ? 1 : -1; else if (o.r === 'octaveShiftStop') oct = 0;
        else if (o.r === 'voltaStart') { open().volta = true; }
        else if (/^voltaStop|^voltaDisc/.test(o.r)) { if (bar) bar.voltaEnd = true; else if (st.bars.length) st.bars[st.bars.length - 1].voltaEnd = true; }
        else if (/^rest_\d+m$/.test(o.r)) { open().rests.push({ t: 0, d: 4 * parseInt(o.r.slice(5), 10), multi: true, x: o.x }); }
      }
      if (timed.length) {
        open(); if (st.next) { bar.startRepeat = true; st.next = false; }
        const list = timed.map((o) => ({ ...o, d: quarters(o.r) }));
        t = Math.max(t, ...list.map((o) => (o.d ? free[o.pos] || 0 : 0)));
        sounding = sounding.filter((e) => e > t + EPS);
        const real = list.filter((o) => o.d > 0);
        for (const o of real) {
          if (/^rest/.test(o.r)) { bar.rests.push({ t, d: o.d, pos: o.pos, x: o.x, y: o.y, whole: o.r === 'rest_0' || o.r === 'rest_1' }); continue; }
          const si = STEP.indexOf(o.p[0]); if (si < 0) continue;
          const oc = +o.p[1] + shift + oct, al = { '#': 1, '##': 2, b: -1, bb: -2 }[o.l] || 0;
          if (bar.ev.some((e) => same(e.t, t) && e.dn === si + 7 * oc && e.al === al && e.pos === o.pos)) continue;      // read twice
          bar.ev.push({ t, d: o.d, m: 12 * (oc + 1) + PC[si] + al, dn: si + 7 * oc, al, nat: o.l === 'N', pos: o.pos, tieA: /slurStart/.test(o.s), tieB: /slurStop/.test(o.s), x: o.x, y: o.y });
        }
        for (const o of real.slice().sort((a, b) => b.d - a.d)) free[o.pos] = t + o.d;
        if (real.length) { sounding.push(...real.map((o) => t + o.d)); t = Math.min(...sounding); sounding = sounding.filter((e) => e > t + EPS); }
      }
      const b = g.find((o) => /barline|repeat/.test(o.r)); if (b) close(b.r, b.x);
    }
    if (bar) { bar.open = true; close('barline', null); }
    return st;
  }

  /* pages: [{ w, h, staves, links, k: [symbols of each staff], pg }] -> the piece */
  function assemble(pages, V) {
    const systems = [];
    pages.forEach((P, pi) => {
      const S = P.staves.map((s, i) => ({ s, st: readStaff(P.k[i], V), pg: P.pg, page: pi })).map((o, i) => ({ ...o, join: P.links[i] })).filter((o) => o.st.bars.length);
      if (!S.length) return;
      // the line at the left can be too faint, or lost in the dark edge of a scan: the clefs show which staves belong together
      const bass = (o) => /^clef_F/.test(o.st.clef || ''), pair = (i) => !bass(S[i]) && S[i + 1] && bass(S[i + 1]);
      const choir = S.length % 4 === 0 && S.every((o, i) => o.join === (i % 4 < 3));           // two pairs in one system, choir and organ
      const solo = S.map((o, i) => i).filter((i) => S[i + 1] && !bass(S[i]) && pair(i + 1)), yes = solo.filter((i) => S[i].join).length;
      S.forEach((o, i) => { if (!S[i + 1]) o.join = false; else if (pair(i)) o.join = true; else if (bass(o) && !bass(S[i + 1]) && !choir) o.join = false; else if (solo.includes(i)) o.join = yes * 2 >= solo.length && yes > 0; });
      let cur = [];
      S.forEach((o) => { cur.push(o); if (!o.join) { systems.push(cur); cur = []; } });
    });
    if (!systems.length) throw new Error('no music was found on the page');
    fixClefs(systems);
    // a page can hold two songs: a heavy final bar, then a line that starts with a time signature again
    const pieces = [[]];
    systems.forEach((sy, i) => {
      const before = systems[i - 1], last = before && before.map((o) => o.st.bars[o.st.bars.length - 1].end);
      const k0 = (x) => { const q = x[0].st.keys[0]; return q && q.bar === 0 ? q.k : null; };
      const other = before && before[0].page === sy[0].page && k0(sy) != null && systems.slice(0, i).some((x) => k0(x) != null) && k0(sy) !== k0(systems.slice(0, i).filter((x) => k0(x) != null).pop()) && systems.length > 2;
      if (other && far(systems, i) && far.sure) pieces.push([]);
      else if (before && (last.some((e) => e === 'bolddoublebarline') || before[0].page === sy[0].page) && sy.every((o) => o.st.times && o.st.times[0].bar === 0) && far(systems, i)) pieces.push([]);
      pieces[pieces.length - 1].push(sy);
    });
    return pieces.map(piece);
  }
  // is the space above system i wider than usual, as for a new title?
  function far(systems, i) {
    far.sure = false; const a = systems[i - 1], b = systems[i], low = (o) => o.s.top + 4 * o.s.u; if (a[0].page !== b[0].page) return true;
    const gaps = []; for (let j = 1; j < systems.length; j++) if (systems[j][0].page === systems[j - 1][0].page) gaps.push(systems[j][0].s.top - low(systems[j - 1][systems[j - 1].length - 1]));
    const g = b[0].s.top - low(a[a.length - 1]); far.sure = gaps.length > 1; return gaps.length < 2 ? a.some((o) => o.st.bars[o.st.bars.length - 1].end === 'bolddoublebarline') : g > 1.25 * Math.min(...gaps);
  }
  // a treble staff read as a bass staff (its clef is lost at the edge of the page) while it is a treble staff in every other line
  function fixClefs(systems) {
    const N = Math.max(...systems.map((s) => s.length)), all = systems.filter((s) => s.length === N); if (N < 2 || all.length < 3) return;
    for (let k = 0; k < N; k++) {
      const F = (o) => /^clef_F4/.test(o.st.clef || ''), G = (o) => /^clef_G2$/.test(o.st.clef || ''), fs = all.filter((s) => F(s[k])), gs = all.filter((s) => G(s[k]));
      const from = fs.length === 1 && gs.length === all.length - 1 && k < N - 1 ? fs[0] : gs.length === 1 && fs.length === all.length - 1 && k === N - 1 ? gs[0] : null; if (!from) continue;
      const o = from[k], up = F(o) ? 12 : -12; let key = o.st.keys.length ? o.st.keys[0].k : 0;
      o.st.clef = up > 0 ? 'clef_G2' : 'clef_F4';
      for (const b of o.st.bars) { b.clefFixed = true; for (const e of b.ev) { const was = keyAlt(key, e.dn), dn = e.dn + up; e.al = e.al === was ? keyAlt(key, dn) : e.al; e.dn = dn; e.m = 12 * (Math.floor(dn / 7) + 1) + PC[dn % 7] + e.al; } }
    }
  }
  const keyAlt = (key, dn) => { const s = dn % 7; return key > 0 && SHARPS.slice(0, key).includes(s) ? 1 : key < 0 && SHARPS.slice(7 + key).includes(s) ? -1 : 0; };

  /* one song: its bars in order, with the common bar length */
  function piece(systems) {
    const lens = new Map(); for (const sy of systems) for (const o of sy) for (const b of o.st.bars) { const l = Math.round(b.len * 48) / 48; lens.set(l, (lens.get(l) || 0) + 1); }
    let bt = null; for (const sy of systems) for (const o of sy) if (!bt && o.st.bt) bt = o.st.bt;
    let full = [...lens].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    if (!bt) {                                               // no time signature on the page: six quavers in two groups, or three beats?
      let six = 0, three = 0; for (const sy of systems) for (const o of sy) for (const b of o.st.bars) if (same(b.len, 3)) { const on = (t) => b.ev.some((e) => same(e.t, t)); if (on(1.5) && !on(1)) six++; else if (on(1) && !on(1.5)) three++; }
      bt = !same(full % 1, 0) || (same(full, 3) && six > three) ? 8 : 4;
    }
    let beats = full * bt / 4; while (!same(beats, Math.round(beats)) && bt < 32) { bt *= 2; beats *= 2; } beats = Math.max(1, Math.round(beats)); full = beats * 4 / bt;
    const bars = [], keys = [];
    systems.forEach((sy, si) => {
      // the key signature most staves of the line agree on
      const at0 = sy.map((o) => o.st.keys.filter((q) => q.bar === 0).pop()).filter(Boolean).map((q) => q.k);
      if (at0.length) keys.push({ bar: bars.length, k: vote(at0), sure: at0.length > 1 && at0.every((k) => k === at0[0]) });
      const later = sy[0].st.keys.filter((q) => q.bar > 0 && sy.every((o) => o.st.keys.some((z) => z.k === q.k && Math.abs(z.bar - q.bar) < 2)));
      const base = bars.length;
      for (const b of mergeBars(sy, full)) bars.push({ ...b, sys: si, unsure: b.unsure || b.staves.some((c) => c.clefFixed) });
      for (const q of later) if (base + q.bar < bars.length) keys.push({ bar: base + q.bar, k: q.k, sure: true });
    });
    let T = 0; for (const b of bars) { b.t = T; T += b.len; }
    // bars of an odd length are fine only at the start, the end, or as two halves of one bar
    bars.forEach((b, i) => {
      if (same(b.len, full)) return; const p = bars[i - 1], n = bars[i + 1];
      if (i === 0 && b.len < full) return; if (i === bars.length - 1 && b.len < full) return;
      if ((p && same(p.len + b.len, full)) || (n && same(n.len + b.len, full))) return;
      b.unsure = true;
    });
    const lines = systems.map((sy) => ({ page: sy[0].page, staves: sy.map((o) => o.s) }));
    return { bars, lines, full, beats, bt, keys, n: Math.max(...systems.map((s) => s.length)), clefs: systems.reduce((a, s) => (s.length > a.length ? s : a), []).map((o) => o.st.clef) };
  }

  /* a song in the app's own form: soprano and alto from the upper staff, tenor and bass from the lower one, every note kept.
     A descant or solo on a staff of its own above them stays apart, as part D (parts.D, rests.D, and music.top says what it is). */
  function toSong(P) {
    const parts = { S: [], A: [], T: [], B: [] }, rests = { S: [], A: [], T: [], B: [] }, { bars, n } = P;
    const low = (k) => /^clef_F/.test(P.clefs[k] || '');
    // notes of every staff on one time line, ties joined
    const staff = Array.from({ length: n }, () => ({ ev: [], rests: [] }));
    bars.forEach((b, i) => {
      const off = b.staves.length < n ? place(b.staves.length) : (k) => k;
      b.staves.forEach((c, k) => { const s = staff[off(k)]; for (const e of c.ev) s.ev.push({ ...e, t: b.t + e.t, bar: i, seg: [e.d] }); for (const r of c.rests) if (r.d) s.rests.push({ ...r, t: b.t + r.t }); });
    });
    function place(m) { return (k) => (m === 1 ? 0 : k + n - m); }         // a line with fewer staves leaves out the solo staff on top
    for (const s of staff) {
      s.ev.sort((a, b) => a.t - b.t || b.m - a.m);
      const out = [], held = [];
      for (const e of s.ev) {
        const p = held.find((x) => x.m === e.m && x.tie && same(x.t + x.d, e.t)); 
        if (p && e.tieB) { p.d += e.d; p.seg.push(e.d); p.tie = e.tieA; continue; }
        e.tie = e.tieA; out.push(e); held.push(e); if (held.length > 24) held.shift();
      }
      // one curve is often read for a chord that is held in both voices: the other note is held too when nothing in it changes
      for (let k = 0; k < out.length; k++) {
        const e = out[k]; if (e.seg.length < 1) continue;
        const p = out.find((x) => x !== e && x.m === e.m && x.seg.length === 1 && same(x.t + x.d, e.t)); if (!p) continue;
        if (out.some((x) => x !== p && x !== e && same(x.t, p.t) && x.seg.length === e.seg.length + 1 && same(x.seg[0], p.d) && x.seg.slice(1).every((d, j) => same(d, e.seg[j])))) { p.d += e.d; p.seg.push(...e.seg); p.tie = e.tie; out.splice(k--, 1); }
      }
      s.ev = out;
      const by = new Map(); for (const e of out) { const q = Math.round(e.t * 960); by.set(q, (by.get(q) || 0) + 1); }
      s.many = by.size ? [...by.values()].filter((x) => x > 1).length / by.size : 0;
    }
    const put = (v, e, lay) => {
      const twin = parts[v].find((x) => same(x[0], e.t) && x[2] === e.m); if (twin) { if (e.d > twin[1]) { twin[1] = e.d; twin[4] = e.seg.length > 1 ? e.seg.slice() : 0; } return; }
      parts[v].push([e.t, e.d, e.m, e.dn, e.seg.length > 1 ? e.seg.slice() : 0, lay || 0, 0]);
    };
    const rest = (v, s, pos) => { for (const r of s.rests) if (!pos || (r.pos || 'upper') === pos) rests[v].push([r.t, r.d]); };
    // one staff that carries two voices; hi and lo are its parts, outer the one on the edge
    const two = (s, hi, lo, outer) => {
      let i = 0, busyHi = -1, busyLo = -1; const inner = outer === hi ? lo : hi, chordal = s.many > 0.5;
      while (i < s.ev.length) {
        const t = s.ev[i].t, g = []; while (i < s.ev.length && same(s.ev[i].t, t)) g.push(s.ev[i++]);
        g.sort((a, b) => b.m - a.m); const dn = g.filter((e) => /2$/.test(e.pos)), up = g.filter((e) => !/2$/.test(e.pos));
        if (dn.length) {
          if (up.length) {
            // the upper line is the higher one, whatever the reader called it
            const flip = up[0].m < dn[0].m && up[up.length - 1].m < dn[dn.length - 1].m, H = flip ? dn : up, L = flip ? up : dn;
            put(hi, H[0]); H.slice(1).forEach((e) => put(hi, e)); L.forEach((e) => put(lo, e));
          } else if (busyHi <= t + EPS && busyLo > t + EPS) dn.forEach((e) => put(hi, e)); else dn.forEach((e) => put(lo, e));
        } else if (up.length > 1) {
          if (outer === hi) { put(hi, up[0]); up.slice(1).forEach((e) => put(lo, e, busyLo > t + EPS ? 2 : 0)); } else { const b = up[up.length - 1]; put(lo, b); up.slice(0, -1).forEach((e) => put(hi, e, busyHi > t + EPS ? 2 : 0)); }
        } else if (chordal && busyHi <= t + EPS && busyLo <= t + EPS && !s.rests.some((r) => r.t <= t + EPS && r.t + r.d > t + EPS)) { put(hi, up[0]); put(lo, up[0]); }                  // both voices on one note
        else if (busyHi > t + EPS && busyLo <= t + EPS) put(lo, up[0]); else if (busyLo > t + EPS && busyHi <= t + EPS) put(hi, up[0]); else put(outer, up[0]);
        const end = (v) => parts[v].reduceRight((x, e) => (x == null && same(e[0], t) ? e[0] + e[1] : x), null);
        busyHi = Math.max(busyHi, end(hi) || -1); busyLo = Math.max(busyLo, end(lo) || -1);
      }
      if (s.ev.some((e) => /2$/.test(e.pos)) || s.rests.some((r) => /2$/.test(r.pos || ''))) { rest(hi, s, 'upper'); rest(lo, s, 'upper2'); } else rest(outer, s);
      void inner;
    };
    const extra = (s, v) => { for (const e of s.ev) if (!'SATB'.split('').some((x) => parts[x].some((q) => q[2] === e.m && q[0] <= e.t + EPS && q[0] + q[1] >= e.t + e.d - EPS))) put(v, e, 1); };
    const mono = (k) => staff[k].many < 0.15;
    // the staves above the choir's two that have notes of their own
    const own = (k, on) => { const at = new Set(staff[on].ev.map((e) => Math.round(e.t * 960) + ':' + e.m)), l = staff[k].ev; return l.length > 0 && l.filter((e) => at.has(Math.round(e.t * 960) + ':' + e.m)).length < 0.7 * l.length; };
    const apart = (k) => { parts.D = parts.D || []; rests.D = rests.D || []; for (const e of staff[k].ev) put('D', e); rest('D', staff[k]); };
    const choir = () => { for (let k = n - 4; k < n; k++) { const v = 'SATB'[k - n + 4]; for (const e of staff[k].ev) put(v, e); rest(v, staff[k]); } };
    let under = Array.from({ length: n }, (_, k) => (k === n - 1 && n > 1 ? 'B' : k === n - 2 || n === 1 ? 'S' : ''));      // whose words stand under each staff
    if (n === 1) two(staff[0], ...(low(0) ? ['T', 'B', 'B'] : ['S', 'A', 'S']));
    else if (n === 2) { two(staff[0], 'S', 'A', 'S'); two(staff[1], 'T', 'B', 'B'); }
    else if (n === 3 && !low(0) && !low(1) && low(2) && own(0, 1)) { apart(0); under[0] = 'D'; two(staff[1], 'S', 'A', 'S'); two(staff[2], 'T', 'B', 'B'); }
    else if (n === 5 && [0, 1, 2, 3, 4].every(mono) && ![0, 1, 2].some(low) && low(4) && own(0, 1)) { apart(0); choir(); under = ['D', 'S', '', '', 'B']; }
    else if (n === 3) { under = ['S', '', 'B']; for (const e of staff[0].ev) put('S', e); rest('S', staff[0]); for (const e of staff[1].ev) if (!parts.S.some((q) => q[2] === e.m && same(q[0], e.t))) put('A', e); rest('A', staff[1]); two(staff[2], 'T', 'B', 'B'); }
    else if ([0, 1, 2, 3].every(mono)) { under = ['S', '', '', 'B']; 'SATB'.split('').forEach((v, k) => { for (const e of staff[k].ev) put(v, e); rest(v, staff[k]); }); for (let k = 4; k < n; k++) extra(staff[k], low(k) ? 'B' : 'A'); }
    else { two(staff[n - 2], 'S', 'A', 'S'); two(staff[n - 1], 'T', 'B', 'B'); for (let k = 0; k < n - 2; k++) if (n === 4 && !low(0) && !low(1) && !low(2) && own(k, 2)) { apart(k); under[k] = 'D'; } else extra(staff[k], low(k) ? 'T' : 'A'); }
    const r3 = (x) => +x.toFixed(4);
    for (const v of Object.keys(parts)) { parts[v].sort((a, b) => a[0] - b[0] || b[2] - a[2]); parts[v] = parts[v].map((e) => { const o = [r3(e[0]), r3(e[1]), e[2], e[3]]; if (e[4] || e[5]) o.push(e[4] ? e[4].map(r3) : 0, e[5]); return o; }); rests[v] = rests[v].map((e) => e.map(r3)); }
    const { beats, bt } = P, compound = bt === 8 && beats % 3 === 0 && beats > 3;
    const measures = bars.map((b, i) => {
      const xs = new Map(); b.staves.forEach((c) => c.ev.concat(c.rests).forEach((e) => { if (e.x == null) return; const q = r3(b.t + e.t); if (!xs.has(q)) xs.set(q, []); xs.get(q).push(e.x); }));
      let last = b.x0; const pts = [...xs].sort((a, c) => a[0] - c[0]).map(([t, l]) => { const x = Math.max(last + 1, Math.min(b.x1, med(l))); last = x; return [t, +x.toFixed(1)]; });
      const u = (b.y1 - b.y0) * 0.04, m = [r3(b.t), r3(b.len), b.page, b.sys, +b.x0.toFixed(1), +b.x1.toFixed(1), +(b.y0 - u).toFixed(1), +(b.y1 + u).toFixed(1), pts];
      const nx = bars[i + 1]; if (nx && nx.sys !== b.sys && b.staves.every((c) => c.open) && same(b.len + nx.len, P.full)) m.push(1);
      return m;
    });
    // key: the one most lines show; a change counts only when the reader is sure of it
    const count = {}; for (const k of P.keys) count[k.k] = (count[k.k] || 0) + 1;
    const first = P.keys.length ? P.keys[0].k : 0, keys = []; let cur = P.keys.length > 2 && count[first] === 1 ? +Object.keys(count).sort((a, b) => count[b] - count[a])[0] : first; const key = cur;
    P.keys.forEach((q, i) => { const nx = P.keys[i + 1]; if (q.k !== cur && q.sure && (!nx || nx.k === q.k)) { cur = q.k; keys.push([r3(bars[q.bar].t), cur]); } });
    const music = { key, beats, beatType: bt, tempo: compound ? 58 : bt === 2 ? 60 : 92, measures, parts, rests, conf: 1, src: 'print' };
    if (keys.length) music.keys = keys;
    if (parts.D) music.top = staff[n - 2].many > 0.5 || n === 5 ? 'Descant' : 'Solo';
    const each = repeats(bars); if (each) music.play = { each };
    const check = bars.map((b, i) => (b.unsure ? i : -1)).filter((i) => i >= 0);
    return { music, check, under };
  }
  /* repeat signs and first and second endings: the stretches in the order they are played */
  function repeats(bars) {
    if (!bars.some((b) => b.end === 'repeatEnd')) return null;
    const out = [], end = (b) => b.t + b.len; let from = 0;
    for (let i = 0; i < bars.length; i++) {
      if (bars[i].startRepeat) from = i;
      if (bars[i].end !== 'repeatEnd') continue;
      let v = -1; for (let j = i; j >= from; j--) if (bars[j].volta) { v = j; break; }
      out.push([bars[from].t, end(bars[i])]);
      if (v > from) out.push([bars[from].t, bars[v].t]); else out.push([bars[from].t, end(bars[i])]);
      from = i + 1;
    }
    const all = []; let pos = 0;                                       // the stretches between the repeats
    for (const [a, b] of out) { if (a > pos + EPS) all.push([pos, a]); all.push([a, b]); pos = Math.max(pos, b); }
    const L = end(bars[bars.length - 1]); if (pos < L - EPS) all.push([pos, L]);
    const join = []; for (const [a, b] of all) { const p = join[join.length - 1]; if (p && same(p[1], a)) p[1] = b; else join.push([a, b]); }
    return join.map((q) => q.map((x) => +x.toFixed(4)));
  }

  /* the bars of the staves of one system, lined up */
  function mergeBars(sy, full) {
    const u = sy[0].s.u, N = Math.max(...sy.map((o) => o.st.bars.length));
    let cols = sy.map((o) => o.st.bars.map((b) => ({ ...b })));
    if (cols.some((c) => c.length !== N)) {
      // bar lines seen in one staff only: is there really a line in all of them?
      const marks = []; cols.forEach((c, k) => c.forEach((b, j) => { if (j === c.length - 1 || b.x == null) return; const m = marks.find((z) => Math.abs(z.x - b.x) < 2.2 * u && !z.k.includes(k)); if (m) { m.x = (m.x * m.k.length + b.x) / (m.k.length + 1); m.k.push(k); } else marks.push({ x: b.x, k: [k], type: b.end }); }));
      marks.sort((a, b) => a.x - b.x);
      const lines = marks.filter((m) => m.k.length === sy.length || (m.k.length * 2 > sy.length && sy.length > 2) || (sy[0].pg ? sy.every((o) => barInk(o.pg, o.s, m.x) > 0.93) : true));
      cols = cols.map((c, k) => {
        const out = []; let cur = null, off = 0, li = 0;
        const add = (b) => { if (!cur) { cur = { ...b }; off = b.len; } else { cur.ev = cur.ev.concat(b.ev.map((e) => ({ ...e, t: e.t + off }))); cur.rests = cur.rests.concat(b.rests.map((e) => ({ ...e, t: e.t + off }))); off += b.len; cur.len = off; cur.end = b.end; cur.x = b.x; cur.volta = cur.volta || b.volta; cur.voltaEnd = b.voltaEnd; cur.moved = true; } };
        c.forEach((b, j) => {
          // lines inside this bar that this staff did not report: cut it there
          let rest = b; const endX = j === c.length - 1 || b.x == null ? Infinity : b.x;
          while (li < lines.length && lines[li].x < endX - 2.2 * u) {
            const X = lines[li].x, all = rest.ev.concat(rest.rests), right = all.filter((e) => e.x > X); if (!right.length || right.length === all.length) { li++; if (!right.length) { continue; } add({ ev: [], rests: [], len: 0, end: 'barline', x: X }); out.push(cur); cur = null; continue; }
            const cut = Math.min(...right.map((e) => e.t)), L = (e) => e.x <= X || e.t < cut - EPS;
            add({ ...rest, ev: rest.ev.filter(L), rests: rest.rests.filter(L), len: cut, end: lines[li].type, x: X, moved: true }); out.push(cur); cur = null;
            rest = { ...rest, startRepeat: false, volta: false, ev: rest.ev.filter((e) => !L(e)).map((e) => ({ ...e, t: e.t - cut })), rests: rest.rests.filter((e) => !L(e)).map((e) => ({ ...e, t: e.t - cut })), len: rest.len - cut, moved: true }; li++;
          }
          add(rest);
          if (j === c.length - 1 || (li < lines.length && Math.abs(lines[li].x - b.x) <= 2.2 * u)) { out.push(cur); cur = null; if (j < c.length - 1) li++; }
        });
        if (cur) out.push(cur);
        return out;
      });
    }
    const M = Math.max(...cols.map((c) => c.length)), out = [], P0 = sy[0], P1 = sy[sy.length - 1];
    let left = Math.min(...sy.map((o) => o.s.x0));
    for (let j = 0; j < M; j++) {
      const cs = cols.map((c) => c[j] || { ev: [], rests: [], len: 0, end: 'barline', x: null, lost: true });
      const xs = cs.map((c) => c.x).filter((x) => x != null), x1 = j === M - 1 || !xs.length ? Math.max(...sy.map((o) => o.s.x1)) : med(xs);
      const ls = cs.map((c) => c.len);
      const only = cs.map((c) => !c.ev.length && c.rests.length === 1 && (c.rests[0].whole || c.rests[0].multi));      // a bar's rest fits any bar
      const real = ls.filter((l, k) => !only[k] && l > 0);
      let len = real.length ? (real.every((l) => same(l, real[0])) ? real[0] : real.some((l) => same(l, full)) ? full : vote(real)) : full, unsure = cs.some((c, k) => c.lost || (!only[k] && !same(c.len, len)));
      if (unsure) cs.forEach((c, k) => { if (!only[k] && !same(c.len, len)) { const f = repair(c, len, cs, k, u); if (f) cs[k] = f; } });
      cs.forEach((c, k) => { if (only[k]) c.rests[0].d = len; else if (fill(c, len)) unsure = true; });
      out.push({ len, unsure, staves: cs, page: P0.page, x0: left, x1, y0: at(P0.s, (left + x1) / 2)[0], y1: at(P1.s, (left + x1) / 2)[0] + 4 * P1.s.u, end: (cs.filter((c) => /repeat/.test(c.end)).length * 2 > cs.length && cs.find((c) => /repeat/.test(c.end)) || cs.find((c) => /double/.test(c.end)) || cs.find((c) => c.end !== 'barline' && !/repeat/.test(c.end)) || cs.find((c) => c.end !== 'barline') || cs[0]).end, startRepeat: cs.filter((c) => c.startRepeat).length * 2 > cs.length, volta: cs.some((c) => c.volta), voltaEnd: cs.some((c) => c.voltaEnd) });
      left = x1;
    }
    return out;
  }
  // silence is always printed as a rest: a note that ends with nothing after it was read too short
  function fill(c, len) {
    const on = [...new Set(c.ev.concat(c.rests).map((e) => Math.round(e.t * 960)))].map((q) => q / 960).concat(len).sort((a, b) => a - b); let did = false;
    for (const e of c.ev) {
      const end = e.t + e.d, next = on.find((t) => t > e.t + EPS); if (end > len - EPS || on.some((t) => same(t, end))) continue;
      const to = on.find((t) => t > end + EPS), v = to - e.t; if (to == null || next < end - EPS || ![4, 3, 2, 1.5, 1, 0.75, 0.5].some((d) => same(d, v))) continue;
      e.d = v; did = true;
    }
    return did;
  }
  const vote = (l) => { const c = {}; let b = l[0]; for (const x of l) { c[x] = (c[x] || 0) + 1; if (c[x] > c[b] || (c[x] === c[b] && x > b)) b = x; } return b; };

  /* a staff whose notes do not fill the bar: use the places of the notes, which stand above or below those of a staff that does */
  function repair(c, len, cs, k, u) {
    if (!c.ev.length) return null;
    const plainer = { ...c, ev: c.ev.map((e) => ({ ...e, d: plain(e.d) })) };
    const ref = cs.find((o, j) => j !== k && same(o.len, len) && o.ev.length);
    if (!ref) return null;
    const at0 = []; for (const e of ref.ev.concat(ref.rests)) { const z = at0.find((q) => same(q.t, e.t)); if (z) z.xs.push(e.x); else at0.push({ t: e.t, xs: [e.x] }); }
    for (const z of at0) z.x = med(z.xs);
    const all = plainer.ev.concat(c.rests.map((r) => ({ ...r, rest: true }))), times = [...new Set(c.ev.concat(c.rests).map((e) => Math.round(e.t * 960)))].sort((a, b) => a - b);
    const key = (e, i) => Math.round((i < c.ev.length ? c.ev[i] : c.rests[i - c.ev.length]).t * 960);
    const cols = times.map((q) => { const l = all.filter((e, i) => key(e, i) === q); return { q, l, x: med(l.map((e) => e.x)), t: null }; });
    let last = -1; for (const o of cols) { let b = null; for (const z of at0) if (z.t > last + EPS && Math.abs(z.x - o.x) < 1.6 * u && (!b || Math.abs(z.x - o.x) < Math.abs(b.x - o.x))) b = z; if (b) { o.t = b.t; last = b.t; } }
    if (cols[0].t == null) { if (Math.min(...at0.map((z) => z.x)) > cols[0].x - 2 * u) cols[0].t = 0; else return null; }
    for (let i = 1; i < cols.length; i++) if (cols[i].t == null) { const p = cols[i - 1]; cols[i].t = p.t + Math.min(...p.l.map((e) => e.d)); const nx = cols.slice(i + 1).find((o) => o.t != null); if (cols[i].t > (nx ? nx.t : len) - EPS) return null; }
    const ev = [], rests = [];
    cols.forEach((o, i) => o.l.forEach((e) => {
      const next = cols.slice(i + 1).find((z) => z.l.some((f) => f.pos === e.pos)), room = (next ? next.t : len) - o.t;
      const d = room <= EPS ? e.d : e.d > room + EPS || room <= e.d * 2 + EPS ? room : e.d;
      (e.rest ? rests : ev).push({ ...e, t: o.t, d });
    }));
    return { ...c, ev, rests, len, fixed: true };
  }

  return { clean, findStaves, at, med, canvas, links, barInk, assemble, toSong, readStaff, CW, CH };
})();
if (typeof module !== 'undefined') module.exports = { Omr };
