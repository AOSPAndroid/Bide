// End-to-end, the core flow on an invented scanned quote (tests/fixtures):
// open, wait for the automatic scan, edit one amount, and keep going. The
// other fields stay tappable at once (no rescan after each edit), the edited
// field shows its new value, editing it again starts from the original
// letters, Undo brings the first reading back, and an explicit Rescan reads
// the edit rather than the old digits under it.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';
import * as mupdf from 'mupdf';import {PDFDocument} from 'pdf-lib';

const fields=page=>page.locator('button[aria-label^="Edit detected text"]').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label').slice('Edit detected text: '.length)));
async function editField(page,from,to){
 await page.locator(`button[aria-label^="Edit detected text: ${from}"]`).first().press('Enter');
 await page.getByLabel('New text').fill(to);await page.getByRole('button',{name:'Apply'}).click();
 // A preceding edit's toast can still be visible. This edit must finish and
 // close its dialog, so an ignored Apply cannot satisfy the helper.
 await page.getByRole('dialog',{name:'Edit image text'}).waitFor({state:'hidden',timeout:60000});
 await page.getByText("Edited with the image's own letters",{exact:false}).last().waitFor({timeout:60000});
 return Date.now();
}
// How long until a field can be tapped again.
async function tappable(page,text,since){
 await page.locator(`button[aria-label^="Edit detected text: ${text}"]`).first().waitFor({timeout:120000});
 return Date.now()-since;
}

test('fields stay live across edits, Undo and Rescan on a scanned quote',{timeout:900000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles('tests/fixtures/scanned-quote.pdf');
  await page.locator('button[aria-label^="Edit detected text: 1 947,80"]').first().waitFor({timeout:240000});
  const first=await fields(page);assert.ok(first.length>=12,`the quote was read (${first.length} fields)`);
  // One edit: the next field is tappable straight away, and nothing was rescanned.
  let done=await editField(page,'1 947,80','1 974,80 €');
  const wait=await tappable(page,'3 612,50',done);
  assert.ok(wait<1500,`the next field was tappable ${wait} ms after the edit (a rescan took 4 to 8 s)`);
  const after=await fields(page);
  assert.equal(after.length,first.length,'every field is still there');
  assert.ok(after.some(t=>t.startsWith('1 974,80 €')),`the edited field shows its new text (${after.join(' | ')})`);
  assert.ok(!after.some(t=>t.startsWith('1 947,80')),'the old value is gone from the fields');
  // The same field again: it starts from the page's original letters, and replaces the first edit.
  done=await editField(page,'1 974,80 €','1 999,80 €');await tappable(page,'3 612,50',done);
  // Reloading the canvas also updates its thumbnail and restarts autosave.
  // Wait for the current value to persist, then keep the exact one-layer check.
  let layers=[];const savedBy=Date.now()+30000;
  while(Date.now()<savedBy){
   layers=await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas.objects.filter(o=>/^Edited text/.test(o.name??'')).map(o=>o.name);});
   if(layers.includes('Edited text: 1 999,80 €'))break;
   await page.waitForTimeout(100);
  }
  assert.deepEqual(layers,['Edited text: 1 999,80 €'],'one edit layer for the field, holding the latest text');
  assert.ok((await fields(page)).some(t=>t.startsWith('1 999,80 €')));
  // Undo shows the previous text at once, twice back to the first reading.
  await page.keyboard.press('Escape');await page.locator('.tool-rail').getByRole('button',{name:'Move & select',exact:true}).click();
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();
  done=Date.now();await tappable(page,'1 974,80 €',done);
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();
  const back=await tappable(page,'1 947,80',Date.now());assert.ok(back<1500,`Undo restored the first reading in ${back} ms`);
  // Redo, then an explicit Rescan: the page's OCR reads the edit, not the digits under it.
  await page.getByRole('button',{name:'Redo (Ctrl Shift Z)'}).click();await tappable(page,'1 974,80 €',Date.now());
  await page.evaluate(()=>document.querySelector('.ocr-settings')?.removeAttribute('open'));
  await page.locator('.text-detection-bar').getByRole('button',{name:'Rescan'}).click();
  await page.waitForFunction(()=>![...document.querySelectorAll('button[aria-label^="Edit detected text"]')].length,null,{timeout:10000}).catch(()=>{});
  await page.locator('button[aria-label^="Edit detected text: 3 612,50"]').first().waitFor({timeout:240000});
  const rescanned=await fields(page);
  assert.ok(rescanned.some(t=>/1 ?974,80/.test(t)),`the rescan reads the edited amount (${rescanned.join(' | ')})`);
  assert.ok(!rescanned.some(t=>/1 ?947,80/.test(t)),'and not the old digits under it');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('native PDF text edits in place by default; unavailable new glyphs require an explicit replacement font',{timeout:300000},async()=>{
 const {PDFDocument,StandardFonts}=await import('pdf-lib'),{mkdtemp,writeFile}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 // An invented statement line set in the standard (not embedded) Helvetica.
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),p=pdf.addPage([420,200]);
 p.drawText('Closing balance 3 412,85 EUR',{x:30,y:120,size:14,font});
 const file=join(await mkdtemp(join(tmpdir(),'bide-digital-')),'statement.pdf');await writeFile(file,await pdf.save());
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles(file);
  const field=page.locator('button[aria-label^="Edit detected text: Closing balance"]').first();await field.waitFor({timeout:60000});
  const state=()=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');await new Promise(r=>setTimeout(r,1000));const p=await restoreLocal();return {source:p.pages[0].source,sources:p.sources,canvas:p.pages[0].canvas};});
  const before=await state();await field.press('Enter');
  assert.equal(await page.getByLabel('New text').inputValue(),'Closing balance 3 412,85 EUR');
  await page.getByLabel('New text').fill('Closing balance 3 421,85 EUR');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByText("Edited in the PDF's own font.",{exact:false}).last().waitFor({timeout:60000});
  await page.locator('button[aria-label^="Edit detected text: Closing balance 3 421,85 EUR"]').first().waitFor({timeout:60000});
  const inPlace=await state();assert.notEqual(inPlace.source,before.source,'the native PDF source was rewritten');
  assert.deepEqual(inPlace.canvas.objects,before.canvas.objects,'an in-place edit adds no text box or image patch');
  // Helvetica can draw the new digits itself, but cannot draw this character.
  // Refusal leaves the source intact and keeps exactly what was typed.
  await field.press('Enter');const typed='Closing balance 3 421,85 EUR Ω';await page.getByLabel('New text').fill(typed);
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.locator('.lettering-refusal').getByText(/Ω/).waitFor();assert.equal(await page.getByRole('dialog',{name:'Something needs your attention'}).count(),0,'said in the edit dialog, not a separate box');
  assert.deepEqual(await state(),inPlace,'the unsupported in-place edit leaves the native PDF and layers untouched');
  assert.equal(await page.getByLabel('New text').inputValue(),typed);
  await page.getByRole('dialog',{name:'Edit PDF text'}).getByRole('button',{name:'Cancel',exact:true}).click();
  // Native-only pages expose the same explicit New font choice as scans.
  await page.locator('.ocr-settings').evaluate(e=>e.setAttribute('open',''));
  await page.getByLabel('Edit image text with').selectOption('font');
  await page.locator('.ocr-settings').evaluate(e=>e.removeAttribute('open'));
  await field.press('Enter');await page.getByLabel('New text').fill(typed);
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA',null,{timeout:60000});
  assert.equal(await page.evaluate(()=>document.activeElement.value),typed,'explicit New font fallback passes along the current dialog value');
  await page.keyboard.press('Escape');
  // Autosave runs 0.9 s after the last change; under load it can take longer than a fixed wait.
  let layer;for(let i=0;i<30&&layer?.text!==typed;i++){await page.waitForTimeout(500);layer=await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal())?.pages[0].canvas.objects.find(o=>o.type?.toLowerCase()==='textbox');});}
  assert.ok(layer,'the explicitly permitted line became a text layer');
  assert.equal(layer.text,typed);
  assert.equal(layer.fontFamily,'Liberation Sans','explicit Helvetica replacement uses the metric-compatible Liberation Sans');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});


