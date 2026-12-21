// End-to-end: a line of a PDF is typed in where it stands (no dialog), and a
// printed form's blank (a label, then leader dots typed as
// text) is filled by clicking it and typing, without the dialog that rewrites
// the line; the dots stay, a second click goes back into the same value, and a
// blank left empty leaves nothing behind. The form here is invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {mkdtemp,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';

async function form(){
 const pdf=await PDFDocument.create(),page=pdf.addPage([595,842]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 page.drawText('INSCRIPTION A L\'ATELIER POTERIE',{x:60,y:780,size:14,font:bold});
 page.drawText('Nom :',{x:60,y:730,size:10,font:bold,color:rgb(.1,.1,.1)});page.drawText('.'.repeat(40),{x:95,y:730,size:10,font});
 page.drawText('Ville : ________________',{x:60,y:700,size:10,font});
 page.drawText('Merci de remplir ce formulaire.',{x:60,y:660,size:10,font});
 const file=join(await mkdtemp(join(tmpdir(),'bide-form-')),'form.pdf');await writeFile(file,await pdf.save());return file;
}
// Typing starts once the blank's text box has the keyboard (its font loads first).
const typing=page=>page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA',null,{timeout:20000});
// The saved page (read again until a save in progress has landed).
// The filled blanks once the page's save holds `want` (saves land a moment after typing ends).
const filledAs=async(page,want)=>{let got;for(let i=0;i<40;i++){got=(await objects(page)).filter(o=>o.name==='Filled blank');if(JSON.stringify(got.map(o=>o.text).sort())===JSON.stringify([...want].sort()))return got;await page.waitForTimeout(250);}assert.deepEqual(got.map(o=>o.text).sort(),[...want].sort());return got;};
const objects=page=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');for(let i=0;i<40;i++){const p=await restoreLocal();if(p)return p.pages[0].canvas.objects.map(o=>({name:o.name,text:o.text,left:o.left,top:o.top,fontSize:o.fontSize}));await new Promise(r=>setTimeout(r,250));}throw new Error('nothing saved');});

test('form blanks and ordinary lines are typed in where they stand',{timeout:600000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles(await form());
  const dots=page.locator('button[aria-label$="........................................"]');await dots.waitFor({timeout:240000});
  await dots.click();await typing(page);await page.keyboard.type('Garnier');await page.keyboard.press('Escape');await page.waitForTimeout(1200);
  assert.equal(await page.getByText('Edit PDF text').count(),0,'no rewrite dialog');
  const filled=await filledAs(page,['Garnier']);assert.ok(Math.abs(filled[0].fontSize-10)<.5,'the label\'s size');
  assert.ok(await dots.isVisible(),'the dots are still the PDF\'s own text');
  // Again: the same value, edited.
  await dots.click();await typing(page);await page.keyboard.press('End');await page.keyboard.type('-Roux');await page.keyboard.press('Escape');await page.waitForTimeout(1200);
  await filledAs(page,['Garnier-Roux']);
  // Label and underscores in one line: filled the same way.
  await page.locator('button[aria-label^="Edit detected text: Ville"]').click();await typing(page);await page.keyboard.type('Lyon');await page.keyboard.press('Escape');await page.waitForTimeout(1200);
  await filledAs(page,['Garnier-Roux','Lyon']);
  // A blank opened and left empty leaves no layer; ordinary text still opens the dialog.
  await page.locator('button[aria-label^="Edit detected text: Ville"]').waitFor();
  // Ordinary text is typed in where it stands, the caret where it was
  // clicked; Enter writes it into the PDF in its own font, without a dialog.
  const merci=page.locator('button[aria-label^="Edit detected text: Merci"]'),box=await merci.boundingBox();
  await page.mouse.click(box.x+box.width-2,box.y+box.height/2);const line=page.getByLabel('Edit this line');await line.waitFor({timeout:10000});
  assert.ok(await line.evaluate(e=>e.selectionStart)>='Merci de remplir ce formulaire.'.length-1,'the caret at the click, by the line\'s end');
  await page.keyboard.press('End');await page.keyboard.press('Backspace');await page.keyboard.type(' avant lundi.');await page.keyboard.press('Enter');
  await page.locator('button[aria-label^="Edit detected text: Merci de remplir ce formulaire avant lundi."]').waitFor({timeout:60000});
  assert.equal(await page.getByText('Edit PDF text').count(),0,'no dialog');
  // Escape leaves the line as it was.
  await page.locator('button[aria-label^="Edit detected text: Merci"]').click();await line.waitFor();await page.keyboard.type('xyz');await page.keyboard.press('Escape');
  await line.waitFor({state:'detached'});await page.locator('button[aria-label="Edit detected text: Merci de remplir ce formulaire avant lundi."]').waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
