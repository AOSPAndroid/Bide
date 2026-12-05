// "AI letters" (optional, off unless a server is set): a letter a scanned line
// lacks, and no line of the page can lend, is redrawn in the line's own
// lettering by a model on a server (tools/emuru-server). Only after the user
// agrees, per edit, that the line is uploaded: its image and its text, nothing
// else of the document. The model is sent the word that holds the missing
// letters (whole lines came out right in 1 of 6 fonts, words in 26 of 30 when
// the style line shows digits), and what comes back is read again here: a word
// the reader does not read as asked is not used.
import type {TextRegion} from './text-regions';
import {scaleRegions} from './ocr-regions';

export type AiLettersServer={url:string;token?:string};
const KEY='bide.aiLetters';

export function aiLettersServer():AiLettersServer|undefined{
 try{const v=JSON.parse(localStorage.getItem(KEY)||'null');return v&&typeof v.url==='string'&&/^https?:\/\//.test(v.url)?v:undefined;}catch{return undefined;}
}
export function setAiLettersServer(server:AiLettersServer|undefined){
 try{if(server)localStorage.setItem(KEY,JSON.stringify(server));else localStorage.removeItem(KEY);}catch{/* private mode: not kept */}
}
export const serverHost=(s:AiLettersServer)=>{try{return new URL(s.url).host;}catch{return s.url;}};

// The words of `next` that hold a lacking character, as one short text (at most
// 24 characters: longer requests drift). Undefined when there is none to ask for.
export function wordsToDraw(next:string,lacking:string[]):string|undefined{
 const words=next.split(/\s+/).filter(w=>lacking.some(ch=>w.includes(ch)));
 const text=words.join(' ');
 return text&&text.length<=24?text:undefined;
}

// Ink-to-paper recolouring of a black-on-white drawing: darkness t keeps its
// share between the paper and the ink colours of the line.
export function inked(data:Uint8ClampedArray,ink:[number,number,number],paper:[number,number,number]){
 for(let i=0;i<data.length;i+=4){
  const t=1-(data[i]*.299+data[i+1]*.587+data[i+2]*.114)/255;
  for(let n=0;n<3;n++)data[i+n]=Math.round(paper[n]+(ink[n]-paper[n])*t);
  data[i+3]=255;
 }
}

// Same text for the purpose of the check: case, spaces and accents as read are compared as such;
// only spacing is loosened (a reader may join or split a space).
export const readsAs=(read:string,want:string)=>read.replace(/\s+/g,'')===want.replace(/\s+/g,'');

const rgb=(hex:string|undefined,fallback:[number,number,number]):[number,number,number]=>/^#[0-9a-f]{6}$/i.test(hex??'')?[1,3,5].map(i=>parseInt(hex!.slice(i,i+2),16)) as [number,number,number]:fallback;

// The model's word, drawn at the line's size in its ink, with the regions the reader finds on it
// (letter cells included). `style`: the line cut from the page; `region` its text, ink and paper.
// `{read}`: what the reader made of a drawing that does not read as asked (so a refusal can say
// whether the model drew another word); undefined: the model drew nothing.
export async function aiDrawnWord(server:AiLettersServer,style:HTMLCanvasElement,region:TextRegion,text:string,{signal}:{signal?:AbortSignal}={}):Promise<{raster:HTMLCanvasElement;regions:TextRegion[]}|{read:string}|undefined>{
 const png=style.toDataURL('image/png').split(',')[1];
 const res=await fetch(server.url.replace(/\/+$/,'')+'/redraw',{method:'POST',signal,headers:{'Content-Type':'application/json',...server.token?{Authorization:'Bearer '+server.token}:{}},body:JSON.stringify({style:png,style_text:region.text,text})});
 // 422: the model drew nothing for this line (not a fault of the server).
 if(res.status===422)return undefined;
 if(!res.ok)throw new Error(`The AI letters server answered ${res.status}.`);
 const img=await createImageBitmap(await res.blob());
 // The model works on lines 64 pixels high: back to the line's own height (times `k`), with a margin of paper around it.
 const paint=(k:number)=>{
  const s=style.height*k/img.height,pad=Math.round(style.height*.5*k),w=Math.max(1,Math.round(img.width*s)),h=Math.round(style.height*k);
  const c=document.createElement('canvas');c.width=w+2*pad;c.height=h+2*pad;
  const ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingQuality='high';ctx.drawImage(img,pad,pad,w,h);
  const pixels=ctx.getImageData(0,0,c.width,c.height);inked(pixels.data,rgb(region.color,[0,0,0]),rgb(region.background,[255,255,255]));ctx.putImageData(pixels,0,0);
  return c;
 };
 const raster=paint(1);
 // Read on a copy at least 64 pixels high (the model's own scale, at most 4x): a small line of
 // print, 15-25 pixels on a scan, misreads far more often than the drawing is wrong.
 const k=Math.min(4,Math.max(1,64/style.height)),readable=k>1?paint(k):raster;img.close();
 const {recognizeImage}=await import('./browser/ocr');
 const found=(await recognizeImage(readable,{signal,grouping:'lines',deskew:false,flatten:false})).filter(r=>r.glyphs);
 const regions=k>1?scaleRegions(found,raster.width/readable.width,raster.height/readable.height):found;
 const read=regions.map(r=>r.text).join(' ');
 return readsAs(read,text)?{raster,regions}:{read};
}
