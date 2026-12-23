// End-to-end: an edit that needs a letter the line does not have. The line
// keeps its own letters; the missing one comes, in this order, from the same
// lettering elsewhere (another line, another page, an earlier document kept on
// this device), from pieces of the page's own letters, or from the closest
// font. In a digital PDF only that letter is added and the line stays text.
// Every document here is invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import * as mupdf from 'mupdf';import PDFKit from 'pdfkit';
import {mkdtemp,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';

const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1',hmr:false,watch:null}});await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
const font=(await readFile('src/browser/fonts/library/opensans-Regular.ttf')).toString('base64'),dir=await mkdtemp(join(tmpdir(),'bide-missing-'));
test.after(async()=>{await browser.close();await server.close();});
const scan=async(name,lines)=>{const p=await browser.newPage({viewport:{width:760,height:70+90*lines.length}});await p.setContent(`<style>@font-face{font-family:T;src:url(data:font/ttf;base64,${font})}</style><body style="margin:0;background:#fff;font:34px T;color:#1b1b1b;padding:30px 40px">${lines.map(l=>`<div style="height:90px">${l}</div>`).join('')}</body>`);await p.evaluate(()=>document.fonts.ready);const path=join(dir,name);await p.screenshot({path});await p.close();return path;};
const app=async context=>{const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.resolvedUrls.local[0]+'app/');return {page,errors};};
const open=(page,file)=>page.locator('input[type=file][accept*=".psd"]').setInputFiles(file);
const edit=async(page,from,to)=>{const f=page.locator(`button[aria-label^="Edit detected text: ${from}"]`).first();await f.waitFor({timeout:240000});await f.press('Enter');await page.getByLabel('New text').fill(to);await page.getByRole('button',{name:'Apply',exact:true}).click();};
const layer=async(page,text)=>{for(let i=0;i<150;i++){const o=await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal())?.pages[0].canvas.objects??[];}),found=o.find(x=>x.editedText===text);if(found)return found;await page.waitForTimeout(200);}assert.fail(`no edit "${text}"`);};

test('a scan: the missing letter is drawn without asking; an accent and a colon are built from the page\'s own',{timeout:600000},async()=>{
 const context=await browser.newContext({viewport:{width:1400,height:900}}),{page,errors}=await app(context);
 await open(page,await scan('one.png',['Atelier Lambert','Hélas demain matin.','Rue de la mare']));
 await edit(page,'Atelier Lambert','Atelier Kambert');
 await page.getByText('The line keeps its own letters; only “K” is drawn in the matched font',{exact:false}).waitFor({timeout:120000});
 const drawn=await layer(page,'Atelier Kambert');assert.deepEqual(drawn.drawn,['K']);assert.ok(drawn.closeness<.2,`the font draws letters like it closely (${drawn.closeness})`);
 // "à" is nowhere; "è" neither: the é's accent does not make a grave one, but "á" can be built from it.
 await edit(page,'Rue de la mare','Rue de lá mare');
 await page.getByText('“á” was built from pieces of them',{exact:false}).waitFor({timeout:120000});
 const built=await layer(page,'Rue de lá mare');assert.deepEqual(built.composed,['á']);assert.deepEqual(built.drawn,[]);
 assert.deepEqual(errors,[]);await context.close();
});