test('unsupported embedded PDF glyphs keep the typed text and font, and block export even inside groups',{timeout:300000},async()=>{
 const mupdf=await import('mupdf'),{mkdtemp,readFile,writeFile}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const bytes=new Uint8Array(await readFile('src/browser/fonts/LiberationSans-Regular.ttf')),pdf=new mupdf.PDFDocument(),font=new mupdf.Font('LiberationSans',bytes),ref=pdf.addSimpleFont(font);
 const p=pdf.addPage([0,0,420,200],0,{Font:{F1:ref}},'BT /F1 18 Tf 30 100 Td (Embedded sample) Tj ET');pdf.insertPage(-1,p);const buffer=pdf.saveToBuffer('');
 const file=join(await mkdtemp(join(tmpdir(),'bide-embedded-')),'embedded.pdf');await writeFile(file,buffer.asUint8Array());buffer.destroy();p.destroy();ref.destroy();font.destroy();pdf.destroy();
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true}),errors=[],downloads=[];page.on('pageerror',e=>errors.push(e.message));page.on('download',d=>downloads.push(d));
  const layer=()=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');await new Promise(r=>setTimeout(r,1000));return (await restoreLocal()).pages[0].canvas.objects.find(o=>o.type?.toLowerCase()==='textbox');});
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles(file);
  await page.locator('button[aria-label^="Edit detected text: Embedded sample"]').first().press('Enter',{timeout:60000});
  assert.equal(await page.getByLabel('New text').inputValue(),'Embedded sample');
  await page.getByRole('button',{name:'New font text box',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA',null,{timeout:60000});
  const original=await layer();assert.match(original.fontFamily,/^PDFfont-/,'the initial edit uses the embedded PDF font');
  // Global New font may allow a later edit to start with a replacement; it must
  // never silently change the already selected embedded face after typing.
  await page.keyboard.type('Embedded sample 🧑');await page.keyboard.press('Escape');
  await page.getByRole('dialog',{name:'Something needs your attention'}).getByText(/embedded PDF font does not contain/).waitFor();
  await page.getByRole('button',{name:'Got it',exact:true}).click();
  const typed=await layer();assert.equal(typed.text,'Embedded sample 🧑');assert.equal(typed.fontFamily,original.fontFamily);assert.equal(typed.pdfFontData,original.pdfFontData);
  await page.locator('.ocr-settings').evaluate(e=>e.setAttribute('open',''));await page.getByLabel('Edit image text with').selectOption('font');await page.locator('.ocr-settings').evaluate(e=>e.removeAttribute('open'));
  // The actual download action refuses instead of silently substituting a font.
  await page.locator('.document-actions .primary').click();await page.locator('.modal .dialog-actions .primary').click();
  await page.getByRole('dialog',{name:'Something needs your attention'}).getByText(/choose Font family explicitly before exporting/).waitFor();
  assert.equal(downloads.length,0);assert.deepEqual(await layer(),typed,'failed export leaves the typed text and font untouched');await page.getByRole('button',{name:'Got it',exact:true}).click();
  await page.getByRole('dialog',{name:'Export document'}).getByRole('button',{name:'Close dialog',exact:true}).click();
  // Groups go through the same export guard, including nested groups.
  const grouped=await page.evaluate(async()=>{
   const {restoreLocal}=await import('/src/model.ts'),{exportPayload}=await import('/src/project-io.ts');const current=await restoreLocal(),copy=structuredClone(current);
   const group=objects=>({type:'Group',left:0,top:0,width:420,height:200,objects});copy.pages[0].canvas={objects:[group([group(copy.pages[0].canvas.objects)])]};const before=JSON.stringify(copy);let message='';try{await exportPayload(copy);}catch(e){message=e.message;}return {message,unchanged:JSON.stringify(copy)===before};
  });assert.match(grouped.message,/choose Font family explicitly before exporting/);assert.equal(grouped.unchanged,true);
  // Removing the unsupported character repairs export without changing the face.
  await page.getByLabel('Text content').fill('Embedded sample updated');await page.waitForTimeout(1200);assert.equal((await layer()).fontFamily,original.fontFamily);
  await page.locator('.document-actions .primary').click();const [download]=await Promise.all([page.waitForEvent('download',{timeout:120000}),page.locator('.modal .dialog-actions .primary').click()]);assert.match(download.suggestedFilename(),/\.pdf$/);
  assert.equal((await layer()).fontFamily,original.fontFamily);assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test("a scanned PDF's own invisible text follows the edit in the download",{timeout:600000},async()=>{
 const mupdf=await import('mupdf'),{mkdtemp,readFile}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const textOf=bytes=>{const doc=mupdf.Document.openDocument(bytes,'application/pdf'),page=doc.loadPage(0),t=page.toStructuredText().asText();page.destroy();doc.destroy();return t.replace(/\s+/g,' ');};
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const original=textOf(await readFile('tests/fixtures/scanned-quote-ocr-layer.pdf'));
  assert.match(original,/1 947,80/,'the fixture carries a scanner text layer');
  const page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles('tests/fixtures/scanned-quote-ocr-layer.pdf');
  await page.locator('button[aria-label^="Edit detected text: 1 947,80"]').first().waitFor({timeout:240000});
  await editField(page,'1 947,80','1 974,80 €');await page.waitForTimeout(800);
  await page.locator('.document-actions .primary').click();
  assert.equal(await page.locator('.modal select').first().inputValue(),'pdf');
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:120000}),page.locator('.modal .dialog-actions .primary').click()]);
  const file=join(await mkdtemp(join(tmpdir(),'bide-layer-')),download.suggestedFilename());await download.saveAs(file);
  const text=textOf(await readFile(file));
  assert.match(text,/1 974,80/,'search and copy find the new amount');
  assert.doesNotMatch(text,/1 947,80/,'and no longer the old one');
  const words=s=>s.trim().split(/\s+/).sort();
  assert.deepEqual(words(text),words(original.replace('1 947,80','1 974,80')),'the download contains exactly the original scanner words with the one edited amount replaced: no leftover or doubled prefix');
  for(const word of ['3 612,50','12 480,00','289,70','RÉCAPITULATIF','Électricité'])assert.ok(text.includes(word),`the rest of the scanner's text is kept (${word})`);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('a letter the line lacks comes from a verified line of the page; one found nowhere is refused, and a font can then be chosen',{timeout:600000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles('tests/fixtures/scanned-quote.pdf');
  const field=page.locator('button[aria-label^="Edit detected text: 289,70"]').first();await field.waitFor({timeout:240000});
  const mode=page.getByLabel('Edit image text with');assert.equal(await mode.inputValue(),'letters','original letters is the default');
  const canvasState=()=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas;});
  await field.press('Enter');let input=page.getByLabel('New text');
  // "289,70 €" has no 5, but other amounts of the quote are in the same lettering:
  // the 5 is theirs, and the edit is still made of the page's own pixels.
  await input.fill('289,75 €');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByText('a missing one came from another line in the same lettering',{exact:false}).waitFor({timeout:60000});
  const borrowedBy=Date.now()+30000;let borrowed;
  while(!borrowed&&Date.now()<borrowedBy){borrowed=(await canvasState()).objects.find(o=>o.editedText==='289,75 €');if(!borrowed)await page.waitForTimeout(200);}
  assert.ok(borrowed,'the edit is a patch of the page\'s letters');assert.equal((await canvasState()).objects.filter(o=>o.type?.toLowerCase()==='textbox').length,0,'and no font was used');
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();await field.waitFor({timeout:60000});
  // No line of the quote has a dollar sign: nothing can write "289,70 $".
  await field.press('Enter');input=page.getByLabel('New text');
  await input.fill('289,70 $');await page.getByRole('button',{name:'Apply',exact:true}).click();
  const refusal=page.locator('.lettering-refusal');await refusal.waitFor({timeout:60000});
  assert.match(await refusal.innerText(),/“\$” does not appear in this line, nor in another line of the page verified to be in the same lettering/);
  assert.equal(await input.inputValue(),'289,70 $','the typed text is kept');
  assert.equal(await page.getByRole('dialog',{name:'Something needs your attention'}).count(),0,'no separate error box');
  // The explicit choice uses the current input, including changes after the refusal.
  const latest='289,07 $';await input.fill(latest);
  await page.getByRole('button',{name:'Use a font for this edit'}).click();
  // The line keeps its own letters; only the one found nowhere is drawn in the matched face.
  await page.getByText('The line keeps its own letters; only “$” is drawn',{exact:false}).waitFor({timeout:120000});
  // Read the resolved autosave state: waitForFunction treats an async predicate's
  // Promise as truthy before the IndexedDB read has returned its condition.
  const savedBy=Date.now()+30000;let persisted=false;
  while(!persisted&&Date.now()<savedBy){
   persisted=(await canvasState()).objects.some(o=>o.editedText===latest);
   if(!persisted)await page.waitForTimeout(200);
  }
  assert.ok(persisted,'autosave contains the current explicitly permitted text');
  const state=(await canvasState()).objects;
  assert.deepEqual(state.filter(o=>typeof o.editedText==='string').map(o=>o.editedText),[latest],'one edited layer holding the permitted text');
  assert.equal(state.filter(o=>o.type?.toLowerCase()==='textbox').length,0,'its letters are the page\'s own, not a text box over them');
  assert.equal(await mode.inputValue(),'letters','font consent applies only to this line and does not change the global mode');
  // The drawn letter can be made softer or paler afterwards: the edit is
  // drawn again with the user's setting, still one layer, same text.
  const made=state.find(o=>o.editedText===latest);assert.ok(made.drawnFace?.family,'the edit remembers the face its letter was drawn in');
  const edited=async()=>(await canvasState()).objects.filter(o=>o.editedText===latest);
  await page.locator('.layer-name',{hasText:'Edited text: 289,07'}).first().click();
  const soft=page.getByLabel('Drawn letters softness');await soft.waitFor({timeout:30000});
  await soft.fill('0.6');await soft.blur();
  await page.getByText('Drawn letters updated',{exact:false}).waitFor({timeout:120000});
  let again;for(let i=0;i<100;i++){again=await edited();if(again.length===1&&again[0].drawnFace?.softness===.6)break;await page.waitForTimeout(200);}
  assert.equal(again.length,1,'still one edited layer');assert.equal(again[0].drawnFace.softness,.6,'drawn again at the softness set');
  assert.notEqual(again[0].src,made.src,'its pixels changed');
  const inkSlider=page.getByLabel('Drawn letters ink');await inkSlider.waitFor({timeout:30000});
  await inkSlider.fill('70');await inkSlider.blur();
  for(let i=0;i<100;i++){again=await edited();if(again.length===1&&again[0].drawnInk===.7)break;await page.waitForTimeout(200);}
  assert.equal(again[0].drawnInk,.7,'drawn again at the ink set');assert.equal(again[0].drawnFace.softness,.6,'the softness set is kept');
  // (The edit stays selected for its sliders: back to the page for the next field.)
  await page.keyboard.press('Escape');await page.mouse.click(640,150);await page.waitForTimeout(800);
  // Another field still refuses a missing letter instead of inheriting that font consent.
  const beforeLater=await canvasState(),next='1 947,80 $';
  await page.locator('button[aria-label^="Edit detected text: 1 947,80"]').first().press('Enter',{timeout:60000});
  await page.getByLabel('New text').fill(next);await page.getByRole('button',{name:'Apply',exact:true}).click();
  await refusal.waitFor({timeout:60000});assert.match(await refusal.innerText(),/“\$” does not appear in this line/);
  assert.equal(await page.getByLabel('New text').inputValue(),next,'the next refused edit also retains current input');
  assert.deepEqual(await canvasState(),beforeLater,'a per-line font choice cannot silently replace another field or alter the earlier edit');
  assert.equal(await mode.inputValue(),'letters');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});


