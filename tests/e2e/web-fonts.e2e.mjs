// Hosted font matching uses real pinned font files. Failed/stalled requests
// below are negative controls; successful requests always fetch their real bytes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
import * as mupdf from 'mupdf';
import {fieldScore,verdict} from '../edit-bench/score.mjs';

const familyName='Be Vietnam Pro';
const launch=()=>({executablePath:process.env.CHROMIUM_PATH||undefined,
 ...(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}}:{}),
 args:['--proxy-bypass-list=127.0.0.1;localhost']});
const hosted=()=>createServer({mode:'demo',logLevel:'error',server:{port:0,host:'127.0.0.1',hmr:false,watch:null}});
const saved=page=>page.evaluate(async()=>(await import('/src/model.ts')).restoreLocal());
async function savedText(page,text){const until=Date.now()+30000;let state;while(Date.now()<until){state=await saved(page);const object=state?.pages?.[0]?.canvas?.objects?.find(o=>/textbox/i.test(o.type??'')&&o.text===text);if(object)return object;await page.waitForTimeout(100);}assert.fail('The actual font edit was not saved: '+text);}
async function pngDownload(page){
 await page.locator('.document-actions .primary').click();assert.equal(await page.getByRole('dialog',{name:'Export document',exact:true}).locator('select').first().inputValue(),'image');
 const [file]=await Promise.all([page.waitForEvent('download',{timeout:60000}),page.getByRole('dialog',{name:'Export document',exact:true}).locator('.dialog-actions .primary').click()]);
 const bytes=await readFile(await file.path());await file.delete();assert.match(file.suggestedFilename(),/\.png$/);return bytes;
}
function rgba(bytes){const image=new mupdf.Image(bytes),pix=image.toPixmap();try{const source=pix.getPixels(),n=pix.getNumberOfComponents(),data=new Uint8Array(pix.getWidth()*pix.getHeight()*4);for(let i=0,j=0;i<source.length;i+=n,j+=4){data[j]=source[i];data[j+1]=source[i+1];data[j+2]=source[i+2];data[j+3]=n===4?source[i+3]:255;}return {w:pix.getWidth(),h:pix.getHeight(),data};}finally{pix.destroy();image.destroy();}}
async function poster(browser,bytes,text='Order 4417 ready'){
 const page=await browser.newPage();try{return await page.evaluate(async({font,text})=>{
  const bytes=Uint8Array.from(atob(font),c=>c.charCodeAt(0)),face=await new FontFace('Independent poster fixture',bytes.buffer).load();document.fonts.add(face);
  const c=document.createElement('canvas');c.width=800;c.height=220;const g=c.getContext('2d');g.fillStyle='#f5f7fb';g.fillRect(0,0,800,220);g.fillStyle='#263644';g.font='32px "Independent poster fixture"';g.fillText(text,60,90);const m=g.measureText(text),box={x:60-m.actualBoundingBoxLeft,y:90-m.actualBoundingBoxAscent,w:m.actualBoundingBoxLeft+m.actualBoundingBoxRight,h:m.actualBoundingBoxAscent+m.actualBoundingBoxDescent};g.font='24px "Independent poster fixture"';g.fillText('Keep this line unchanged',60,166);return {png:c.toDataURL('image/png').split(',')[1],box};
 },{font:bytes.toString('base64'),text});}finally{await page.close();}}
const registry=page=>page.evaluate(async()=>(await import('/src/extra-fonts.ts')).extraFonts('web'));
const fontFiles=page=>page.evaluate(async()=>{const databases=await indexedDB.databases();if(!databases.some(db=>db.name==='bide-fonts'))return [];return new Promise((resolve,reject)=>{const request=indexedDB.open('bide-fonts',1);request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('files')){db.close();resolve([]);return;}const records=db.transaction('files').objectStore('files').getAll();records.onerror=()=>{db.close();reject(records.error);};records.onsuccess=()=>{db.close();resolve(records.result.map(({family,origin,style,sha256})=>({family,origin,style,sha256})));};};});});
async function indexOnPage(page){return page.evaluate(async()=>{const api=await import('/src/web-fonts.ts');if(!api.WEB_FONTS)throw new Error('Hosted builds must enable open font matching');const index=await api.fontIndex();if(!index)throw new Error('The actual hosted font index was not served');return {revision:index.revision,families:index.families,rows:index.rows,cell:index.cell,bytes:index.bin.length,chars:index.chars};});}
function unchangedOutside(original,edited,box){assert.deepEqual([edited.w,edited.h],[original.w,original.h]);let outside=0;for(let y=0;y<original.h;y++)for(let x=0;x<original.w;x++){if(x>=box.x-8&&x<box.x+box.w+8&&y>=box.y-8&&y<box.y+box.h+8)continue;const i=(y*original.w+x)*4;if([0,1,2,3].some(k=>original.data[i+k]!==edited.data[i+k]))outside++;}assert.equal(outside,0,'the open-font edit changes no pixel outside its line');}

