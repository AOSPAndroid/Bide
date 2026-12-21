// End-to-end: from the French page to a first Factur-X invoice in three steps,
// all in French; what is missing is said at its step, the PDF carries the
// XML, and the guide does not come back once an invoice is made. Details are invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';import * as mupdf from 'mupdf';import {readFile} from 'node:fs/promises';

const shots=process.env.SHOTS;
async function walk(viewport,franchise){
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 const name=franchise?'phone':'desk';
 try{
  const page=await browser.newPage({viewport,acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));const shot=async n=>{if(shots)await page.screenshot({path:`${shots}/${name}-${n}.png`});};
  await page.goto(server.resolvedUrls.local[0]+'fr/facture-factur-x/');assert.equal(await page.locator('html').getAttribute('lang'),'fr');assert.equal(await page.locator('h1').count(),1);await shot('0-page');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the page fits the screen');
  await page.locator('main').getByRole('link',{name:'Créer ma facture'}).first().click();
  await page.getByRole('heading',{name:'Votre première facture Factur-X'}).waitFor({timeout:60000});
  const next=page.getByRole('button',{name:'Continuer'}),form=n=>page.getByRole('form',{name:n});
  // Nothing is reproached before the first try.
  assert.equal(await page.locator('.first-invoice-error').count(),0);await next.click();
  await page.getByText('Indiquez le nom de votre entreprise.').waitFor();assert.equal(await page.evaluate(()=>document.activeElement.dataset.field),'seller.name');await shot('1-missing');
  const you=form('Votre entreprise');await you.getByLabel('Nom ou raison sociale').fill('Atelier Lumière SARL');await you.getByLabel('SIREN',{exact:true}).fill('000 123 455');await you.getByLabel('Adresse').fill('14 rue des Acacias');await you.getByLabel('Code postal').fill('69003');await you.getByLabel('Ville').fill('Lyon');
  if(franchise){await you.getByLabel('Je ne facture pas la TVA').check();await next.click();await page.getByText(/service des impôts/).first().waitFor();await you.getByLabel('Numéro de TVA ou autre numéro fiscal').fill('FR31000123455');}
  else assert.equal(await you.getByLabel('Numéro de TVA').inputValue(),'FR31000123455','from the SIREN');
  await shot('2-you');await next.click();
  const client=form('Votre client');await client.getByLabel('Nom du client').fill('Harbour View SAS');await client.getByLabel('SIREN').fill('123');await client.getByLabel('Adresse').fill('2 quai de la Fosse');await client.getByLabel('Code postal').fill('44000');await client.getByLabel('Ville').fill('Nantes');
  await next.click();await page.getByText('Le SIREN du client n’est pas valide (9 chiffres).').first().waitFor();await client.getByLabel('SIREN').fill('000987651');await next.click();
  const work=form('Votre prestation');await work.getByLabel('Description').fill('Refonte du site web');await work.getByLabel('Quantité').fill('2');
  const create=page.getByRole('button',{name:'Créer la facture Factur-X'});await create.click();await page.getByText('Indiquez un prix.').waitFor();
  await work.getByLabel('Prix unitaire HT (€)').fill('1 250,50');await work.getByLabel('Votre IBAN').fill('FR76 3000 6000 0112 3456 7890 189');
  assert.match(await page.getByLabel('Total à payer').innerText(),franchise?/2\s501,00/:/3\s001,20/);await shot('3-work');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the guide fits the screen');
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:60000}),create.click()]),bytes=await readFile(await file.path()),year=new Date().getFullYear();
  assert.equal(file.suggestedFilename(),`Facture F-${year}-0001.pdf`);assert.ok(bytes.toString('latin1').includes('(factur-x.xml)'));
  const text=mupdf.Document.openDocument(bytes,'application/pdf').loadPage(0).toStructuredText('').asText();assert.match(text,/Harbour View SAS/);if(franchise)assert.match(text,/293 B/);
  await page.getByRole('heading',{name:`Votre facture F-${year}-0001 est prête`}).waitFor();await shot('4-done');
  await page.waitForTimeout(700);await page.reload();await page.getByRole('region',{name:'Issued'}).getByText(`F-${year}-0001`).waitFor({timeout:60000});assert.equal(await page.getByText('Ma première facture').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
}
test('a first Factur-X invoice in three steps, from the French page',{timeout:300000},()=>walk({width:1400,height:900},false));
test('the same on a phone, without VAT',{timeout:300000},()=>walk({width:390,height:844},true));