test('a line set in a font takes the grey of the original ink, not a lighter one',{timeout:600000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  // An invented page in grey ink, rendered at 200 dpi as a scanner would.
  const shot=await browser.newPage({viewport:{width:420,height:260},deviceScaleFactor:200/72});
  await shot.setContent(`<body style="margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#4d4d4d"><div style="padding:30px 40px;font-size:10px;line-height:2.4">
   <div style="display:flex;justify-content:space-between"><span>Annual charge before tax</span><span>17 950,24 €</span></div>
   <div style="display:flex;justify-content:space-between"><span>Service fee</span><span>447,75 €</span></div>
   <div style="display:flex;justify-content:space-between;font-weight:bold;font-size:13px;color:#222"><span>Total</span><span>18 404,49 €</span></div></div>`);
  const dir=await mkdtemp(join(tmpdir(),'grey-ink-')),file=join(dir,'grey-page.png');await writeFile(file,await shot.screenshot());await shot.close();
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles(file);
  const field=page.locator('button[aria-label^="Edit detected text: 17 950,24"]').first();await field.waitFor({timeout:240000});
  // The line has no 6, so the edit needs a font, chosen explicitly.
  await field.press('Enter');await page.getByLabel('New text').fill('17 654,24 €');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByRole('button',{name:'Use a font for this edit'}).click();
  await page.getByText('is drawn in the matched font',{exact:false}).waitFor({timeout:120000});
  // Autosave may be delayed under the full suite: await the resolved saved
  // layer rather than assuming a fixed delay has elapsed.
  // The drawn 6 sits among the line's own letters: each letter of the
  // edited line (a run of inked columns) reaches the same grey at its core,
  // the drawn one included (a pale one stood out at #606061).
  const savedBy=Date.now()+30000;let cores=[];
  while(!cores.length&&Date.now()<savedBy){
   cores=await page.evaluate(async()=>{
    const {restoreLocal}=await import('/src/model.ts'),o=(await restoreLocal())?.pages[0].canvas.objects.find(o=>typeof o.editedText==='string');if(!o?.src)return [];
    const img=new Image();img.src=o.src;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);const d=g.getImageData(0,0,c.width,c.height).data;
    const col=x=>{let m=255;for(let y=0;y<c.height;y++){const i=(y*c.width+x)*4;if(d[i+3]>200)m=Math.min(m,d[i]);}return m;};
    const out=[];let run=[];for(let x=0;x<=c.width;x++){const v=x<c.width?col(x):255;if(v<200)run.push(v);else if(run.length){out.push(Math.min(...run));run=[];}}
    return out;
   });
   if(!cores.length)await page.waitForTimeout(200);
  }
  // (At 10 px some letters touch and read as one run: "17 654,24 €" gives about seven.)
  assert.ok(cores.length>=5,`the edited line's letters were found (${cores.length})`);
  for(const v of cores)assert.ok(Math.abs(v-0x4d)<=14,`every letter's core is the original grey #4d4d4d (cores ${cores.map(v=>v.toString(16)).join(' ')})`);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('a scanned PDF keeps its ink: letters reused at the scan\'s own pixels, a font in the measured colour',{timeout:600000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  // An invented bakery receipt in near-black ink, scanned at 200 dpi (2.78 px
  // per point, not a whole number) and put in a PDF without a text layer.
  const ink='#1d1d1f',shot=await browser.newPage({viewport:{width:400,height:260},deviceScaleFactor:200/72});
  await shot.setContent(`<body style="margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:${ink}"><div style="padding:36px 44px;font-size:10px;line-height:2.3;width:300px">
   <div style="font-size:13px;font-weight:bold">Boulangerie du Canal - commande 2207</div>
   ${[['Pain de campagne','4,20 €'],['Croissants (x12)','13,80 €'],['Tarte aux pommes','9,40 €'],['Total','27,40 €']].map(([a,b])=>`<div style="display:flex;justify-content:space-between"><span>${a}</span><span>${b}</span></div>`).join('')}</div></body>`);
  const png=await shot.screenshot();await shot.close();
  const pdf=await PDFDocument.create(),img=await pdf.embedPng(png),pg=pdf.addPage([img.width*72/200,img.height*72/200]);pg.drawImage(img,{x:0,y:0,width:pg.getWidth(),height:pg.getHeight()});
  const page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles({name:'receipt-scan.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
  const field=t=>page.locator(`button[aria-label^="Edit detected text"][aria-label*="${t}"]`).first();await field('13,80').waitFor({timeout:240000});
  const box=t=>field(t).evaluate(b=>{const z=document.querySelector('.artboard').getBoundingClientRect().width/parseFloat(document.querySelector('.artboard-label span:last-child').textContent);return {x0:parseFloat(b.style.left)/z,y0:parseFloat(b.style.top)/z,x1:(parseFloat(b.style.left)+parseFloat(b.style.width))/z,y1:(parseFloat(b.style.top)+parseFloat(b.style.height))/z};});
  const letters=await box('13,80'),font=await box('9,40');
  // The line's own letters can write 31,80; 6,40 needs a font, chosen explicitly.
  await field('13,80').press('Enter');await page.getByLabel('New text').fill('31,80 €');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByText("Edited with the image's own letters",{exact:false}).last().waitFor({timeout:60000});
  await field('9,40').press('Enter');await page.getByLabel('New text').fill('6,40 €');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByRole('button',{name:'Use a font for this edit'}).click();await page.getByText('Undo restores the original',{exact:false}).last().waitFor({timeout:120000});
  await page.keyboard.press('Escape');await page.locator('.tool-rail').getByRole('button',{name:'Move & select',exact:true}).click();await page.waitForTimeout(800);
  await page.locator('.document-actions .primary').click();
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:120000}),page.locator('.modal .dialog-actions .primary').click()]);
  // Darkest 8% of the ink in each line, on renders at the scan's resolution.
  const core=(bytes,b)=>{const doc=mupdf.Document.openDocument(bytes,'application/pdf'),p=doc.loadPage(0),k=200/72,x=p.toPixmap(mupdf.Matrix.scale(k,k),mupdf.ColorSpace.DeviceRGB,false,true),w=x.getWidth(),px=x.getPixels(),l=[];
   for(let y=Math.floor((b.y0-2)*k);y<Math.ceil((b.y1+2)*k);y++)for(let xx=Math.floor((b.x0-2)*k);xx<Math.ceil((b.x1+2)*k);xx++){const i=(y*w+xx)*3,v=.299*px[i]+.587*px[i+1]+.114*px[i+2];if(v<200)l.push(v);}
   x.destroy();p.destroy();doc.destroy();l.sort((a,c)=>a-c);const c=l.slice(0,Math.max(1,Math.ceil(l.length*.08)));return c.reduce((s,v)=>s+v,0)/c.length;};
  const before=Buffer.from(await pdf.save()),after=await readFile(await d.path());
  for(const [name,b] of [['own letters',letters],['font',font]]){const was=core(before,b),now=core(after,b);assert.ok(Math.abs(now-was)<=3,`${name}: core ink ${was.toFixed(0)} → ${now.toFixed(0)} (it came out 38 and 96)`);}
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('a PDF bundled replacement refuses missing glyphs before changing the source; later styled and grouped text cannot lose glyphs on export',{timeout:600000},async()=>{
 const {default:PDFKit}=await import('pdfkit');
 const bytes=await new Promise(resolve=>{const doc=new PDFKit({size:'A4'}),chunks=[];doc.on('data',c=>chunks.push(c));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.registerFont('L','src/browser/fonts/weights/Roboto-Light.ttf');doc.font('L').fontSize(26).text('Lumina Air',60,128,{lineBreak:false});doc.end();});
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true}),errors=[],downloads=[];page.on('pageerror',e=>errors.push(e.message));page.on('download',d=>downloads.push(d));
  const project=()=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return restoreLocal();});
  const saved=async predicate=>{const until=Date.now()+30000;let p;while(Date.now()<until){p=await project();if(p&&predicate(p))return p;await page.waitForTimeout(200);}assert.fail('the expected project state was not saved');};
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles({name:'invented-light-receipt.pdf',mimeType:'application/pdf',buffer:bytes});
  const field=page.locator('button[aria-label="Edit detected text: Lumina Air"]');await field.waitFor({timeout:120000});
  const original=await saved(p=>!!p.pages[0].source),before={source:original.pages[0].source,sources:original.sources,canvas:original.pages[0].canvas};
  const state=async()=>{const p=await project();return {source:p.pages[0].source,sources:p.sources,canvas:p.pages[0].canvas};};
  await field.press('Enter');await page.getByLabel('New text').fill('Omega Ω');await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').waitFor();
  assert.deepEqual(await state(),before,'default refusal leaves the PDF and layers intact');
  await page.getByRole('button',{name:'New font text box',exact:true}).click();
  await page.locator('.lettering-refusal').getByText(/selected Roboto Light font cannot draw/).waitFor({timeout:60000});
  assert.equal(await page.getByLabel('New text').inputValue(),'Omega Ω');assert.deepEqual(await state(),before,'even explicit replacement keeps the original intact when its selected face lacks a glyph');
  assert.equal(await page.getByLabel('Edit image text with').inputValue(),'letters');
  await page.getByLabel('New text').fill('Borealis Air');await page.getByRole('button',{name:'New font text box',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA',null,{timeout:60000});await page.keyboard.press('Escape');
  const valid=await saved(p=>p.pages[0].canvas.objects.some(o=>o.type?.toLowerCase()==='textbox'&&o.text==='Borealis Air')),validLayer=valid.pages[0].canvas.objects.find(o=>o.type?.toLowerCase()==='textbox');
  assert.equal(validLayer.fontFamily,'Roboto Light');assert.equal(validLayer.fontWeight,'normal');
  // Later edits keep exactly the typed text and the chosen weight; no fallback.
  await page.getByLabel('Text content',{exact:true}).fill('Borealis Ω Air');
  await page.getByRole('dialog',{name:'Something needs your attention'}).getByText(/selected Roboto Light font cannot draw/).waitFor();await page.getByRole('button',{name:'Got it',exact:true}).click();
  const changed=await saved(p=>p.pages[0].canvas.objects.some(o=>o.text==='Borealis Ω Air')),changedLayer=changed.pages[0].canvas.objects.find(o=>o.type?.toLowerCase()==='textbox');
  assert.equal(changedLayer.fontFamily,'Roboto Light');assert.equal(changed.pages[0].source,valid.pages[0].source);
  await page.locator('.document-actions .primary').click();await page.locator('.modal .dialog-actions .primary').click();
  await page.getByRole('dialog',{name:'Something needs your attention'}).getByText(/selected Roboto Light font cannot draw/).waitFor();
  assert.equal(downloads.length,0);assert.deepEqual(await project(),changed,'blocked export keeps text, chosen font and document unchanged');
  await page.getByRole('button',{name:'Got it',exact:true}).click();await page.getByRole('dialog',{name:'Export document'}).getByRole('button',{name:'Close dialog',exact:true}).click();
  // Logical style indices follow graphemes and explicit newlines even when a
  // narrow text box wraps. Test both a capable styled glyph and the converse.
  const styled=await page.evaluate(async()=>{
   const {restoreLocal}=await import('/src/model.ts'),{exportPayload}=await import('/src/project-io.ts');const current=await restoreLocal(),template=current.pages[0].canvas.objects.find(o=>o.type?.toLowerCase()==='textbox');
   const check=async({base,styled,pdfOnGroup})=>{
    const p=structuredClone(current),layer=structuredClone(template);layer.text='e\u0301Ω\nAΩ';layer.width=10;layer.fontFamily=base;layer.styles={0:{1:{fontFamily:styled,fontWeight:600,fontStyle:'italic'}},1:{1:{fontFamily:styled}}};
    const outer={type:'Group',objects:[{type:'Group',objects:[layer]}]};if(pdfOnGroup){outer.pdfOriginalFont=layer.pdfOriginalFont;outer.recognizedKey=layer.recognizedKey;delete layer.pdfOriginalFont;delete layer.recognizedKey;}
    p.pages[0].canvas.objects=[outer];const before=JSON.stringify(p);try{await exportPayload(p);return {blocked:false,unchanged:JSON.stringify(p)===before};}catch(e){return {blocked:true,message:e.message,unchanged:JSON.stringify(p)===before};}
   };
   return {capable:await check({base:'Roboto Light',styled:'Liberation Sans'}),missing:await check({base:'Liberation Sans',styled:'Roboto Light'}),groupOrigin:await check({base:'Liberation Sans',styled:'Roboto Light',pdfOnGroup:true})};
  });
  assert.equal(styled.capable.blocked,false,'a capable font explicitly styled on the Greek glyph is allowed');
  for(const key of ['missing','groupOrigin']){assert.equal(styled[key].blocked,true,key);assert.match(styled[key].message,/Roboto Light font cannot draw/);assert.equal(styled[key].unchanged,true);}
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('OCR edit controls wait for the page reload while keeping input and Cancel available',{timeout:600000},async()=>{
 // Hold the real editor Canvas reload after its first committed letter edit,
 // not the import or OCR. Importing fabric through this Vite module patches
 // the same Canvas prototype used by App, rather than another module copy.
 const moduleId='\0virtual:bide-ocr-reload-gate',moduleUrl='/@id/__x00__virtual:bide-ocr-reload-gate';
 const code=`import {Canvas} from 'fabric';
 export const state={armed:false,waiting:false,finished:false,calls:0};let releaseLoad;
 const original=Canvas.prototype.loadFromJSON;
 Canvas.prototype.loadFromJSON=function(data,...args){
  if(!state.armed||!data?.objects?.some(o=>o.editedText==='1 974,80 €'))return original.call(this,data,...args);
  state.armed=false;state.waiting=true;state.calls++;
  return new Promise((resolve,reject)=>{releaseLoad=async()=>{try{const value=await original.call(this,data,...args);state.waiting=false;state.finished=true;resolve(value);}catch(error){reject(error);throw error;}};});
 };
 export function arm(){state.armed=true;}
 export function release(){if(!releaseLoad)throw new Error('No edited-page reload was held');const run=releaseLoad;releaseLoad=undefined;return run();}`;
 const server=await createServer({logLevel:'error',plugins:[{name:'test-ocr-reload-gate',resolveId(id){if(id==='virtual:bide-ocr-reload-gate')return moduleId;},load(id){if(id===moduleId)return code;}}],server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  const field=text=>page.getByRole('button',{name:`Edit detected text: ${text}`,exact:true});
  const saved=()=>page.evaluate(async()=>{
   const project=await(await import('/src/model.ts')).restoreLocal(),p=project?.pages[0];if(!p)return null;
   const canvasHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(p.canvas)))),n=>n.toString(16).padStart(2,'0')).join('');
   return {source:p.source,canvasHash,edits:p.canvas.objects.filter(o=>o.editedText).map(o=>({text:o.editedText,type:o.type})),fontLayers:p.canvas.objects.filter(o=>/textbox/i.test(o.type??'')).length};
  });
  const waitSaved=async text=>{const until=Date.now()+30000;let value;while(Date.now()<until){value=await saved();if(value?.edits.length===1&&value.edits[0].text===text)return value;await page.waitForTimeout(100);}assert.fail(`the saved page has one edit containing ${text}: ${JSON.stringify(value)}`);};
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles('tests/fixtures/scanned-quote.pdf');
  await field('1 947,80 €').waitFor({timeout:240000});
  await page.waitForFunction(()=>{const text=document.querySelector('.text-detection-bar > span')?.textContent||'';return text.includes('AI OCR')&&!text.includes('…');},null,{timeout:240000});
  await page.evaluate(async url=>{window.__ocrReloadGate=await import(url);window.__ocrReloadGate.arm();},moduleUrl);
  await field('1 947,80 €').press('Enter');await page.getByLabel('New text').fill('1 974,80 €');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.waitForFunction(()=>window.__ocrReloadGate.state.waiting,null,{timeout:60000});
  await page.getByRole('dialog',{name:'Edit image text'}).waitFor({state:'hidden',timeout:60000});const first=await waitSaved('1 974,80 €');
  await field('1 974,80 €').press('Enter');let input=page.getByLabel('New text');await input.fill('1 999,80 €');
  const apply=page.getByRole('button',{name:'Apply',exact:true}),cancel=page.getByRole('button',{name:'Cancel',exact:true});
  assert.equal(await apply.isDisabled(),true,'Apply cannot silently discard an edit while the canvas is opening');assert.equal(await cancel.isEnabled(),true,'Cancel remains available during page opening');
  await input.press('Enter');assert.equal(await input.inputValue(),'1 999,80 €','Enter keeps the typed value');assert.deepEqual(await saved(),first,'Enter cannot change the pending page');
  await cancel.click();assert.equal(await page.getByRole('dialog',{name:'Edit image text'}).count(),0);assert.deepEqual(await saved(),first,'Cancel leaves the committed page unchanged');
  await field('1 974,80 €').press('Enter');input=page.getByLabel('New text');await input.fill('1 999,80 €');assert.equal(await apply.isDisabled(),true);
  await page.evaluate(()=>window.__ocrReloadGate.release());await page.waitForFunction(()=>window.__ocrReloadGate.state.finished);
  await apply.waitFor();await page.waitForFunction(()=>!document.querySelector('[role=dialog][aria-label="Edit image text"] .dialog-actions .primary')?.disabled);
  assert.equal(await input.inputValue(),'1 999,80 €','finishing the reload preserves the input');assert.deepEqual(await saved(),first,'opening the page does not submit or queue the typed edit');
  await apply.click();await page.getByRole('dialog',{name:'Edit image text'}).waitFor({state:'hidden',timeout:60000});const latest=await waitSaved('1 999,80 €');
  assert.equal(latest.source,first.source);assert.equal(latest.fontLayers,0,'the explicit Apply reuses original letters');assert.equal(await page.getByLabel('Edit image text with').inputValue(),'letters');
  assert.equal(await page.evaluate(()=>window.__ocrReloadGate.state.calls),1,'only the first edited-page reload was held');assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('Undo requested while the edited page reloads is applied once the canvas is ready',{timeout:600000},async()=>{
 // Hold the second real edited-page reload so an enabled Undo is deliberately
 // clicked during opening. Autosave and elapsed time cannot release this gate.
 const moduleId='\0virtual:bide-undo-reload-gate',moduleUrl='/@id/__x00__virtual:bide-undo-reload-gate';
 const code=`import {Canvas} from 'fabric';
 export const state={armed:false,waiting:false,finished:false,calls:0};let releaseLoad;
 const original=Canvas.prototype.loadFromJSON;
 Canvas.prototype.loadFromJSON=function(data,...args){
  if(!state.armed||!data?.objects?.some(o=>o.editedText==='1 999,80 €'))return original.call(this,data,...args);
  state.armed=false;state.waiting=true;state.calls++;
  return new Promise((resolve,reject)=>{releaseLoad=async()=>{try{const value=await original.call(this,data,...args);state.waiting=false;state.finished=true;resolve(value);}catch(error){reject(error);throw error;}};});
 };
 export function arm(){state.armed=true;}
 export function release(){if(!releaseLoad)throw new Error('No edited-page reload was held');const run=releaseLoad;releaseLoad=undefined;return run();}`;
 const server=await createServer({logLevel:'error',plugins:[{name:'test-undo-reload-gate',resolveId(id){if(id==='virtual:bide-undo-reload-gate')return moduleId;},load(id){if(id===moduleId)return code;}}],server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  const field=text=>page.getByRole('button',{name:`Edit detected text: ${text}`,exact:true});
  const saved=()=>page.evaluate(async()=>{const project=await(await import('/src/model.ts')).restoreLocal(),p=project?.pages[0];return p?{source:p.source,edits:p.canvas.objects.filter(o=>o.editedText).map(o=>o.editedText),fontLayers:p.canvas.objects.filter(o=>/textbox/i.test(o.type??'')).length}:null;});
  const waitSaved=async text=>{const deadline=Date.now()+30000;let value;while(Date.now()<deadline){value=await saved();if(value?.edits.length===1&&value.edits[0]===text)return value;await page.waitForTimeout(100);}assert.fail(`the saved page contains exactly ${text}: ${JSON.stringify(value)}`);};
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles('tests/fixtures/scanned-quote.pdf');
  await field('1 947,80 €').waitFor({timeout:240000});
  await page.waitForFunction(()=>{const text=document.querySelector('.text-detection-bar > span')?.textContent||'';return text.includes('AI OCR')&&!text.includes('…');},null,{timeout:240000});
  await editField(page,'1 947,80','1 974,80 €');const first=await waitSaved('1 974,80 €');
  await page.evaluate(async url=>{window.__undoReloadGate=await import(url);window.__undoReloadGate.arm();},moduleUrl);
  await editField(page,'1 974,80','1 999,80 €');await page.waitForFunction(()=>window.__undoReloadGate.state.waiting,null,{timeout:60000});
  const latest=await waitSaved('1 999,80 €');assert.equal(latest.source,first.source);
  const undo=page.getByRole('button',{name:'Undo (Ctrl Z)',exact:true});assert.equal(await undo.isEnabled(),true,'Undo accepts the user request while the page opens');
  await undo.click();assert.equal(await page.evaluate(()=>window.__undoReloadGate.state.waiting),true,'the requested Undo does not release the controlled reload');
  assert.deepEqual(await saved(),latest,'Undo waits until the current canvas finishes opening');
  await page.evaluate(()=>window.__undoReloadGate.release());await page.waitForFunction(()=>window.__undoReloadGate.state.finished);
  await field('1 974,80 €').waitFor({timeout:120000});
  assert.equal(await field('1 999,80 €').count(),0,'the queued Undo restores the previous reading');
  const restored=await waitSaved('1 974,80 €');assert.equal(restored.source,first.source);assert.equal(restored.fontLayers,0,'Undo retains original-letter editing');
  await page.getByRole('button',{name:'Redo (Ctrl Shift Z)',exact:true}).click();await field('1 999,80 €').waitFor({timeout:120000});
  await undo.click();await field('1 974,80 €').waitFor({timeout:120000});
  assert.equal(await page.evaluate(()=>window.__undoReloadGate.state.calls),1,'exactly one edited-page reload was held');assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
