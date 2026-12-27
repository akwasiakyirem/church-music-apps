// node look.cjs FILE.pdf OUTFOLDER : reads FILE, then looks at the pages, the score and the sol-fa, and saves both PDFs and the song. Needs Playwright.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'), URL = process.env.URL || 'http://127.0.0.1:47299/', OUT = process.argv[3];
let bad = 0; const ok = (c, t) => { console.log(c ? 'ok  ' : 'BAD ', t); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: +process.env.W || 390, height: +process.env.H || 844 }, acceptDownloads: true }), errs = []; p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(URL); const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` }); await shot('l0'); await p.setInputFiles('#file', process.argv[2]);
  await p.waitForSelector('#done:not([hidden]), #fault:not([hidden]), #ask:not([hidden])', { timeout: 500000 });
  if (await p.isVisible('#ask')) { await p.fill('#pages', process.env.PAGES || '1-2'); await p.click('#askOk'); await p.waitForSelector('#done:not([hidden]), #fault:not([hidden])', { timeout: 500000 }); }
  await shot('l1'); const seen = () => p.evaluate(() => [document.querySelectorAll('#paper img').length, document.querySelectorAll('#paper g.note').length, document.querySelectorAll('#paper .sn[font-weight]').length]);
  await p.evaluate(() => { const o = Look.open; Look.open = function (s, v) { window.__song = s; return o.call(this, s, v); }; });
  await p.click('.see button:nth-of-type(3)'); await p.waitForSelector('#paper .system'); await shot('l2'); const n = await p.evaluate(() => Object.values(__song.music.parts).flat().length); let s = await seen(); ok(!s[0] && !s[1] && s[2] === n, `only the sol-fa, with all ${n} notes: ${s}`);
  const save = async (q) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click(q)]); await d.saveAs(`${OUT}/${d.suggestedFilename()}`); console.log('saved', d.suggestedFilename()); };
  await save('#lookPdf');
  await p.click('#views [data-v=score]'); await p.waitForSelector('#paper g.note'); await shot('l3'); s = await seen(); ok(!s[0] && s[1] > 0 && !s[2], `only the score: ${s}`); await p.waitForSelector('#lookPdf:enabled'); await save('#lookPdf');
  await p.waitForSelector('#lookPdf:enabled'); await p.click('#views [data-v=score]'); await p.click('#views [data-v=pages]'); await p.waitForTimeout(500); await shot('l4'); s = await seen(); ok(s[0] > 0 && !s[1] && !s[2] && !(await p.isVisible('#lookPdf')), `only the pages: ${s}`);
  await p.click('#lookShut'); ok(await p.isVisible('#done') && !(await p.isVisible('#look')), 'closes'); await save('.song .row:not(.see) .main');
  ok(!errs.length, 'no errors ' + errs); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('BAD ', e.message); process.exit(1); });
