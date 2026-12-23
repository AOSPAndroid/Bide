// End-to-end: the browser's own copy of the work. The PDFs are stored beside
// the project, one entry each and only those the pages use, and come back on
// the next visit; work saved by an older version, PDFs inside, still opens.
import {test,before,after} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';
import {PDFDocument,StandardFonts} from 'pdf-lib';

let server,browser;
before(async()=>{server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});});
after(async()=>{await browser?.close();await server?.close();});

async function letter(){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
 for(const n of [1,2]){const p=pdf.addPage([420,300]);p.drawText(`Studio Lumen page ${n}`,{x:40,y:240,size:18,font});p.drawText('Total due 285 euros',{x:40,y:200,size:14,font});}
 return Buffer.from(await pdf.save());
}
const stored=page=>page.evaluate(()=>new Promise((resolve,reject)=>{const open=indexedDB.open('folio-studio',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,store=db.transaction('projects').objectStore('projects'),keys=store.getAllKeys(),current=store.get('current');store.transaction.oncomplete=()=>{db.close();resolve({keys:keys.result,inside:Object.keys(current.result?.sources??{}).length,used:[...new Set((current.result?.pages??[]).map(p=>p.source))]});};};}));
const field=(page,text)=>page.locator(`button[aria-label^="Edit detected text: ${text}"]`).first();

test('PDFs are stored once each, only those in use, and restored',{timeout:180000},async()=>{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.resolvedUrls.local[0]+'app/');
 await page.locator('input[type=file][accept*=".psd"]').setInputFiles({name:'letter.pdf',mimeType:'application/pdf',buffer:await letter()});
 await field(page,'Studio Lumen page 1').waitFor({timeout:60000});
 for(const value of ['Total due 582 euros','Total due 825 euros']){
  await field(page,'Total due').press('Enter');await page.getByLabel('New text').fill(value);await page.getByRole('button',{name:'Apply',exact:true}).click();await field(page,value).waitFor({timeout:60000});
 }
 // Page 1 shows the last edit's PDF, page 2 the opened one; the first edit's is only there for Undo.
 await assert.doesNotReject(async()=>{for(let i=0;;i++){const s=await stored(page);if(s.keys.filter(k=>k.startsWith('source:')).length===2&&s.used.length===2){assert.equal(s.inside,0);assert.deepEqual(s.keys.filter(k=>k.startsWith('source:')).sort(),s.used.map(id=>'source:'+id).sort());return;}if(i>40)throw new Error(JSON.stringify(s));await page.waitForTimeout(250);}});
 await page.reload();await field(page,'Total due 825 euros').waitFor({timeout:60000});assert.deepEqual(errors,[]);

 // The form older versions wrote: the PDFs inside the project.
 await page.evaluate(()=>new Promise((resolve,reject)=>{const open=indexedDB.open('folio-studio',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects'),get=store.get('current');get.onsuccess=()=>{const {storedSources,...project}=get.result,sources={};let left=storedSources.length;for(const id of storedSources){const s=store.get('source:'+id);s.onsuccess=()=>{sources[id]=s.result;store.delete('source:'+id);if(!--left)store.put({...project,sources},'current');};}};tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};}));
 await page.reload();await field(page,'Total due 825 euros').waitFor({timeout:60000});assert.deepEqual(errors,[]);await page.close();
});