test('a letter kept from an earlier document in the same lettering; forgotten when switched off',{timeout:600000},async()=>{
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 let {page,errors}=await app(context);
 await open(page,await scan('march.png',['Facture Kermadec 2870','Quai Branly, Dijon']));
 await edit(page,'Facture Kermadec 2870','Facture Kermadec 2780');await layer(page,'Facture Kermadec 2780');
 const kept=()=>page.evaluate(async()=>(await (await import('/src/letter-store.ts')).letterSheets()).map(s=>s.glyphs.map(g=>g.ch).join('')));
 let sheets=[];for(let i=0;i<100&&!sheets.length;i++){await page.waitForTimeout(200);sheets=await kept();}
 assert.equal(sheets.length,1);assert.match(sheets[0],/K/);assert.match(sheets[0],/Q/,'letters of the page\'s other lines in the same lettering');
 assert.equal(sheets[0],[...sheets[0]].sort().join(''),'in alphabetical order: nothing of the text');
 await page.close();({page,errors}=await app(context));
 await open(page,await scan('april.png',['Facture Lambert 2870','Rue de la mare']));
 await edit(page,'Facture Lambert 2870','Facture Kambert 2870');
 await page.getByText('a missing one came from an earlier document, kept on this device',{exact:false}).waitFor({timeout:120000});
 const lent=await layer(page,'Facture Kambert 2870');assert.deepEqual(lent.drawn,[]);
 await page.locator('summary',{hasText:'OCR settings'}).click();await page.getByLabel('Remember letters on this device',{exact:false}).uncheck();
 for(let i=0;i<50&&(await page.evaluate(()=>new Promise(r=>{const q=indexedDB.open('bide-letters',1);q.onsuccess=()=>{const g=q.result.transaction('sheets').objectStore('sheets').count();g.onsuccess=()=>r(g.result);};})));i++)await page.waitForTimeout(100);
 assert.deepEqual(await kept(),[]);assert.deepEqual(errors,[]);await context.close();
});

test('a digital PDF: only the letters its font lacks are added, the line stays text and can be edited again',{timeout:600000},async()=>{
 const pdf=await new Promise(resolve=>{const d=new PDFKit({size:[420,160],margin:20}),c=[];d.on('data',x=>c.push(x));d.on('end',()=>resolve(Buffer.concat(c)));d.font('src/browser/fonts/library/opensans-Regular.ttf').fontSize(20).text('Total 1 285,00 euros',30,30,{lineBreak:false}).text('Paid in full',30,80,{lineBreak:false});d.end();});
 const context=await browser.newContext({viewport:{width:1400,height:900}}),{page,errors}=await app(context);
 await open(page,{name:'receipt.pdf',mimeType:'application/pdf',buffer:pdf});
 await edit(page,'Total 1 285,00 euros','Total 1 745,00 euros');
 await page.getByText('Edited in the PDF\'s own font; only “7”, “4”, which it does not have, are added from Open Sans',{exact:false}).waitFor({timeout:120000});
 // One line still, and an edit of an added digit goes back to the PDF's own.
 await edit(page,'Total 1 745,00 euros','Total 1 285,00 euros');await page.getByText('Edited in the PDF\'s own font. Undo',{exact:false}).waitFor({timeout:120000});
 await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();await page.locator('button[aria-label^="Edit detected text: Total 1 745,00 euros"]').waitFor({timeout:60000});
 const saved=await page.evaluate(async()=>{for(let i=0;i<50;i++){const p=await (await import('/src/model.ts')).restoreLocal(),s=p&&p.sources[p.pages[0].source];if(s&&p.pages[0].canvas.objects.length===0){const {detectPdfText}=await import('/src/browser/engine.ts');const r=await detectPdfText(p.pages[0].source,p.pages[0].index).catch(()=>null);if(r?.regions.some(x=>x.text.includes('745')))return s;}await new Promise(r=>setTimeout(r,200));}});
 assert.ok(saved,'saved as a PDF, with no picture or text box over it');
 const doc=mupdf.Document.openDocument(Buffer.from(saved,'base64'),'application/pdf'),text=doc.loadPage(0).toStructuredText().asText();assert.match(text,/Total 1 745,00 euros/,'found and copied as text');
 const names=[];doc.findPage(0).getInheritable('Resources').get('Font').forEach(f=>names.push(f.get('BaseFont').asName()));assert.ok(names.some(n=>/^BIDEAA\+OpenSans/.test(n)),`the added letters are named as such (${names})`);
 assert.deepEqual(errors,[]);await context.close();
});
