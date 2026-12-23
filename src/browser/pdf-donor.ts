// A letter a PDF's own font does not have (files keep only the letters they
// used), added from the closest open font: the line stays text in its own
// font, and only that letter is set in another. The font is chosen by laying
// its letters over the PDF's own, starting with those most like the missing
// one, and refused when none comes close. What is added keeps its own name
// behind the subset tag BIDEAA, so a file says which letters were added.
import * as mupdf from 'mupdf';
import {letterFit,coverMass,telling,type Cover} from '../letter-match';
import {mostLike} from '../letter-compose';
import {describeGlyph} from '../web-fonts';

// `weight`: the weight to take from a variable font (font-instance.ts).
export type DonorFile={family:string;style:string;data:string;weight?:number};
export type Donor={name:string;font:mupdf.Font;ratio:number;mismatch:number;gid:(ch:string)=>number;width:(ch:string)=>number;kern:(left:string,right:string)=>number;embed:(doc:mupdf.PDFDocument,chars:string[])=>mupdf.PDFObject};
export const FILL_TAG='BIDEAA+';
export const isFillFont=(name:string)=>name.startsWith(FILL_TAG);
// The same glyphs of two faces, mean over the letters most like the missing ones: 0 the same outlines, 1 nothing in common.
export const DONOR_LIMIT=.2;

const EM=64,W=96,UP=72,H=100,hex=(n:number,size:number)=>n.toString(16).padStart(size*2,'0');
function covers(pix:mupdf.Pixmap,count:number):Cover[]{
 const w=pix.getWidth(),n=pix.getNumberOfComponents(),d=pix.getPixels();
 return Array.from({length:count},(_,i)=>{const data=new Float32Array(W*H);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const v=1-d[(y*w+i*W+x)*n]/255;data[y*W+x]=v<.05?0:v;}return {data,width:W,height:H};});
}
const sheet=(count:number,paint:(device:mupdf.Device)=>void)=>{
 const pix=new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray,[0,0,W*count,H],false);
 try{pix.clear(255);const device=new mupdf.DrawDevice(mupdf.Matrix.identity,pix);try{paint(device);device.close();}finally{device.destroy();}return covers(pix,count);}finally{pix.destroy();}
};
// The PDF font's own glyphs (`codes`, each `size` bytes), drawn through a scratch page.
export function fontCovers(scratch:mupdf.PDFDocument,num:number,size:1|2,codes:number[]):Cover[]{
 const obj=scratch.addPage([0,0,W*codes.length,H],0,{Font:{P:scratch.newIndirect(num)}},`BT /P ${EM} Tf `+codes.map((c,i)=>`1 0 0 1 ${i*W+12} ${H-UP} Tm <${hex(c,size)}> Tj`).join(' ')+' ET');
 scratch.insertPage(-1,obj);const page=scratch.loadPage(scratch.countPages()-1);
 try{return sheet(codes.length,d=>page.run(d,mupdf.Matrix.identity));}finally{page.destroy();scratch.deletePage(scratch.countPages()-1);obj.destroy();}
}
const donorCovers=(font:mupdf.Font,chars:string[],em:number)=>sheet(chars.length,d=>{const text=new mupdf.Text();try{chars.forEach((ch,i)=>text.showGlyph(font,[em,0,0,-em,i*W+12,UP],font.encodeCharacter(ch.codePointAt(0)!),ch.codePointAt(0)!));d.fillText(text,mupdf.Matrix.identity,mupdf.ColorSpace.DeviceGray,[0],1);}finally{text.destroy();}});
// How tall a letter stands, in fractions of a row (an edge row counts by its ink).
const tall=(c:Cover)=>{let h=0;for(let y=0;y<c.height;y++){let m=0;for(let x=0;x<c.width;x++)m=Math.max(m,c.data[y*c.width+x]);h+=m;}return h;};
type Shaper={unitsPerEm:number;layout:(s:string)=>{positions:{xAdvance:number}[];glyphs:{advanceWidth:number}[]}};
const bytesOf=(b64:string)=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));

// The PDF font's own letters as the index of open fonts describes them
// (web-fonts.ts), to find the font by its shapes when its name does not tell.
export type Shape={ch:string;cells:number[];aspect:number};
export function shapesOf(scratch:mupdf.PDFDocument,num:number,size:1|2,own:Map<string,{code:number}>):Shape[]{
 const chars=[...own.keys()].filter(ch=>/^[a-zA-Z0-9]$/.test(ch)).slice(0,48);if(!chars.length)return [];
 return fontCovers(scratch,num,size,chars.map(ch=>own.get(ch)!.code)).flatMap((c,i)=>{const d=describeGlyph(c.data,c.width,c.height);return d?[{ch:chars[i],cells:[...d.cells],aspect:d.aspect}]:[];});
}

