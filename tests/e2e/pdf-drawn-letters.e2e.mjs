// End-to-end: a PDF page that stores a few lines as text and shows the rest
// as shapes or a picture (a word processor draws a font it may not embed as
// outlines) gets every line: the stored ones stay PDF text, the drawn ones are
// read from the page. Before, the stored lines alone were found (a 14-page
// brochure: its page numbers). The page here is invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import {PDFDocument,StandardFonts} from 'pdf-lib';
import {mkdtemp,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';

async function mixedPdf(browser,drawn){
 const pdf=await PDFDocument.create(),page=pdf.addPage([595,842]);
 if(drawn){
  const shot=await browser.newPage({viewport:{width:595,height:700},deviceScaleFactor:300/72});
  await shot.setContent(`<body style="margin:0;background:#fff"><div style="padding:60px;font:11pt Arial;color:#222"><p style="font:bold 14pt Arial">Club des jardiniers du canal</p><p>Les semis de printemps commencent le premier samedi de mars.</p><p>Chaque membre apporte ses outils et un arrosoir.</p></div></body>`);
  const png=await shot.screenshot();await shot.close();page.drawImage(await pdf.embedPng(png),{x:0,y:142,width:595,height:700});
 }
 const font=await pdf.embedFont(StandardFonts.Helvetica);page.drawText('Bulletin 12 - page 3',{x:60,y:40,size:10,font});
 if(!drawn)page.drawText('Les semis de printemps commencent en mars.',{x:60,y:700,size:11,font});
 const file=join(await mkdtemp(join(tmpdir(),'bide-drawn-')),`mixed-${drawn?'drawn':'text'}.pdf`);await writeFile(file,await pdf.save());return file;
}
async function read(browser,url,file){
 const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('input[type=file][accept*=".psd"]').setInputFiles(file);
 await page.waitForFunction(()=>{const t=document.querySelector('.text-detection-bar')?.textContent||'';return /editable text regions/.test(t)&&!/Reading|Detecting|matching|%/.test(t);},null,{timeout:300000});
 const out={status:await page.locator('.text-detection-bar').textContent(),lines:await page.locator('button[aria-label^="Edit detected text"]').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label').replace('Edit detected text: ','')))};
 assert.deepEqual(errors,[]);await page.close();return out;
}

test('letters drawn on a PDF page that also stores text are read',{timeout:900000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const url=server.resolvedUrls.local[0]+'app/';
  const mixed=await read(browser,url,await mixedPdf(browser,true));
  assert.match(mixed.status,/1 editable text regions · \d+ more read from drawn letters/);
  assert.ok(mixed.lines.some(l=>l.startsWith('Bulletin 12')),'the stored line is still found');
  for(const start of ['Club des jardiniers','Les semis de printemps','Chaque membre apporte'])assert.ok(mixed.lines.some(l=>l.startsWith(start)),`read: ${start} (${mixed.lines.join(' | ')})`);
  assert.equal(mixed.lines.filter(l=>l.startsWith('Bulletin 12')).length,1,'the stored line is not read a second time');
  // A page whose text is all stored is left as it was: nothing is read from it.
  const plain=await read(browser,url,await mixedPdf(browser,false));
  assert.doesNotMatch(plain.status,/drawn letters/);assert.equal(plain.lines.length,2);
 }finally{await browser.close();await server.close();}
});
