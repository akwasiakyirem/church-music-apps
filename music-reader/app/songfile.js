/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   Writes a song as a compressed MusicXML file (.mxl). Inside are ordinary MusicXML, and for programs that know it
   extra/song.json: { format: 1, title, music, check, lyrics?, words?, pages: [{ w, h, y0, y1, file }] } with the pictures of the pages. */
'use strict';
const SongFile = (() => {
  const DIV = 48, esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // length -> [name, dots, triplet]
  const VALUES = [['whole', 192], ['half', 96], ['quarter', 48], ['eighth', 24], ['16th', 12], ['32nd', 6]]
    .flatMap(([n, d]) => [[d * 1.5, n, 1, 0], [d, n, 0, 0], [d * 2 / 3, n, 0, 1]]).filter((v) => v[0] % 1 === 0).sort((a, b) => b[0] - a[0]);

  function cut(len) { const out = []; while (len > 0) { const v = VALUES.find((x) => x[0] === len) || VALUES.find((x) => x[0] < len && !x[3]); if (!v) { out.push([len]); break; } out.push(v); len -= v[0]; } return out; }

  // the name of a note in this key: the nearest one on the line of fifths
  function pitch(m, key) {
    let k = key - 4; while ((((k * 7) % 12) + 12) % 12 !== m % 12) k++;
    const alter = Math.floor((k + 1) / 7), step = 'FCGDAEB'[(((k + 1) % 7) + 7) % 7];
    return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${Math.floor((m - alter) / 12) - 1}</octave></pitch>`;
  }

  function xml(title, music, lyrics) {
    const key = music.key || 0, D = (q) => Math.round(q * DIV), all = ['D', 'S', 'A', 'T', 'B'].map((v) => {
      const at = new Map(); for (const n of music.parts[v] || []) { const t = D(n[0]); if (!at.has(t)) at.set(t, []); at.get(t).push({ m: n[2], e: D(n[0] + n[1]) }); }
      const L = [...at].sort((a, b) => a[0] - b[0]); return L.map(([s, notes], i) => ({ s, v, e: Math.min(Math.max(...notes.map((n) => n.e)), i + 1 < L.length ? L[i + 1][0] : Infinity), m: notes.map((n) => n.m).sort((a, b) => a - b) }));
    });
    let x = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="3.1"><work><work-title>${esc(title)}</work-title></work><identification><encoding><software>Music Reader</software></encoding></identification><part-list>${music.parts.D ? `<score-part id="P1"><part-name>${esc(music.top || 'Descant')}</part-name></score-part>` : ''}<score-part id="P2"><part-name>Voices</part-name></score-part></part-list>`;
    // the words, by voice and moment
    const said = {}, say = (v, V) => (V || []).forEach((L, k) => (L || []).forEach((q) => { const n = (music.parts[v] || [])[q.i]; if (!n) return; const at = v + D(n[0]); (said[at] = said[at] || []).push(`<lyric number="${k + 1}"><syllabic>${q.kind}</syllabic><text>${esc(q.syl)}</text></lyric>`); }));
    if (lyrics) { say('S', lyrics.verses); for (const v of Object.keys(lyrics.voices || {})) say(v, lyrics.voices[v]); }
    // a descant or solo is a part of its own, on one staff, above the four voices
    if (music.parts.D) part('P1', all.slice(0, 1), 1); part('P2', all.slice(1), 2);
    return x + '</score-partwise>';

    function part(id, voices, staves) {
    x += `<part id="${id}">`;
    music.measures.forEach((b, i) => {
      const from = D(b[0]), to = D(b[0] + b[1]);
      x += `<measure number="${i + 1}">`;
      if (!i) x += `<attributes><divisions>${DIV}</divisions><key><fifths>${key}</fifths></key><time><beats>${music.beats || 4}</beats><beat-type>${music.beatType || 4}</beat-type></time><staves>${staves}</staves><clef number="1"><sign>G</sign><line>2</line></clef>${staves > 1 ? '<clef number="2"><sign>F</sign><line>4</line></clef>' : ''}</attributes>`;
      voices.forEach((L, v) => {
        if (v) x += `<backup><duration>${to - from}</duration></backup>`;
        const tail = (q) => `<voice>${v + 1}</voice>${q[1] ? `<type>${q[1]}</type>${q[2] ? '<dot/>' : ''}` : ''}${q[3] ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : ''}${q.stem || ''}<staff>${v < 2 ? 1 : 2}</staff>`;
        const rest = (len) => { for (const q of cut(len)) x += `<note><rest/><duration>${q[0]}</duration>${tail(q)}</note>`; };
        let t = from;
        for (const n of L) {
          const s = Math.max(n.s, from), e = Math.min(n.e, to); if (e <= s) continue; if (s > t) rest(s - t);
          let a = s; for (const q of cut(e - s)) {
            const stop = a > n.s, start = a + q[0] < n.e; q.stem = `<stem>${v % 2 ? 'down' : 'up'}</stem>`;
            n.m.forEach((m, c) => { x += `<note>${c ? '<chord/>' : ''}${pitch(m, key)}<duration>${q[0]}</duration>${stop ? '<tie type="stop"/>' : ''}${start ? '<tie type="start"/>' : ''}${tail(q)}${stop || start ? `<notations>${stop ? '<tied type="stop"/>' : ''}${start ? '<tied type="start"/>' : ''}</notations>` : ''}${!c && !stop && said[n.v + n.s] ? said[n.v + n.s].join('') : ''}</note>`; });
            a += q[0];
          }
          t = e;
        }
        if (t < to) rest(to - t);
      });
      x += '</measure>';
    });
    x += '</part>';
    }
  }

  /* ---------- a zip whose files are stored as they are ---------- */
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const parts = [], list = []; let at = 0;
    const head = (sig, more) => { const v = new DataView(new ArrayBuffer(more)); v.setUint32(0, sig, true); return v; };
    for (const [name, data] of files) {
      const n = new TextEncoder().encode(name), c = crc(data), h = head(0x04034b50, 30);
      h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x5c21, true); h.setUint32(14, c, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true);
      const d = head(0x02014b50, 46); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 0x5c21, true); d.setUint32(16, c, true); d.setUint32(20, data.length, true); d.setUint32(24, data.length, true); d.setUint16(28, n.length, true); d.setUint32(42, at, true);
      parts.push(h, n, data); list.push(d, n); at += 30 + n.length + data.length;
    }
    const size = list.reduce((s, x) => s + x.byteLength, 0), e = head(0x06054b50, 22);
    e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
    return new Blob([...parts, ...list, e], { type: 'application/vnd.recordare.musicxml' });
  }

  async function make(song) {
    const T = (s) => new TextEncoder().encode(s), pics = [], pages = [];
    for (const [i, g] of song.pages.entries()) {
      const p = { w: g.w, h: g.h, y0: g.y0, y1: g.y1 };
      if (g.blob) { p.file = `extra/page${i + 1}.${g.blob.type === 'image/png' ? 'png' : 'webp'}`; pics.push([p.file, new Uint8Array(await g.blob.arrayBuffer())]); }
      pages.push(p);
    }
    return zip([
      ['META-INF/container.xml', T('<?xml version="1.0" encoding="UTF-8"?>\n<container><rootfiles><rootfile full-path="song.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>')],
      ['song.musicxml', T(xml(song.title, song.music, song.lyrics))],
      ['extra/song.json', T(JSON.stringify({ format: 1, title: song.title, music: song.music, check: song.check, ...(song.lyrics ? { lyrics: song.lyrics, words: Solfa.songWords(song.lyrics) } : {}), pages }))], ...pics]);
  }
  const name = (title) => (title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 80) || 'Song') + '.mxl';
  return { make, xml, name };
})();
