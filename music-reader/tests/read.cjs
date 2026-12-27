// node read.cjs FILE OUTFOLDER : reads FILE in a browser at URL and saves the song files. Needs Playwright.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'), URL = process.env.URL || 'http://127.0.0.1:47299/';
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: +process.env.W || 860, height: +process.env.H || 800 }, acceptDownloads: true }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(URL); const shot = (n) => p.screenshot({ path: process.argv[3] + '/' + n + '.png' }); await shot('1-start');
  await p.click('#about'); await shot('5-about'); await p.click('#aboutBox button.main');
  const t = Date.now(); await p.setInputFiles('#file', process.argv[2].split(',')); await p.waitForTimeout(6000); await shot('2-busy');
  await p.waitForSelector('#done:not([hidden]), #fault:not([hidden]), #ask:not([hidden])', { timeout: 900000 });
  if (await p.isVisible('#ask')) { await shot('3-ask'); await p.fill('#pages', process.env.PAGES || '1'); await p.click('#askOk'); await p.waitForSelector('#done:not([hidden]), #fault:not([hidden])', { timeout: 900000 }); }
  console.log((Date.now() - t) / 1000, 's', await p.textContent('main > section:not([hidden])')); await p.waitForTimeout(400); await shot('4-done');
  for (const x of await p.$$('.song .main')) { const [d] = await Promise.all([p.waitForEvent('download'), x.click()]); await d.saveAs(process.argv[3] + '/' + d.suggestedFilename()); console.log('saved', d.suggestedFilename()); }
  console.log('errors', errs); await b.close();
})();
