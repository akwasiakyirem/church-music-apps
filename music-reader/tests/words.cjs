// node words.cjs FILE.pdf PREFIX [width height]: reads FILE, opens every view, checks that the Words box gives the same words back, saves the song
const {chromium}=require(process.env.PLAYWRIGHT || 'playwright'),fs=require('fs');(async()=>{const [,,F,P,W=1280,H=800]=process.argv;const b=await chromium.launch(),p=await b.newPage({viewport:{width:+W,height:+H},acceptDownloads:true});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>m.type()=='error'&&console.log('>',m.text()));await p.goto('http://127.0.0.1:47299/');
await p.evaluate(()=>{const o=App.done;App.done=function(l){window.__l=l;return o.call(this,l)}});
await p.setInputFiles('#file',F);await p.waitForSelector('#done:not([hidden])',{timeout:200000});await p.waitForTimeout(300);await p.screenshot({path:P+'-done.png'});
for(const v of ['Score','Sol-fa','Words']){await p.click(`#songs .see button:text-is("${v}")`);await p.waitForTimeout(v=='Score'?5000:1500);await p.screenshot({path:`${P}-${v}.png`});
 if(v=='Words'){console.log(await p.$$eval('.wside label,.wside textarea',L=>L.map(e=>e.value??e.textContent).join('\n')));console.log(await p.textContent('.wsay'))
 const before=await p.evaluate(()=>JSON.stringify(__l[0].lyrics));const t=await p.inputValue('#wordsS');await p.fill('#wordsS',t+' ');await p.waitForTimeout(400);const after=await p.evaluate(()=>JSON.stringify(__l[0].lyrics));const strip=s=>s&&s.replace(/,"(nl|low|refrainFrom)":[^,}]+/g,'');console.log('round trip same',strip(before)==strip(after));if(process.env.DBG)console.log(before,'\n',after);
 if(!t){await p.fill('#wordsS','Me-yi wo ay-e A-wu-ra-de\nYe-su');await p.waitForTimeout(500);await p.screenshot({path:P+'-typed.png'})}
 }
 await p.keyboard.press('Escape');await p.waitForTimeout(300)}
console.log(await p.textContent('#songs p'));
const [d]=await Promise.all([p.waitForEvent('download'),p.click('#songs button.main')]);await d.saveAs(P+'.mxl');console.log(fs.statSync(P+'.mxl').size);await b.close()})();
