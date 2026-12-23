// End-to-end: AI letters drawn on this computer, on a digital PDF whose font
// lacks a letter. The network itself is replaced by one that draws in the
// slip's own typeface (the real one is a 499 MB download: scripts/emuru-bench.mjs
// measures it); everything around it is the app's: the offer, the other
// letters lent by the page, the old text taken off the PDF, the new one
// searchable, Undo. The document is invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import {readFile} from 'node:fs/promises';
import * as mupdf from 'mupdf';import {PDFDocument,rgb} from 'pdf-lib';import fontkit from '@pdf-lib/fontkit';

const face='src/browser/fonts/extra/CourierPrime-Regular.ttf';
async function slip(){
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);const font=await pdf.embedFont(await readFile(face),{subset:true,customName:'CourierStd'}),p=pdf.addPage([595,842]);
 ['MARTINE LEFEVRE','8 ALLEE DES TILLEULS','69003 LYON','REF 004127-88  COLIS 2/3'].forEach((l,i)=>p.drawText(l,{x:70,y:672-i*16,size:12,font,color:rgb(.08,.08,.1)}));
 return Buffer.from(await pdf.save());
}
const stand=font=>`
window.__asked=[];export const emuruHere=async()=>({bytes:499000000,slow:false,ready:!!window.__ready});export const emuruBackend='stand-in';
export async function drawHere(style,styleText,text){
 window.__asked.push({styleText,text});const f=await new FontFace('Stand-in',Uint8Array.from(atob('${font}'),c=>c.charCodeAt(0)).buffer).load();document.fonts.add(f);
 const d=style.getContext('2d').getImageData(0,0,style.width,style.height).data;let top=-1,bottom=-1;for(let y=0;y<style.height;y++)for(let x=0;x<style.width;x++)if(d[(y*style.width+x)*4]<128){if(top<0)top=y;bottom=y;break;}
 const k=64/style.height,size=(bottom-top+1)*k/.6,c=document.createElement('canvas');c.height=64;const g=c.getContext('2d');g.font=size+'px "Stand-in"';const wide=g.measureText(text).width;c.width=Math.ceil(wide+20);
 g.fillStyle='#fff';g.fillRect(0,0,c.width,64);g.fillStyle='#000';g.font=size+'px "Stand-in"';if(window.__garbage)g.fillRect(10,20,wide,6);else g.fillText(text,10,(bottom+1)*k);return c;
}`;
const S=4,parsed=bytes=>{const doc=mupdf.Document.openDocument(bytes,'application/pdf'),page=doc.loadPage(0),text=page.toStructuredText().asText(),pix=page.toPixmap(mupdf.Matrix.scale(S,S),mupdf.ColorSpace.DeviceGray,false,true),out={text,w:pix.getWidth(),h:pix.getHeight(),data:new Uint8Array(pix.getPixels())};pix.destroy();doc.destroy();return out;};
// The ink of a box (page points): its weight and its centre.
const inkOf=(im,x0,y0,x1,y1)=>{let m=0,mx=0,my=0;for(let y=Math.round(y0*S);y<y1*S;y++)for(let x=Math.round(x0*S);x<x1*S;x++){const v=255-im.data[y*im.w+x];m+=v;mx+=v*x;my+=v*y;}return {m,x:mx/m/S,y:my/m/S};};

