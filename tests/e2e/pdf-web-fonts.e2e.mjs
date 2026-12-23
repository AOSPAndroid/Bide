// End-to-end: a letter a digital PDF's font lacks, taken from the PDF's own
// font family, downloaded by the name the PDF gives or found by its shapes,
// or from a font the user added. Real pinned files of Google Fonts; every
// document here is invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import * as mupdf from 'mupdf';import PDFKit from 'pdfkit';import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

await build({entryPoints:['src/browser/font-instance.ts'],bundle:true,packages:'external',format:'esm',platform:'node',outfile:'tmp/font-instance.mjs'});const {weightInstance}=await import('../../tmp/font-instance.mjs');

const server=await createServer({mode:'demo',logLevel:'error',server:{port:0,host:'127.0.0.1',hmr:false,watch:null}});await server.listen();
const proxy=process.env.HTTPS_PROXY,browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,...(proxy?{proxy:{server:proxy,bypass:'127.0.0.1,localhost'}}:{}),args:['--proxy-bypass-list=127.0.0.1;localhost']});
test.after(async()=>{await browser.close();await server.close();});
const LINES=['Total 1 285,00 euros','Paid in full by card'],WANTED='Total 1 745,00 euros';
const make=(font,lines=LINES)=>new Promise(resolve=>{const d=new PDFKit({size:[420,160],margin:20}),c=[];d.on('data',x=>c.push(x));d.on('end',()=>resolve(Buffer.concat(c)));d.font(font).fontSize(20);lines.forEach((l,i)=>d.text(l,30,30+50*i,{lineBreak:false}));d.end();});
// The same file with every trace of the family's name replaced.
const renamed=async bytes=>{const doc=mupdf.Document.openDocument(bytes,'application/pdf');for(let i=1;i<doc.countObjects();i++){const o=doc.newIndirect(i).resolve();if(!o.isDictionary())continue;for(const key of ['BaseFont','FontName'])if(!o.get(key).isNull())o.put(key,doc.newName('ABCDEF+F1'));}return Buffer.from(doc.saveToBuffer('').asUint8Array());};
const draw=bytes=>{const p=mupdf.Document.openDocument(bytes,'application/pdf').loadPage(0).toPixmap(mupdf.Matrix.scale(2,2),mupdf.ColorSpace.DeviceGray,false);return {d:p.getPixels().slice(),w:p.getWidth(),s:p.getStride()};};
const unlike=(a,b)=>{let n=0,ink=0;for(let i=0;i<a.d.length;i++){n+=Math.abs(a.d[i]-b.d[i]);ink+=255-b.d[i];}return n/ink;};
async function edited(pdf,{offline=false,fonts=[]}={}){
 const context=await browser.newContext({viewport:{width:1400,height:900}}),page=await context.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/google/fonts/'))requests.push(r);});
 if(offline)await page.route('**/google/fonts/**',r=>r.abort());
 await page.goto(server.resolvedUrls.local[0]+'app/');
 for(const f of fonts)await page.evaluate(async({name,data})=>{await (await import('/src/extra-fonts.ts')).addFontFiles([new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name)]);},f);
 await page.locator('input[type=file][accept*=".psd"]').setInputFiles({name:'receipt.pdf',mimeType:'application/pdf',buffer:pdf});
 const field=page.locator(`button[aria-label^="Edit detected text: ${LINES[0]}"]`).first();await field.waitFor({timeout:240000});await field.press('Enter');await page.getByLabel('New text').fill(WANTED);await page.getByRole('button',{name:'Apply',exact:true}).click();
 const note=page.getByText(/which it does not have, are added from|comes close enough/).first();await note.waitFor({timeout:120000});const text=await note.innerText();
 let out;for(let i=0;i<100&&/added from/.test(text)&&!out;i++){const b=await page.evaluate(async()=>{const s=await (await import('/src/model.ts')).restoreLocal();return s?.sources?.[s.pages[0].source];});if(b&&Buffer.from(b,'base64').length!==pdf.length)out=Buffer.from(b,'base64');else await page.waitForTimeout(200);}
 for(const r of requests){assert.equal(r.method(),'GET');assert.equal(r.postData(),null,'only font files are asked for, nothing is sent');}
 assert.deepEqual(errors,[]);await context.close();return {text,out,urls:requests.map(r=>decodeURIComponent(r.url()).split('/').at(-1))};
}
const pinned=async(family,style)=>{const index=JSON.parse(await readFile('public/fonts/index.json','utf8')),f=index.families.find(f=>f.family===family),file=f.faces.find(x=>x.style===style).file;const r=await fetch(`https://raw.githubusercontent.com/google/fonts/${index.revision}/${f.licence}/${f.slug}/${encodeURIComponent(file)}`);assert.ok(r.ok);return new Uint8Array(await r.arrayBuffer());};

const vietnam='tests/fixtures/fonts/BeVietnamPro-Bold.ttf';
test('the font a PDF names is downloaded, and the added digits are its own',{timeout:600000},async()=>{
 const {text,out,urls}=await edited(await make(vietnam));assert.match(text,/“7”, “4”, which it does not have, are added from Be Vietnam Pro/);
 assert.deepEqual([...new Set(urls)],['BeVietnamPro-Bold.ttf'],'only that one file');
 const off=unlike(draw(out),draw(await make(vietnam,[WANTED,LINES[1]])));assert.ok(off<.02,`the page looks as if it had been generated with the new text (${off})`);
});
test('a font without a telling name is found by the shapes of its letters',{timeout:600000},async()=>{
 const {text,out}=await edited(await renamed(await make(vietnam)));assert.match(text,/added from Be Vietnam Pro/);
 assert.ok(unlike(draw(out),draw(await make(vietnam,[WANTED,LINES[1]])))<.02);
});
test('a weight between regular and bold is taken from the variable font',{timeout:600000},async()=>{
 const chars=[...new Set([...LINES.join(''),...WANTED])],{bytes}=weightInstance(await pinned('Urbanist','Regular'),600,chars),named=async lines=>{const doc=mupdf.Document.openDocument(await make(Buffer.from(bytes),lines),'application/pdf');for(let i=1;i<doc.countObjects();i++){const o=doc.newIndirect(i).resolve();if(!o.isDictionary())continue;for(const key of ['BaseFont','FontName'])if(!o.get(key).isNull())o.put(key,doc.newName('ABCDEF+Urbanist-SemiBold'));}return Buffer.from(doc.saveToBuffer('').asUint8Array());};
 const {text,out}=await edited(await named(LINES));assert.match(text,/added from Urbanist/);
 const off=unlike(draw(out),draw(await named([WANTED,LINES[1]])));assert.ok(off<.03,`(${off})`);
});
test('a font the user added is used, with no download needed',{timeout:600000},async()=>{
 const {text}=await edited(await make(vietnam),{offline:true,fonts:[{name:'HouseFont-Bold.ttf',data:(await readFile(vietnam)).toString('base64')}]});assert.match(text,/added from House Font/);
});
test('when the download fails the edit still ends, with the closest font here or a refusal',{timeout:600000},async()=>{
 const {text}=await edited(await make(vietnam),{offline:true});assert.doesNotMatch(text,/Be Vietnam/);console.log(text);
});
