// A letter a PDF's own font lacks, added alone from the closest open font
// (src/browser/pdf-donor.ts). Every document here is invented.
import test from 'node:test';import assert from 'node:assert/strict';
import PDFKit from 'pdfkit';import {readFileSync} from 'node:fs';import * as mupdf from 'mupdf';
import {importBytes,detectPdfText,replacePdfText} from '../tmp/browser-core.mjs';
const F='src/browser/fonts/',donor=(family,file)=>({family,style:'Regular',data:readFileSync(F+file).toString('base64')});
const sans=donor('Liberation Sans','LiberationSans-Regular.ttf'),serif=donor('Liberation Serif','LiberationSerif-Regular.ttf'),light=donor('Roboto Light','weights/Roboto-Light.ttf');
const make=(font,lines)=>new Promise(resolve=>{const d=new PDFKit({size:[400,40+30*lines.length],margin:20}),c=[];d.on('data',x=>c.push(x));d.on('end',()=>resolve(Buffer.concat(c)));d.font(F+font).fontSize(14);lines.forEach((l,i)=>d.text(l,30,20+30*i,{lineBreak:false}));d.end();});
const letters=(bytes,line)=>{const out=[];mupdf.Document.openDocument(bytes,'application/pdf').loadPage(0).toStructuredText().walk({beginLine:()=>out.push([]),onChar:(ch,p)=>out.at(-1).push([ch,p[0]])});return out.filter(l=>l.map(c=>c[0]).join('').includes(line))[0];};
const edit=async(pdf,from,to,donors)=>{const src=await importBytes(pdf,'a.pdf','application/pdf'),r=detectPdfText(src.id,0).regions.find(r=>r.text.includes(from));assert.ok(r,from);return replacePdfText(src.id,0,r.id,r.text.replace(from,to),donors);};

test('the missing letters come from the closest font, where the generator would have set them',async()=>{
 const lines=['Total 1 285,00 euros','Road to Lumina Air'],pdf=await make('weights/Roboto-Light.ttf',lines);
 assert.match((await edit(pdf,'Lumina','Borealis')).fallback,/no “B”/,'without a font to add from: refused, as before');
 const got=await edit(pdf,'Lumina','Borealis',[sans,serif,light]);assert.equal(got.added?.font,'Roboto Light');assert.deepEqual(got.added.letters.filter(ch=>'Bol'.includes(ch)&&ch==='B'),['B']);
 const bytes=Buffer.from(got.data,'base64'),now=letters(bytes,'Borealis'),want=letters(await make('weights/Roboto-Light.ttf',[lines[0],'Road to Borealis Air']),'Borealis');
 assert.equal(now.map(c=>c[0]).join(''),want.map(c=>c[0]).join(''));for(const [i,c] of now.entries())assert.ok(Math.abs(c[1]-want[i][1])<.02,`${c[0]} at ${c[1]}, generated at ${want[i][1]}`);
 const names=[];mupdf.Document.openDocument(bytes,'application/pdf').findPage(0).getInheritable('Resources').get('Font').forEach(f=>names.push(f.get('BaseFont').asName()));
 assert.ok(names.includes('BIDEAA+RobotoLight'),`the added letters' font keeps its own name (${names})`);
});
test('an edited line stays one line, and goes back to its own font',async()=>{
 const pdf=await make('LiberationSans-Regular.ttf',['Total 1 285,00 euros']),got=await edit(pdf,'285','745',[sans]);assert.deepEqual(got.added.letters,['7','4']);
 const regions=detectPdfText(got.id,0).regions;assert.equal(regions.length,1);assert.match(regions[0].text,/^Total 1 745,00 euros$/);
 const back=await replacePdfText(got.id,0,regions[0].id,regions[0].text.replace('745','285'),[sans]);assert.ok('data' in back);assert.equal(back.added,undefined);
 const a=letters(pdf,'285'),b=letters(Buffer.from(back.data,'base64'),'285');b.forEach((c,i)=>assert.ok(Math.abs(c[1]-a[i][1])<.02));
});
test('no font close enough, or none with the character: refused, saying which',async()=>{
 const pdf=await make('weights/Roboto-Light.ttf',['Total 1 285,00 euros']);
 assert.match((await edit(pdf,'285','745',[serif])).fallback,/no “7”, and no font here comes close enough/);
 assert.match((await edit(pdf,'euros','漢',[light,sans])).fallback,/no “漢”/);
});