// The closest of `files` able to draw `missing`. `own`: the characters the
// PDF's font has, with their codes. Undefined when none is close enough, or
// the font has too few letters to tell.
export async function chooseDonor(scratch:mupdf.PDFDocument,num:number,size:1|2,own:Map<string,{code:number;w:number}>,missing:string[],files:DonorFile[],limit=DONOR_LIMIT):Promise<Donor|undefined>{
 const chars=[...new Set(missing.flatMap(ch=>mostLike(ch,[...own.keys()].filter(telling),6)))].slice(0,12);if(chars.length<2)return undefined;
 const letters=[...own.keys()].filter(ch=>/[\p{L}\p{N}]/u.test(ch)),mine=fontCovers(scratch,num,size,chars.map(ch=>own.get(ch)!.code)),mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/v.length;
 let best:{twin:boolean;file:DonorFile;font:mupdf.Font;ratio:number;mismatch:number;cost:number;bytes:Uint8Array;shaper?:Shaper}|undefined;
 for(const file of files){
  let font:mupdf.Font,bytes=bytesOf(file.data),shaper:Shaper|undefined;try{if(file.weight){const {weightInstance}=await import('./font-instance'),one=weightInstance(bytes,file.weight,[...missing,...own.keys()]);if(!one)continue;({bytes,shaper}=one);}font=new mupdf.Font(`${file.family} ${file.style}`,bytes);}catch{continue;}
  if([...missing,...chars].some(ch=>!font.encodeCharacter(ch.codePointAt(0)!)))continue;
  // The size at which its letters stand as tall as the PDF's (metric twins: the same).
  // A metric twin (Liberation Sans for Arial, Carlito for Calibri) shares every width: same size, and no closer font exists.
  const twin=letters.length>4&&letters.every(ch=>Math.abs(font.advanceGlyph(font.encodeCharacter(ch.codePointAt(0)!),0)*1000-own.get(ch)!.w)<=2),first=donorCovers(font,chars,EM);let ratio=twin?1:Math.exp(mean(first.map((c,i)=>Math.log(Math.max(1,tall(mine[i]))/Math.max(1,tall(c))))));
  if(ratio<.8||ratio>1.25)continue;if(Math.abs(ratio-1)<.008)ratio=1;
  const at=ratio===1?first:donorCovers(font,chars,EM*ratio),mismatch=mean(at.map((c,i)=>letterFit(mine[i],c).mismatch)),mass=Math.exp(mean(at.map((c,i)=>Math.log(Math.max(.1,coverMass(c))/Math.max(.1,coverMass(mine[i])))))),cost=mismatch+.5*Math.abs(Math.log(mass))-(twin?.15:0);
  if(!best||cost<best.cost)best={twin,file,font,ratio,mismatch,cost,bytes,shaper};
 }
 if(!best||best.mismatch>(best.twin?.35:limit))return undefined;
 const {font,ratio,mismatch,file,bytes}=best,name=`${file.family} ${file.style}`.replace(/ Regular$/,''),gid=(ch:string)=>font.encodeCharacter(ch.codePointAt(0)!);
 // Whole thousandths, rounded, as PDF producers write them.
 const width=(ch:string)=>Math.round(font.advanceGlyph(gid(ch),0)*1000);
 // The font's own kerning, for a page whose producer kerns.
 let shaper=best.shaper;
 if(!shaper)try{const {default:fontkit}=await import('@pdf-lib/fontkit');shaper=fontkit.create(bytes) as unknown as Shaper;}catch{}
 return {name,font,ratio,mismatch,gid,width,
  kern:(l,r)=>{try{const run=shaper?.layout(l+r);return run&&run.glyphs.length===2?Math.round((run.positions[0].xAdvance-run.glyphs[0].advanceWidth)*1e6/shaper!.unitsPerEm)/1e3:0;}catch{return 0;}},
  embed:(doc,letters)=>{
   // Cut down in a file of its own, so the document's fonts are not touched.
   const small=new mupdf.PDFDocument(),ref=small.addFont(font);
   try{
    small.insertPage(-1,small.addPage([0,0,9,9],0,{Font:{F:ref}},`BT /F 1 Tf <${letters.map(ch=>hex(gid(ch),2)).join('')}> Tj ET`));small.subsetFonts();
    const tagged=small.newName(FILL_TAG+name.replace(/[^A-Za-z0-9]+/g,''));
    ref.put('BaseFont',tagged);const child=ref.get('DescendantFonts',0);child.put('BaseFont',tagged);child.get('FontDescriptor').put('FontName',tagged);
    const widths=small.newArray();for(const ch of letters){const one=small.newArray();one.push(width(ch));widths.push(small.newInteger(gid(ch)));widths.push(one);}child.put('W',widths);
    // Only the letters added, not the whole font's table.
    ref.put('ToUnicode',small.addStream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Bide-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${letters.length} beginbfchar\n${letters.map(ch=>`<${hex(gid(ch),2)}> <${Array.from({length:ch.length},(_,i)=>hex(ch.charCodeAt(i),2)).join('')}>`).join('\n')}\nendbfchar\nendcmap\nend\nend`,{}));
    return doc.graftObject(ref);
   }finally{small.destroy();}
  }};
}
