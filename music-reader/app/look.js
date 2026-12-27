/* Music Reader. Copyright (C) 2026 Emmanuel Akyirem. GNU AGPL version 3, see licences.txt.
   Shows a song that was read: its pages, the score, or the tonic sol-fa, one at a time, and saves the score or the sol-fa as a PDF.
   The words can be checked and corrected beside the page. */
'use strict';
const KEYS_MAJ = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const KEY_PC = { C: 0, 'C♯': 1, 'D♭': 1, D: 2, 'E♭': 3, E: 4, F: 5, 'F♯': 6, 'G♭': 6, G: 7, 'A♭': 8, A: 9, 'B♭': 10, B: 11, 'C♭': 11 };
const keyName = (fifths, semis) => KEYS_MAJ[(((fifths * 7 + semis) % 12) + 12) % 12];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const Look = {
  song: null, view: 'pages', urls: [], _tk: null,

  engraver() {
    return this._tk = this._tk || new Promise((ok, no) => {
      const s = document.createElement('script'), fail = () => { this._tk = null; s.remove(); no(new Error('The score could not be drawn. Close the app, open it again and try once more.')); }; s.src = 'verovio-toolkit-wasm.js'; s.onerror = fail;
      s.onload = () => { const done = () => { try { ok(new verovio.toolkit()); } catch (e) { fail(); } }; if (verovio.module.calledRun) done(); else verovio.module.onRuntimeInitialized = done; }; document.head.append(s);
    });
  },
  // what the reader found of the words, in a sentence
  wordsSay(song) {
    const l = song.lyrics, n = l ? l.verses.filter(Boolean).length : 0, v = l && l.voices ? Object.keys(l.voices) : [], d = (song.doubts || []).length; if (!l) return 'No words were found under the notes. You can type them under Words.';
    const parts = [n ? `the words of ${n > 1 ? n + ' stanzas' : 'one stanza'}` : '', ...v.map((p) => `words for the ${this.PART[p].toLowerCase()}`)].filter(Boolean); return `It has ${parts.join(', and ')}.${d ? ` ${d} ${d > 1 ? 'syllables are' : 'syllable is'} doubtful, so look at the words.` : ''}`;
  },
  PART: { S: 'Stanzas', D: 'Descant', A: 'Alto', B: 'Bass' },
  /* the words as text, one box for the stanzas and one for each voice with words of its own */
  words(box, song) {
    const m = song.music, wrap = document.createElement('div'), pics = document.createElement('div'), side = document.createElement('div'), how = document.createElement('p'); wrap.className = 'words'; pics.className = 'wpages'; side.className = 'wside'; pics.tabIndex = 0; pics.setAttribute('role', 'region'); pics.setAttribute('aria-label', 'The printed pages');
    for (const g of song.pages) if (g.blob) { const e = document.createElement('img'), u = URL.createObjectURL(g.blob); this.urls.push(u); e.src = u; e.alt = 'Printed page'; pics.append(e); }
    how.innerHTML = 'Each syllable stands under one note. Put a hyphen between syllables: <b>Ye-su</b>. Add <b>_</b> for each extra note a syllable is held: <b>ho_</b>, or <b>_12</b> to pass over twelve notes. Join two words sung on one note with <b>~</b>. Leave an empty line between stanzas.'; how.className = 'how'; side.append(how);
    if ((song.doubts || []).length) { const p = document.createElement('p'); p.className = 'how'; p.append('Compare these with the page: '); const b = document.createElement('b'); b.textContent = song.doubts.slice(0, 24).join(', ') + (song.doubts.length > 24 ? '…' : ''); p.append(b); side.append(p); }
    const T = {}, say = document.createElement('p'); say.className = 'wsay'; say.setAttribute('role', 'status');
    for (const p of ['S', 'D', 'A', 'B']) {
      if (p !== 'S' && !(p === 'D' && m.parts.D) && !(song.lyrics && song.lyrics.voices && song.lyrics.voices[p])) continue; if (!(m.parts[p] || []).length) continue;
      const l = document.createElement('label'), t = document.createElement('textarea'); l.textContent = p === 'S' ? 'Words of the song' : 'Words of the ' + (p === 'D' && m.top ? m.top : this.PART[p]).toLowerCase(); l.htmlFor = t.id = 'words' + p; t.value = Solfa.wordsText(song.lyrics, m, p); t.spellcheck = false; t.setAttribute('autocapitalize', 'off'); t.rows = p === 'S' ? 12 : 4; T[p] = t; side.append(l, t);
      t.oninput = () => { clearTimeout(this._wt); keep(); this._wt = setTimeout(tell, 300); };
    }
    const tell = () => { const L = []; for (const p of Object.keys(T)) Solfa.placeWords(T[p].value, m, p).counts.forEach((c, i) => { if (c.used > c.notes) L.push(`${p === 'S' ? 'Stanza ' + (i + 1) : this.PART[p]}: ${c.used} syllables for ${c.notes} notes, so the last ones have no note.`); }); say.textContent = L.join(' ') || (Object.values(T).some((t) => t.value.trim()) ? 'Open Score or Sol-fa to see the words under the notes.' : ''); };
    const keep = () => {
      const V = {}; let main = []; for (const p of Object.keys(T)) { const r = Solfa.placeWords(T[p].value, m, p).lyrics; if (!r) continue; if (p === 'S') main = r.verses; else V[p] = r.verses; }
      song.lyrics = main.length || Object.keys(V).length ? { verses: main, refrainFrom: null, ...(Object.keys(V).length ? { voices: V } : {}) } : null; song.doubts = []; if (song.info) song.info();
    };
    side.append(say); wrap.append(pics, side); box.replaceChildren(wrap); tell();
  },
  open(song, view) { this.song = song; $('#look').showModal(); this.show(view); },
  shut() { for (const u of this.urls) URL.revokeObjectURL(u); this.urls = []; this.song = null; $('#paper').replaceChildren(); },

  async show(view) {
    const song = this.song, m = song.music, box = $('#paper'), me = this.turn = {}, now = () => this.turn === me && this.song === song; this.view = view;
    for (const b of document.querySelectorAll('#views button')) b.setAttribute('aria-pressed', b.dataset.v === view);
    $('#lookPdf').hidden = view === 'pages' || view === 'words'; box.classList.toggle('edit', view === 'words'); for (const u of this.urls) URL.revokeObjectURL(u); this.urls = []; box.scrollTop = 0;
    $('#lookTitle').textContent = song.title || 'My song'; const w = Math.max(280, Math.min(box.clientWidth - 24, 1200));
    try {
      if (view === 'pages') {
        box.replaceChildren(...song.pages.filter((g) => g.blob).map((g, i) => { const e = document.createElement('img'), u = URL.createObjectURL(g.blob); this.urls.push(u); e.src = u; e.alt = `Page ${i + 1}`; return e; }));
      } else if (view === 'words') { this.words(box, song);
      } else if (view === 'solfa') {
        await SolfaSheet.fonts(); if (!now()) return; const o = { width: w, size: w < 700 ? 17 : 21, lyrics: song.lyrics }, sh = SolfaSheet.make(m, o);
        box.innerHTML = `<div class="sfhead" style="width:${w}px"><b>${esc(SolfaSheet.head(sh.ch, o))}</b><span>${m.noTime ? '' : `${m.beats}/${m.beatType}`}</span></div>${SolfaSheet.svg(sh)}`;
      } else {
        box.innerHTML = '<p class="wait">Drawing the score…</p>'; const tk = await this.engraver(); if (!now()) return; const scale = w < 700 ? 36 : 40;
        tk.setOptions({ transpose: '', scale, pageWidth: Math.round(w * 100 / scale), pageHeight: 60000, adjustPageHeight: true, adjustPageWidth: false, breaks: 'auto', header: 'none', footer: 'none', pageMarginLeft: 20, pageMarginRight: 20, pageMarginTop: 30, pageMarginBottom: 60, spacingSystem: 10, svgViewBox: false, mnumInterval: 0, lyricSize: 4.2, lyricWordSpace: 1.9, justifyVertically: false });
        if (!tk.loadData(ScoreXML.build(m, { lyrics: song.lyrics }))) throw new Error('The score could not be drawn.');
        let out = ''; for (let i = 1; i <= tk.getPageCount(); i++) out += tk.renderToSVG(i); box.innerHTML = out;
      }
    } catch (e) { if (now()) { const p = document.createElement('p'); p.className = 'wait'; p.textContent = e.message || String(e); box.replaceChildren(p); } }
  },

  async pdf() {
    const song = this.song, kind = this.view, b = $('#lookPdf'), title = song.title || 'My song', key = Solfa.keyName(song.music.key || 0); b.disabled = true; b.textContent = 'Making…';
    try {
      const f = await PdfFile.sheet(kind, song.music, { title, key, lyrics: song.lyrics, tk: kind === 'score' ? await this.engraver() : null }), n = SongFile.name(PdfFile.sheetName(kind, title, key).slice(0, -4)).replace(/\.mxl$/, '.pdf');
      if (phone) await App.hand(f, n, 'save'); else App.download(f, n);
    } catch (e) { App.toast('The PDF could not be saved: ' + (e.message || e)); }
    b.disabled = false; b.textContent = 'Save PDF';
  },
};
for (const b of document.querySelectorAll('#views button')) b.onclick = () => Look.show(b.dataset.v);
$('#lookPdf').onclick = () => Look.pdf(); $('#lookShut').onclick = () => $('#look').close(); $('#look').addEventListener('close', () => Look.shut());
addEventListener('resize', () => { clearTimeout(Look._rz); Look._rz = setTimeout(() => { if (Look.song && !/pages|words/.test(Look.view) && innerWidth !== Look._w) { Look._w = innerWidth; Look.show(Look.view); } }, 250); });
