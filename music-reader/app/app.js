/* Music Reader: reads printed music from a PDF or photos and saves it as song files.
   Copyright (C) 2026 Emmanuel Akyirem.
   This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General
   Public License, version 3, as published by the Free Software Foundation. There is NO WARRANTY. See licences.txt. */
'use strict';
const VERSION = '1.3.0', $ = (q) => document.querySelector(q), phone = window.Android || null;

const App = {
  stop: null, urls: [],
  show(id) { for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id; scrollTo(0, 0); },
  toast(t, ms = 4500) { const e = $('#toast'); e.textContent = t; if (e.showPopover) { if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); } e.classList.add('on'); clearTimeout(this._t); this._t = setTimeout(() => e.classList.remove('on'), ms); },

  choose() { if (phone) phone.pickFor('song'); $('#file').value = ''; $('#file').click(); },
  // the bar moves by itself until there is something to count
  busy(text) { $('#say').textContent = text; $('#fill').style.width = ''; $('#fill').className = 'wait'; $('#left').textContent = 'The first time can take a little longer. Keep the app open.'; this.show('busy'); },
  // Android has a file for the app and is still copying it: shown at once, because a file from Drive can take a while
  fileComing() { if (this.stop || this._pending) { this.toast('This file is read next.', 6000); return; } this._coming = true; this._drop = false; this.busy('Opening the file…'); },
  // Android keeps the chosen files until they are dealt with, because a phone short of memory may close the app meanwhile
  async openPending() {
    if (!phone || this.stop || this._pending) return; const s = phone.pending(); if (!s) return;
    const p = JSON.parse(s); if (this._drop) { this._drop = false; phone.pendingDone(p.id); return; }
    this._pending = true; this._coming = false; this.busy('Opening the file…'); const names = p.files.map((f) => f.name).join(', ');
    try {
      if (p.error) { this.fault(new Error(`The phone did not hand over ${names || 'the file'} (${p.error}). If it is in Drive or WhatsApp, save it on the phone first, then choose it again.`)); return; }
      if (p.tries > 1) { this.fault(Object.assign(new Error('The phone closed the app twice while reading this music, mostly because it needed the memory. Close your other apps or restart the phone, then choose the file again.'), { detail: 'closed twice' })); return; }
      phone.pendingTry(p.id); const EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };
      const files = await Promise.all(p.files.map(async (f, i) => { const r = await fetch(`/pending/${p.id}-${i}`); if (!r.ok) throw new Error('The file could not be opened. Please choose it again.'); return new File([await r.blob()], /\.\w{2,8}$/.test(f.name) ? f.name : f.name + (EXT[f.type] || ''), { type: f.type }); }));
      await this.read(files, p.tries > 0);
    } catch (e) { this.fault(e); } finally { phone.pendingDone(p.id); this._pending = false; }
    this.openPending();
  },

  async read(files, light) {
    if (!files.length || this.stop) return;
    const pics = files.filter((f) => /^image\//.test(f.type) || (OmrRun.SCAN.test(f.name) && !/\.pdf$/i.test(f.name))).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const what = pics.length > 1 ? pics : files[0], stop = this.stop = { on: false, close: null };
    this.busy('Opening the music reader…');
    const tell = (text, share, t0, lines) => {
      $('#say').textContent = text; $('#fill').className = share ? '' : 'wait'; $('#fill').style.width = share ? Math.round(share * 100) + '%' : ''; if (share) $('#left').textContent = 'Keep the app open.';
      if (lines > 1 && share > 0.02) { const s = (Date.now() - t0) / share * (1 - share) / 1000; $('#left').textContent = (s > 90 ? `About ${Math.round(s / 60)} minutes left.` : s > 8 ? `About ${Math.ceil(s / 10) * 10} seconds left.` : 'Nearly done.') + ' Keep the app open.'; }
    };
    const ask = (n) => new Promise((ok) => {
      $('#askTitle').textContent = `This PDF has ${n} pages`; this.show('ask'); $('#pages').focus();
      const end = (v) => { this.show('busy'); ok(v); };
      $('#askNo').onclick = () => end(null);
      $('#askOk').onclick = () => { const l = OmrRun.pagesFrom($('#pages').value, n); if (l.length) end(l); else this.toast(`Type page numbers from 1 to ${n}.`); };
      $('#pages').onkeydown = (e) => { if (e.key === 'Enter') $('#askOk').click(); };
    });
    try {
      const list = await OmrRun.read(what, tell, stop, ask, light); if (!list.length) throw new Error('No notes were found on these pages.');
      this.done(list);
    } catch (e) { if (stop.on) { this.show('start'); this.toast('Stopped. Nothing was saved.'); } else this.fault(e); } finally { this.stop = null; }
  },
  halt() { const s = this.stop; if (s) { s.on = true; if (s.close) s.close(); } else if (this._coming) { this._coming = false; this._drop = true; this.show('start'); } },

  done(list) {
    for (const u of this.urls) URL.revokeObjectURL(u); this.urls = [];
    $('#doneTitle').textContent = list.length > 1 ? `${list.length} songs found` : 'The song is ready';
    $('#doneSay').textContent = 'Look at the score, the sol-fa and the words, give the song a name, then send it to the hymn app. The pages, the notes and the words all go along. The reader can miss a note or a letter, so compare the song with the page.';
    $('#songs').replaceChildren(...list.map((song, i) => {
      const box = document.createElement('div'); box.className = 'song';
      const pic = document.createElement('img'), g = song.pages.find((x) => x.blob); pic.alt = 'The first page'; if (g) { const u = URL.createObjectURL(g.blob); this.urls.push(u); pic.src = u; }
      const side = document.createElement('div'), label = document.createElement('label'), name = document.createElement('input'), info = document.createElement('p'), row = document.createElement('div');
      label.textContent = 'Name of the song'; label.htmlFor = name.id = 'name' + i; name.value = song.title || 'My song'; name.maxLength = 120;
      const doubt = song.check.length; song.info = () => { info.textContent = `${song.music.measures.length} bars. ${song.pages.length} page${song.pages.length > 1 ? 's' : ''} included. ` + (song.music.parts.D ? `The ${song.music.top.toLowerCase()} has its own line above the choir. ` : '') + (doubt ? `${doubt} ${doubt > 1 ? 'bars look' : 'bar looks'} doubtful. ` : 'No bar looks doubtful. ') + Look.wordsSay(song); }; song.info();
      side.append(label, name, info); row.className = 'row';
      const add = (text, main, fn) => { const b = document.createElement('button'); b.textContent = text; if (main) b.className = 'main'; b.onclick = async () => { b.disabled = true; try { song.title = name.value.trim() || 'My song'; await fn(await SongFile.make(song), SongFile.name(song.title)); } catch (e) { this.toast('The song could not be saved: ' + (e.message || e)); } b.disabled = false; }; row.append(b); };
      if (phone) { add('Send to the hymn app', true, (f, n) => this.hand(f, n, 'hymnal')); add('Save on this phone', false, (f, n) => this.hand(f, n, 'save')); add('Share', false, (f, n) => this.hand(f, n, 'share')); } else add('Save the song file', true, (f, n) => this.download(f, n));
      const see = document.createElement('div'); see.className = 'row see'; const lead = document.createElement('span'); lead.textContent = 'See the music'; see.append(lead);
      for (const [v, t] of [['pages', 'Pages'], ['score', 'Score'], ['solfa', 'Sol-fa'], ['words', 'Words']]) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { song.title = name.value.trim() || 'My song'; Look.open(song, v); }; see.append(b); }
      box.append(pic, side, see, row); return box;
    }));
    this.show('done');
  },

  download(file, name) { const a = document.createElement('a'), u = URL.createObjectURL(file); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); },
  // to the phone in pieces, then saved, shared or opened there
  async hand(file, name, how) {
    const id = phone.fileStart(name), SIZE = 393216; if (!id) throw new Error('there is no free space');
    for (let at = 0; at < file.size; at += SIZE) {
      const b = new Uint8Array(await file.slice(at, at + SIZE).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
      if (!phone.filePart(id, btoa(s))) throw new Error('there is no free space');
    }
    const r = phone.fileEnd(id, how); if (r) this.toast(r, 7000);
  },

  fault(e) {
    $('#why').textContent = e.message || String(e); $('#report').hidden = !(phone && phone.deviceReport); this.show('fault');
    $('#report').onclick = () => phone.shareText('Music Reader report', [`Music Reader ${VERSION}`, 'What happened: ' + (e.detail || e.message || e), 'Step: ' + (OmrRun.step || 'start'), phone.deviceReport()].join('\n'));
  },

  async about() {
    const d = $('#aboutBox'); d.innerHTML = `<h2>Music Reader ${VERSION}</h2><p>Copyright © 2026 Emmanuel Akyirem. This is free software under the GNU Affero General Public License, version 3. You may copy, change and share it under that licence. It comes with no warranty.</p>
      <p>The notes are read by homr (AGPL 3) with ONNX Runtime (MIT). PDF pages are opened by pdf.js (Apache 2.0). The words of a scan are read by Tesseract (Apache 2.0). The score is drawn by Verovio (LGPL 3).</p><p>The complete source code is inside this app. <button id="source">Save the source code</button></p><pre></pre><button class="main">Close</button>`;
    d.querySelector('button.main').onclick = () => d.close(); d.showModal();
    $('#source').onclick = async () => { try { const f = await (await fetch('source.zip')).blob(), n = `Music-Reader-${VERSION}-source.zip`; if (phone) await this.hand(f, n, 'save'); else this.download(f, n); d.close(); } catch (e) { this.toast('The source code could not be saved: ' + (e.message || e)); } };
    try { d.querySelector('pre').textContent = await (await fetch('licences.txt')).text(); } catch (e) { /* the file is in the app's folder */ }
  },
};

$('#choose').onclick = $('#again').onclick = $('#more').onclick = () => App.choose();
$('#stop').onclick = () => App.halt();
$('#about').onclick = () => App.about();
$('#file').onchange = (e) => App.read([...e.target.files]);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); App.read([...e.dataTransfer.files]); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) App.openPending(); });
window.App = App;                       // Android calls it by this name (MainActivity.java); a const alone is not found there
if (phone && phone.coming && phone.coming()) App.fileComing();
App.openPending();
