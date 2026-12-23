// End-to-end: import a raster image, let local OCR detect its text, replace one
// region and check that an editable text layer and a background patch appear.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import * as mupdf from 'mupdf';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
// OCR options sit in the "OCR settings" dropdown; open it before using one.
const ocrSetting=async(page,label)=>{await page.locator('.ocr-settings').waitFor({state:'attached',timeout:120000});await page.evaluate(()=>{const d=document.querySelector('.ocr-settings');if(d)d.open=true;});return page.getByLabel(label);};

function fixture(){
 const doc=new mupdf.PDFDocument(),font=new mupdf.Font('Helvetica'),ref=doc.addSimpleFont(font);
 const obj=doc.addPage([0,0,420,200],0,{Font:{F:ref}},'1 1 1 rg 0 0 420 200 re f 0.1 0.1 0.1 rg BT /F 22 Tf 30 140 Td (Quarterly report) Tj ET 0.1 0.3 0.7 rg BT /F 14 Tf 30 80 Td (Revenue grew strongly) Tj ET');
 doc.insertPage(-1,obj);const page=doc.loadPage(0),pix=page.toPixmap(mupdf.Matrix.scale(2,2),mupdf.ColorSpace.DeviceRGB,false,true),png=Buffer.from(pix.asPNG());
 pix.destroy();page.destroy();obj.destroy();ref.destroy();font.destroy();doc.destroy();return png;
}

// Record every status-bar text from page load: scans can finish between polls.
const recordStatuses=page=>page.addInitScript(()=>{window.__statuses=[];new MutationObserver(()=>{const t=document.querySelector('.text-detection-bar span')?.textContent;if(t&&window.__statuses.at(-1)!==t)window.__statuses.push(t);}).observe(document,{subtree:true,childList:true,characterData:true});});
const sawStatus=(page,pattern)=>page.waitForFunction(source=>window.__statuses.some(t=>new RegExp(source).test(t)),pattern.source,{timeout:120000}).catch(async e=>{throw new Error(e.message+' statuses: '+JSON.stringify(await page.evaluate(()=>window.__statuses)));});

