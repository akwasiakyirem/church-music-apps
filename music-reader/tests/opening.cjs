// node opening.cjs FILE.pdf : does the reading show at once after a file is chosen? Needs Playwright and the app served at URL.
// A stand-in phone runs the very lines of script that MainActivity.java sends to the page.
const fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'), URL = process.env.URL || 'http://127.0.0.1:47299/', PDF = process.argv[2];
const java = fs.readFileSync(path.join(__dirname, '../android/src/com/emmanuel/musicreader/MainActivity.java'), 'utf8'), LINES = [...java.matchAll(/tell\("(.+?)"\)/g)].map((m) => m[1]);
const line = (re) => `void (${LINES.find((l) => re.test(l))})`, COMING = line(/fileComing/), OPEN = line(/openPending/), ONLY = process.argv[3];
let bad = 0; const ok = (c, t) => { console.log(c ? 'ok  ' : 'BAD ', t); if (!c) bad++; };
const state = (p) => p.evaluate(() => ({ on: document.querySelector('main > section:not([hidden])').id, say: document.querySelector('#say').textContent, moves: getComputedStyle(document.querySelector('#fill')).animationName }));

async function android(b, name, { copyMs = 300, chooseAtLoad = false, twice = false, drop = false, noCall = false } = {}) {
  const c = await b.newContext({ viewport: { width: 400, height: 800 } }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const S = { pending: '', coming: chooseAtLoad, reads: 0, done: 0 };
  await p.exposeFunction('__reads', () => { S.reads++; });
  await p.route('**/pending/**', (r) => r.fulfill({ body: fs.readFileSync(PDF), contentType: 'application/octet-stream' }));
  await p.addInitScript((coming) => {
    window.__s = { pending: '', coming, done: 0 };
    window.Android = { pickFor() {}, pending: () => __s.pending, coming: () => __s.coming, pendingTry() {}, pendingDone(id) { if (__s.pending && JSON.parse(__s.pending).id === id) __s.pending = ''; __s.done++; }, omrClose() {}, deviceReport: () => '{}', omrRead() { __reads(); } };
  }, S.coming);
  const file = () => p.evaluate(() => { __s.coming = false; __s.pending = JSON.stringify({ id: 'a1', kind: 'song', tries: 0, files: [{ name: 'song.pdf', type: 'application/pdf' }] }); });
  await p.goto(URL);
  if (!chooseAtLoad) await p.evaluate(COMING);
  await p.waitForTimeout(50); let s = await state(p); ok(s.on === 'busy' && s.moves !== 'none', `${name}: shown at once (${s.on}, "${s.say}")`);
  if (drop) { await p.click('#stop'); ok((await state(p)).on === 'start', `${name}: Stop goes back`); }
  await p.waitForTimeout(copyMs); await file();
  if (noCall) await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); else await p.evaluate(OPEN); if (twice) await p.evaluate(OPEN);
  if (drop) { await p.waitForTimeout(500); ok((await state(p)).on === 'start' && await p.evaluate(() => !__s.pending), `${name}: the stopped file is put away`); await p.evaluate(COMING); await file(); await p.evaluate(OPEN); }
  for (let i = 0; i < 100 && !S.reads; i++) await p.waitForTimeout(100);
  s = await state(p); ok(S.reads === 1 && s.on === 'busy' && /line 1 of/.test(s.say), `${name}: the reading began by itself ("${s.say}")`);
  if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/${name.replace(/\W+/g, '-')}.png` });
  ok(!errs.length, `${name}: no errors ${errs}`); await c.close();
}

(async () => {
  const b = await chromium.launch(), run = (n, o) => (!ONLY || ONLY === n) && android(b, n, o);          // a third argument runs one case
  await run('phone');
  await run('phone, slow file', { copyMs: 4000 });
  await run('phone, app was closed while choosing', { chooseAtLoad: true, copyMs: 1500 });
  await run('phone, told twice', { twice: true });
  await run('phone, call lost', { noCall: true });
  await run('phone, stopped then again', { drop: true });
  // a PC whose disk gives the reader's big files slowly, as on the first start
  if (!ONLY || ONLY === 'PC') {
  const p = await b.newPage({ viewport: { width: 860, height: 800 } }); let held = 0;
  await p.route('**/omr/*.onnx', async (r) => { held++; await new Promise((f) => setTimeout(f, 6000)); await r.continue(); });
  await p.goto(URL); await p.setInputFiles('#file', PDF); await p.waitForTimeout(100); let s = await state(p); ok(s.on === 'busy' && s.moves === 'wait', `PC: shown at once ("${s.say}")`);
  await p.waitForTimeout(3500); s = await state(p); ok(held === 2 && s.on === 'busy' && s.moves === 'wait', 'PC: still moving while the reader opens'); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/pc.png' });
  await p.waitForFunction(() => /line 2 of/.test(document.querySelector('#say').textContent), null, { timeout: 90000 }); s = await state(p); ok(s.moves === 'none', `PC: the bar counts once lines are read ("${s.say}")`);
  }
  await b.close(); console.log(bad ? bad + ' BAD' : 'all ok'); process.exit(bad ? 1 : 0);
})();