test('a letter a PDF\'s font lacks is redrawn on this computer; the old text leaves the file and the new one is searchable',{timeout:600000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true}),errors=[],outside=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!/^(data|blob):/.test(r.url())&&new URL(r.url()).hostname!=='127.0.0.1')outside.push(r.url());});
  const module=stand((await readFile(face)).toString('base64'));await page.route(/\/src\/browser\/emuru\.ts/,r=>r.fulfill({contentType:'text/javascript',body:module}));
  // The offer comes when no font here is close to the PDF's letters: the app's own fonts are withheld.
  const withheld=r=>r.abort();await page.route(/\.ttf$/,withheld);
  const original=await slip();await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles({name:'slip.pdf',mimeType:'application/pdf',buffer:original});
  const line=page.locator('button[aria-label^="Edit detected text: 69003 LYON"]').first();
  const objects=()=>page.evaluate(async()=>(await (await import('/src/model.ts')).restoreLocal())?.pages[0].canvas.objects??[]);
  const refuse=async()=>{await line.waitFor({timeout:120000});await line.press('Enter');await page.getByLabel('New text').fill('69003 LYON CEDEX');await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').getByText(/no “X”/).waitFor({timeout:60000});};
  await refuse();await page.locator('.ai-letters-consent').waitFor();const consent=await page.locator('.ai-letters-consent').innerText();
  assert.match(consent,/on this device\. Nothing is uploaded\..*499 MB/);assert.equal((await objects()).length,0);
  // A drawing that cannot be read as asked changes nothing.
  await page.evaluate(()=>{window.__garbage=true;});await page.getByRole('button',{name:'Redraw with AI'}).click();
  await page.locator('.lettering-refusal',{hasText:/AI letters model/}).waitFor({timeout:120000});assert.equal((await objects()).length,0);
  await page.evaluate(()=>{window.__garbage=false;});await page.getByRole('button',{name:'Redraw with AI'}).click();
  await page.getByText('redrawn in its lettering by AI letters on this device',{exact:false}).waitFor({timeout:120000});
  assert.deepEqual((await page.evaluate(()=>window.__asked)).at(-1),{styleText:'69003 LYON',text:'CEDEX'});
  let made=[];for(let i=0;i<100&&!made.length;i++){made=await objects();await page.waitForTimeout(100);}
  assert.equal(made.length,1);assert.equal(made[0].editedText,'69003 LYON CEDEX');assert.deepEqual(made[0].aiDrawn,['X'],'C, E and D come from the page\'s other lines');
  await page.unroute(/\.ttf$/,withheld);await page.locator('.document-actions .primary').click();const [file]=await Promise.all([page.waitForEvent('download',{timeout:120000}),page.getByRole('dialog',{name:'Export document',exact:true}).locator('.dialog-actions .primary').click()]);
  const before=parsed(original),after=parsed(await readFile(await file.path()));
  assert.equal(after.text.match(/69003/g)?.length,1,'the old line is no longer stored');assert.match(after.text,/69003 LYON CEDEX/);assert.match(after.text,/REF 004127-88/);
  // The line's own letters keep their place and weight, the X stands in the
  // sixteenth place of the font's pitch, and nothing else on the page changes.
  const pitch=7.2,top=190,bottom=207;let out=0;
  for(let y=0;y<before.h;y++)for(let x=0;x<before.w;x++)if(!(y>=top*S&&y<bottom*S&&x>=68*S&&x<(72+16*pitch)*S)&&Math.abs(before.data[y*before.w+x]-after.data[y*before.w+x])>24)out++;
  assert.equal(out,0,'nothing outside the line changes');
  const was=inkOf(before,68,top,142,bottom),now=inkOf(after,68,top,142,bottom);
  assert.ok(Math.abs(now.m/was.m-1)<.05&&Math.hypot(now.x-was.x,now.y-was.y)<.25,`the line's own letters: ${JSON.stringify([was,now])}`);
  const x=inkOf(after,70+15*pitch-1,top,72+16*pitch,bottom);assert.ok(Math.abs(x.x-(70+15.5*pitch))<1,`the X is in its place (${x.x})`);
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();await line.waitFor({timeout:60000});
  // Once the model is here and has worked, the same edit needs no second question.
  await page.route(/\.ttf$/,withheld);await page.evaluate(()=>{window.__ready=true;});const asked=await page.evaluate(()=>window.__asked.length);
  await line.press('Enter');await page.getByLabel('New text').fill('69003 LYON CEDEX');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.waitForFunction(n=>window.__asked.length>n,asked,{timeout:120000});
  await page.waitForFunction(async()=>((await (await import('/src/model.ts')).restoreLocal()).pages[0].canvas.objects??[]).length===1,null,{timeout:120000});
  assert.equal(await page.evaluate(()=>window.__asked.length),asked+1);assert.equal(await page.locator('.lettering-refusal').count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[],'nothing leaves this computer');
 }finally{await browser.close();await server.close();}
});