test('OCR text on an imported image becomes an editable layer',{timeout:240000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bide-e2e-')),image=join(dir,'scan.png');await writeFile(image,fixture());
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await recordStatuses(page);
  await page.goto(server.resolvedUrls.local[0]+'app/');
  await page.locator('input[type=file][accept*=".psd"]').setInputFiles(image);
  await sawStatus(page,/Recognizing text( \(AI\))?… \d+%/);
  const region=page.locator('button[aria-label^="Edit detected text: Quarterly"]');
  await region.waitFor({timeout:180000});
  assert.ok(await page.locator('button[aria-label^="Edit detected text: Revenue"]').count(),'second line detected');
  await page.waitForFunction(()=>/closest font: /.test(document.querySelector('.text-detection-bar')?.textContent||''),null,{timeout:60000});
  assert.equal(await (await ocrSetting(page,'OCR replacement font')).inputValue(),'Liberation Sans','Helvetica scan suggests its metric twin');
  // The thorough sparse-text pass belongs to the standard (Tesseract) engine.
  await (await ocrSetting(page,'OCR engine')).selectOption('tesseract');
  await (await ocrSetting(page,'OCR scan depth')).selectOption('thorough');
  await sawStatus(page,/Thorough pass… \d+%/);
  await region.waitFor({timeout:120000});
  assert.equal(await page.locator('button[aria-label^="Edit detected text: Quarterly"]').count(),1,'second pass adds no duplicates');
  await (await ocrSetting(page,'Text replacement background')).selectOption('sampled');
  // This test covers replacement with editable font text.
  await (await ocrSetting(page,'Edit image text with')).selectOption('font');
  await region.click();
  await page.getByText('OCR text is editable',{exact:false}).waitFor({timeout:30000});
  await page.locator('button[aria-label^="Edit detected text: Quarterly"]').waitFor({state:'detached'});
  const layers=await page.locator('body').innerText();
  assert.match(layers,/Text background patch/);assert.match(layers,/Quarterly report/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('enabling German re-scans with the German model',{timeout:240000},async()=>{
 const doc=new mupdf.PDFDocument(),font=new mupdf.Font('Helvetica'),ref=doc.addSimpleFont(font,'Latin');
 const obj=doc.addPage([0,0,460,120],0,{Font:{F:ref}},'1 1 1 rg 0 0 460 120 re f 0.1 0.1 0.1 rg BT /F 20 Tf 20 70 Td (Gr\\366\\337ere \\334bungen f\\374r Stra\\337enbahnen) Tj ET');
 doc.insertPage(-1,obj);const pix=doc.loadPage(0).toPixmap(mupdf.Matrix.scale(2,2),mupdf.ColorSpace.DeviceRGB,false,true);
 const dir=await mkdtemp(join(tmpdir(),'bide-e2e-')),image=join(dir,'german.png');await writeFile(image,Buffer.from(pix.asPNG()));
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');
  await page.locator('input[type=file][accept*=".psd"]').setInputFiles(image);
  // Tesseract's language models are what this test exercises (AI OCR covers Latin languages at once).
  await (await ocrSetting(page,'OCR engine')).selectOption('tesseract');
  await page.waitForFunction(()=>/English \+ Français · /.test(document.querySelector('.text-detection-bar span')?.textContent||''),null,{timeout:180000});
  await page.locator('button[aria-label^="Edit detected text: Gr"]').waitFor({timeout:180000});
  assert.equal(await page.locator('button[aria-label*="Straßenbahnen"]').count(),0,'English + French misreads ß');
  await (await ocrSetting(page,'OCR languages')).click();await page.getByLabel('OCR language Deutsch').check();
  await page.locator('button[aria-label*="Größere Übungen für Straßenbahnen"]').waitFor({timeout:180000});
  assert.match(await page.locator('.text-detection-bar').innerText(),/English \+ Français \+ Deutsch/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('a bold label and a regular value on one line keep their own weights',{timeout:240000},async()=>{
 const doc=new mupdf.PDFDocument(),regular=doc.addSimpleFont(new mupdf.Font('Helvetica'),'Latin'),bold=doc.addSimpleFont(new mupdf.Font('Helvetica-Bold'),'Latin');
 const obj=doc.addPage([0,0,420,80],0,{Font:{R:regular,B:bold}},'1 1 1 rg 0 0 420 80 re f 0.1 0.1 0.1 rg BT /B 18 Tf 20 35 Td (Nom du client:) Tj /R 18 Tf ( Dalil REDOUANE) Tj ET');
 doc.insertPage(-1,obj);const pix=doc.loadPage(0).toPixmap(mupdf.Matrix.scale(2,2),mupdf.ColorSpace.DeviceRGB,false,true);
 const dir=await mkdtemp(join(tmpdir(),'bide-e2e-')),image=join(dir,'mixed.png');await writeFile(image,Buffer.from(pix.asPNG()));
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');
  await page.locator('input[type=file][accept*=".psd"]').setInputFiles(image);
  const region=page.locator('button[aria-label^="Edit detected text: Nom du client: Dalil"]');await region.waitFor({timeout:180000});
  await (await ocrSetting(page,'Edit image text with')).selectOption('font');
  // The confirmation toast is brief; the saved text layer below is the real check.
  // Appearance fitting can hold the main thread longer than Playwright's
  // default action timeout on a CPU-only runner. Keep its normal action wait.
  await region.click({timeout:120000});
  // Read the saved text layer and the weight of every character.
  const read=()=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');const o=(await restoreLocal())?.pages[0].canvas.objects.find(o=>o.recognizedKey?.startsWith('ocr:'));if(!o)return null;
   const at=i=>{const s=o.styles;if(Array.isArray(s)){for(const r of s)if(i>=r.start&&i<r.end&&r.style?.fontWeight)return r.style.fontWeight;return o.fontWeight;}return s?.[0]?.[i]?.fontWeight??o.fontWeight;};
   return {text:o.text,weights:Array.from(o.text).map((_,i)=>at(i)==='bold'?'B':'r').join('')};});
  let weights=null;for(let i=0;i<60&&!weights;i++){weights=await read();if(!weights)await page.waitForTimeout(500);}
  assert.ok(weights,'the matched editable text layer was saved');
  assert.equal(weights.text,'Nom du client: Dalil REDOUANE');
  assert.match(weights.weights,/^B{14}.r{14}$/,'label bold, value regular: '+weights.weights);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('editing image text reuses the original letters; find & replace fixes every line',{timeout:300000},async()=>{
 // A made-up booking card with a misspelt name on two lines.
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const shot=await browser.newPage({viewport:{width:460,height:130},deviceScaleFactor:1});
  await shot.setContent('<body style="margin:0;padding:12px;font:15px/1.45 sans-serif;color:#1c1c1e;background:#fafafa"><b>Nom du client:</b> Jeaan MARTIN / pour 2 adultes<br><b>Repas:</b> Les repas ne sont pas compris.<br>Titulaire: Jeaan MARTIN, Lyon</body>');
  const image=join(await mkdtemp(join(tmpdir(),'bide-e2e-')),'card.png');await shot.screenshot({path:image});await shot.close();
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const layers=async()=>{await page.waitForTimeout(1500);return page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas.objects.map(o=>({name:o.name,type:o.type,left:o.left,width:o.width}));});};
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles(image);
  await page.waitForFunction(()=>/OCR regions/.test(document.querySelector('.text-detection-bar span')?.textContent||''),null,{timeout:180000});
  // Bulk font conversion also requires the explicit New font choice.
  assert.equal(await (await ocrSetting(page,'Edit image text with')).inputValue(),'letters');
  const beforeBulk=await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas;});
  await page.getByRole('button',{name:'Convert all to font text',exact:true}).click();
  await page.getByRole('dialog',{name:'Something needs your attention'}).getByText(/Convert all creates new font text/).waitFor();
  assert.deepEqual(await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas;}),beforeBulk,'refused bulk conversion leaves the original canvas unchanged');
  await page.getByRole('button',{name:'Got it',exact:true}).click();
  // Click a line: edit in the dialog; the result is a pixel patch, not font text.
  await page.locator('.detected-text-overlay button[aria-label*="Nom du client"]').press('Enter');
  const input=page.getByLabel('New text');await input.fill((await input.inputValue()).replace('Jeaan','Jean'));await page.getByRole('button',{name:'Apply',exact:true}).click();
  // (A letter edit first matches the line's face to place its letters: about two seconds.)
  await page.getByText("Edited with the image's own letters",{exact:false}).last().waitFor({timeout:60000});
  let saved=await layers();
  assert.ok(saved.some(l=>/^Edited text: Nom du client: Jean MARTIN/.test(l.name)),'letters patch: '+saved.map(l=>l.name).join(', '));
  assert.ok(!saved.some(l=>l.type==='Textbox'||l.type==='textbox'),'no font text was needed');
  // Find & replace fixes the remaining line in one step.
  await page.locator('.text-detection-bar').getByRole('button',{name:'Find & replace'}).click();await page.getByLabel('Find text').fill('Jeaan');await page.getByLabel('Replace with').fill('Jean');
  assert.match(await page.locator('[aria-live=polite]').innerText(),/^1 detected line contains/);
  await page.getByRole('button',{name:'Replace all'}).click();await page.getByText('Replaced in',{exact:false}).last().waitFor({timeout:60000});saved=await layers();
  assert.ok(saved.some(l=>/^Edited text: Titulaire: Jean MARTIN/.test(l.name)),'find & replace patch');
  // A character no font here can draw changes nothing.
  const original=await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas;});
  await page.locator('.detected-text-overlay button[aria-label*="Repas"]').press('Enter');
  const requested='Repas: Les repas ne sont pas compris (漢).',repas=page.getByLabel('New text');await repas.fill(requested);await page.getByRole('button',{name:'Apply',exact:true}).click();
  // The refusal stays in the edit dialog and names what the line lacks.
  const refusal=page.locator('.lettering-refusal');await refusal.waitFor({timeout:60000});
  assert.match(await refusal.innerText(),/Cannot keep the original lettering: .*“漢”.*does not appear in this line|Cannot keep the original lettering: the characters .*“漢”/);
  assert.deepEqual(await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas;}),original,'refused edit leaves every original layer unchanged');
  assert.equal(await repas.inputValue(),requested,'the refused edit retains the typed text');
  assert.ok(await page.getByRole('button',{name:'Use a font for this edit'}).isVisible(),'a font is offered as an explicit choice');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  // An explicit New font choice permits editable font text and appearance fitting.
  await (await ocrSetting(page,'Edit image text with')).selectOption('font');
  await page.locator('.detected-text-overlay button[aria-label*="Repas"]').click({timeout:120000});
  await page.getByLabel('Text content').waitFor({timeout:120000});
  const readText=value=>page.evaluate(async value=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal())?.pages[0].canvas.objects.find(o=>o.text===value);},value);
  const waitText=async value=>{for(let i=0;i<60;i++){const text=await readText(value);if(text)return text;await page.waitForTimeout(100);}assert.fail('the edited text was not saved: '+value);};
  const downloadPng=async()=>{
   await page.locator('.document-actions .primary').click();assert.equal(await page.locator('.modal select').first().inputValue(),'image');
   const [file]=await Promise.all([page.waitForEvent('download',{timeout:60000}),page.locator('.modal .dialog-actions .primary').click()]);const bytes=await readFile(await file.path());await file.delete();return bytes;
  };
  const decodePng=bytes=>{const image=new mupdf.Image(bytes),pix=image.toPixmap();try{return {width:pix.getWidth(),height:pix.getHeight(),components:pix.getNumberOfComponents(),data:new Uint8Array(pix.getPixels())};}finally{pix.destroy();image.destroy();}};
  const initialText=await waitText(await page.getByLabel('Text content').inputValue()),beforeTyping=decodePng(await downloadPng());
  await page.getByLabel('Text content').fill(requested);
  const fontText=l=>/Repas/.test(l.name)&&(l.type==='Textbox'||l.type==='textbox');
  for(let i=0;i<40&&!(saved=await layers()).some(fontText);i++);
  assert.ok(saved.some(fontText),'explicit font choice creates editable text');
  const edited=await page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas.objects.find(o=>o.text?.startsWith('Repas'));});
  assert.equal(edited.text,requested,'explicit font text accepts the requested new characters');
  const sameFace=text=>{for(const key of ['fontFamily','fontSize','fontWeight','fontStyle','charSpacing','textSoftness'])assert.deepEqual(text[key],initialText[key],'editing keeps '+key);};
  sameFace(edited);
  assert.ok(edited.height<=initialText.height+.01,'a longer OCR field stays on its original single line');
  assert.ok(edited.width>initialText.width,'the OCR text box grows to fit the longer value');
  const afterTyping=decodePng(await downloadPng());
  assert.deepEqual([afterTyping.width,afterTyping.height,afterTyping.components],[beforeTyping.width,beforeTyping.height,beforeTyping.components]);
  let spill=0,inside=0;for(let y=0;y<afterTyping.height;y++)for(let x=0;x<afterTyping.width;x++){
   const offset=(y*afterTyping.width+x)*afterTyping.components;let changed=false;for(let k=0;k<afterTyping.components;k++)changed||=beforeTyping.data[offset+k]!==afterTyping.data[offset+k];
   if(changed){if(y<Math.floor(initialText.top-3)||y>=Math.ceil(initialText.top+initialText.height+3))spill++;else inside++;}
  }
  assert.ok(inside>0,'the downloaded PNG contains the changed field');assert.equal(spill,0,'the downloaded text never spills onto a neighbouring line');
  // Editing directly on the canvas uses the same one-line field contract.
  const board=await page.locator('.artboard').boundingBox(),scale=board.width/beforeTyping.width;
  await page.mouse.dblclick(board.x+(edited.left+20)*scale,board.y+(edited.top+edited.height/2)*scale);
  await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA'&&document.activeElement.getAttribute('aria-label')!=='Text content');
  const inline=requested+' More.';await page.keyboard.press('Control+a');await page.keyboard.insertText(inline);await page.keyboard.press('Escape');
  const typed=await waitText(inline);sameFace(typed);assert.ok(typed.height<=initialText.height+.01,'inline OCR typing stays on one line');assert.ok(typed.width>edited.width,'inline typing widens the field');
  // An explicit line break is preserved, and ordinary design boxes still wrap.
  const multiline=requested+'\nAdded line';await page.getByLabel('Text content').fill(multiline);const broken=await waitText(multiline);
  assert.ok(broken.height>initialText.height*1.5,`an explicit newline creates a second line (${JSON.stringify([initialText,typed,broken].map(o=>({text:o.text,height:o.height,width:o.width,size:o.fontSize,line:o.lineHeight,family:o.fontFamily,scaleY:o.scaleY})))})`);assert.equal(broken.width,typed.width,'explicit newlines do not trigger one-line fitting');
  await page.keyboard.press('Control+k');await page.keyboard.type('Add text box');await page.keyboard.press('Enter');await page.getByLabel('Text content').waitFor();
  const manualBefore=await waitText('Your text'),manual='An ordinary manual text box keeps its chosen width and wraps this longer sentence onto several lines.';
  await page.getByLabel('Text content').fill(manual);const manualAfter=await waitText(manual);
  assert.equal(manualAfter.recognizedKey,undefined);assert.equal(manualAfter.width,manualBefore.width,'manual text boxes keep their chosen width');assert.ok(manualAfter.height>manualBefore.height,'manual text still wraps');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