// The letters-first edit: only the letters the line lacks are drawn, in the matched face. Undone afterwards,
// then the line is set whole in that face (the explicit New font mode) for the export and restore checks.
async function wholeLineInFont(page,line,wanted,family){
 let mixed;for(let i=0;i<300&&!mixed;i++){mixed=await page.evaluate(async text=>(await (await import('/src/model.ts')).restoreLocal())?.pages[0].canvas.objects.find(o=>o.editedText===text),wanted);if(!mixed)await page.waitForTimeout(100);}
 assert.ok(mixed,'the edit was saved');assert.equal(mixed.drawnFace?.family,family,'the missing letters are drawn in the matched, genuinely unbundled face');
 assert.equal(await page.getByLabel('Edit image text with').inputValue(),'letters','consent applies only to this edit');
 await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();await line.waitFor({timeout:60000});
 const mode=async value=>{await page.evaluate(()=>{document.querySelector('.ocr-settings').open=true;});await page.getByLabel('Edit image text with').selectOption(value);await page.evaluate(()=>{document.querySelector('.ocr-settings').open=false;});};
 await mode('font');await line.press('Enter');
 await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA',null,{timeout:120000});await page.keyboard.press('Control+A');await page.keyboard.insertText(wanted);await page.keyboard.press('Escape');
 await mode('letters');
}
test('hosted matching downloads the indexed face cold, exports its appearance and restores it without another font transfer',{timeout:900000},async()=>{
 const bytes=await readFile('tests/fixtures/fonts/BeVietnamPro-Bold.ttf'),server=await hosted();await server.listen();const browser=await chromium.launch(launch());
 try{
  const original=await poster(browser,bytes),wanted='Order 4481 ready',reference=await poster(browser,bytes,wanted),page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true}),errors=[],transfers=[],pending=[];page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{if(!/\.(ttf|otf|woff2?)(?:\?|$)/i.test(response.url())||new URL(response.url()).origin===new URL(server.resolvedUrls.local[0]).origin)return;pending.push((async()=>{const data=await response.body();transfers.push({url:response.url(),status:response.status(),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});})());});
  await page.goto(server.resolvedUrls.local[0]+'app/');const index=await indexOnPage(page),family=index.families.find(f=>f.family===familyName);assert.ok(family,'the independent poster face is actually represented by the shipped index');assert.equal(index.bytes,index.rows*index.chars.length*index.cell);
  await page.locator('input[type=file][accept*=".psd"]').setInputFiles({name:'open-font-poster.png',mimeType:'image/png',buffer:Buffer.from(original.png,'base64')});
  const target=page.getByRole('button',{name:'Edit detected text: Order 4417 ready',exact:true});await target.waitFor({timeout:240000});assert.equal(await page.getByLabel('Edit image text with').inputValue(),'letters');
  assert.equal(transfers.length,0,'opening a scan in original-letter mode does not download replacement faces');
  const before=(await saved(page)).pages[0].canvas;await target.press('Enter');await page.getByLabel('New text').fill(wanted);await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').waitFor({timeout:60000});assert.deepEqual((await saved(page)).pages[0].canvas,before);
  await page.getByRole('button',{name:'Use a font for this edit',exact:true}).click();await wholeLineInFont(page,target,wanted,familyName);const object=await savedText(page,wanted);assert.equal(object.fontFamily,familyName,'the actual automatic shortlist selects the unbundled reference face');assert.match(String(object.fontWeight),/^(bold|700)$/,'the open face retains the source stroke weight');
  assert.equal(await page.getByLabel('Edit image text with').inputValue(),'letters');const requirement=object.extraFontRequired?.find(r=>r.family===familyName);assert.equal(requirement?.origin,'web');assert.ok(requirement.faces.every(face=>face.source.revision===index.revision&&face.source.sha256===face.sha256));
  await Promise.all(pending);for(const face of family.faces){const info=family.files[face.file],suffix=`/${index.revision}/${family.licence}/${family.slug}/${encodeURIComponent(face.file)}`,received=transfers.find(r=>r.url.endsWith(suffix));assert.ok(received,'a real pinned network response supplied '+face.file);assert.equal(received.status,200);assert.equal(received.bytes,info.bytes);assert.equal(received.sha256,info.sha256);}
  const output=rgba(await pngDownload(page)),source=rgba(Buffer.from(original.png,'base64')),expected=rgba(Buffer.from(reference.png,'base64')),box={x:Math.min(original.box.x,reference.box.x),y:Math.min(original.box.y,reference.box.y),w:Math.max(original.box.x+original.box.w,reference.box.x+reference.box.w)-Math.min(original.box.x,reference.box.x),h:Math.max(original.box.y+original.box.h,reference.box.y+reference.box.h)-Math.min(original.box.y,reference.box.y)};
  unchangedOutside(source,output,box);const score=fieldScore(output,expected,box,96);assert.ok(['mismatch','mass','core','sharp'].every(k=>Number.isFinite(score[k]))&&score.shift.every(Number.isFinite));assert.deepEqual(verdict(score,96),[],'the actual downloaded face preserves the independent font/weight/sharpness reference: '+JSON.stringify(score));
  const stored=(await fontFiles(page)).filter(f=>f.family===familyName);assert.equal(stored.length,family.faces.length,'all required faces are stored with their source identities');assert.ok(stored.every(f=>f.origin==='web'));
  const transferCount=transfers.length;await page.reload();await page.waitForFunction(async()=>{const {extraFonts}=await import('/src/extra-fonts.ts');return extraFonts('web').some(f=>f.family==='Be Vietnam Pro');},null,{timeout:60000});
  assert.deepEqual(rgba(await pngDownload(page)),output,'reopening the saved page retains every rendered pixel');await Promise.all(pending);assert.equal(transfers.length,transferCount,'restored font bytes are local, so reopening needs no additional font request');
  // A later user file of the same name cannot replace this document's web face.
  const alien=await readFile('src/browser/fonts/library/manrope-Regular.ttf');await page.locator('.menubar').getByRole('button',{name:'File',exact:true}).click();const chooser=page.waitForEvent('filechooser');await page.locator('.dropdown').getByRole('button',{name:'Add font files',exact:true}).click();await(await chooser).setFiles({name:'BeVietnamPro-Regular.ttf',mimeType:'font/ttf',buffer:alien});await page.getByText('Be Vietnam Pro (yours) added',{exact:false}).waitFor({timeout:30000});
  assert.deepEqual(rgba(await pngDownload(page)),output,'adding the colliding private face does not change the saved open-font text');assert.equal((await registry(page)).find(f=>f.family===familyName)?.origin,'web');assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('a failed bold face or valid font with the wrong SHA leaves no partial web family, and a real retry loads both faces',{timeout:300000},async()=>{
 const regular=await readFile('tests/fixtures/fonts/BeVietnamPro-Regular.ttf'),server=await hosted();await server.listen();const browser=await chromium.launch(launch());
 try{const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(server.resolvedUrls.local[0]+'app/');await indexOnPage(page);
  const failed=await page.evaluate(async familyName=>{const api=await import('/src/web-fonts.ts'),index=await api.fontIndex(),family=index.families.find(f=>f.family===familyName),bold=family.faces.find(f=>f.style==='Bold');let requests=0;const ok=await api.loadWebFont(index,family,async(url,options)=>{requests++;return String(url).endsWith(encodeURIComponent(bold.file))?new Response('',{status:503}):fetch(url,options);});return {ok,requests,registered:(await import('/src/extra-fonts.ts')).extraFonts('web'),faces:[...document.fonts].filter(f=>f.family.replace(/["']/g,'')===familyName).length};},familyName);
  assert.equal(failed.ok,false);assert.ok(failed.requests>=2,'regular was genuinely downloaded before bold failed');assert.ok(!failed.registered.some(f=>f.family===familyName));assert.equal(failed.faces,0,'a partial regular face cannot alter canvas rendering');assert.equal((await fontFiles(page)).filter(f=>f.family===familyName).length,0,'a partial family is not persisted');
  const corrupt=await page.evaluate(async({familyName,regular})=>{const api=await import('/src/web-fonts.ts'),index=await api.fontIndex(),family=index.families.find(f=>f.family===familyName),bold=family.faces.find(f=>f.style==='Bold'),info=family.files[bold.file],source=Uint8Array.from(atob(regular),c=>c.charCodeAt(0));if(source.length>info.bytes)throw new Error('The valid-font SHA control needs trailing padding');const other=new Uint8Array(info.bytes);other.set(source);await new FontFace('Valid integrity negative control',other.buffer).load();const ok=await api.loadWebFont(index,family,(url,options)=>String(url).endsWith(encodeURIComponent(bold.file))?Promise.resolve(new Response(other,{headers:{'Content-Type':'font/ttf'}})):fetch(url,options));return {ok,actualBytes:other.length,expectedBytes:info.bytes,registered:(await import('/src/extra-fonts.ts')).extraFonts('web')};},{familyName,regular:regular.toString('base64')});
  assert.equal(corrupt.actualBytes,corrupt.expectedBytes,'the integrity control has the declared length and is a browser-readable font');assert.equal(corrupt.ok,false,'SHA validation rejects the different, valid font');assert.ok(!corrupt.registered.some(f=>f.family===familyName));assert.equal((await fontFiles(page)).filter(f=>f.family===familyName).length,0);
  const retried=await page.evaluate(async familyName=>{const api=await import('/src/web-fonts.ts'),index=await api.fontIndex(),family=index.families.find(f=>f.family===familyName),ok=await api.loadWebFont(index,family);return {ok,item:(await import('/src/extra-fonts.ts')).extraFonts('web').find(f=>f.family===familyName),faces:[...document.fonts].filter(f=>f.family.replace(/["']/g,'')===familyName).map(f=>({weight:f.weight,status:f.status}))};},familyName);
  assert.equal(retried.ok,true,'failure removes the poisoned cache entry so real network loading can retry');assert.deepEqual(retried.item.styles.slice().sort(),['Bold','Regular']);assert.equal(retried.faces.length,2);assert.ok(retried.faces.every(face=>face.status==='loaded'));assert.equal((await fontFiles(page)).filter(f=>f.family===familyName).length,2);assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('a font request that ignores abort falls back within the production deadline and remains retryable',{timeout:120000},async()=>{
 const server=await hosted();await server.listen();const browser=await chromium.launch(launch());
 try{const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(server.resolvedUrls.local[0]+'app/');await indexOnPage(page);
  const result=await page.evaluate(async()=>{const api=await import('/src/web-fonts.ts'),extra=await import('/src/extra-fonts.ts'),index=await api.fontIndex(),family=index.families.find(f=>!extra.isProtectedFont(f.family)&&f.faces.length===1);if(!family)throw new Error('The index must contain an unbundled single-face family');let called=0,aborted=0;const started=performance.now(),ok=await Promise.race([api.loadWebFont(index,family,(_url,options)=>{called++;options?.signal?.addEventListener('abort',()=>aborted++);return new Promise(()=>{});}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('A font request blocked the editor past 15 seconds')),15000))]);return {ok,called,aborted,ms:performance.now()-started,family:family.family,registered:extra.extraFonts('web')};});
  assert.equal(result.ok,false);assert.equal(result.called,1);assert.equal(result.aborted,1,'the network operation is actively aborted');assert.ok(result.ms<15000);assert.ok(!result.registered.some(f=>f.family===result.family));
  const retried=await page.evaluate(async familyName=>{const api=await import('/src/web-fonts.ts'),index=await api.fontIndex(),family=index.families.find(f=>f.family===familyName),ok=await api.loadWebFont(index,family);return {ok,registered:(await import('/src/extra-fonts.ts')).extraFonts('web')};},result.family);
  assert.equal(retried.ok,true);assert.ok(retried.registered.some(f=>f.family===result.family));assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
