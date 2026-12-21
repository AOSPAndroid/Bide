// "AI letters": a letter a line lacks, and no line of the page can lend, is
// redrawn in the line's own lettering by a model: on this computer when this
// copy of the app carries it (browser/emuru.ts; nothing is uploaded), or on a
// server the user set (tools/emuru-server), and then only after they agree,
// per edit, that the line is uploaded: its image and its text, nothing else of
// the document. The model is sent the word that holds the missing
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

// How crisp letters are: of the pixels at least a quarter as dark as the
// darkest, the share that is nearly full ink. (Soft edges are all in between.)
export function crispness(dark:ArrayLike<number>){
 let top=0;for(let i=0;i<dark.length;i++)top=Math.max(top,dark[i]);if(top<.2)return 0;
 let some=0,full=0;for(let i=0;i<dark.length;i++)if(dark[i]>=.25*top){some++;if(dark[i]>=.8*top)full++;}
 return full/some;
}
// The model draws softer than a digital page or a sharp scan: the contrast
// that makes the drawing as crisp as the line (never softer; at most 3).
export function contrastFor(line:ArrayLike<number>,drawing:ArrayLike<number>){
 const want=crispness(line);let best=1;
 for(let g=1;g<=3.001;g+=.25){best=g;if(crispness(Float32Array.from(drawing,t=>sharper(t,g)))>=want)break;}
 return best;
}
const sharper=(t:number,gain:number)=>Math.max(0,Math.min(1,.5+(t-.5)*gain));
const darkness=(c:HTMLCanvasElement,paper:[number,number,number],ink:[number,number,number])=>{
 const d=c.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,c.width,c.height).data,span=ink.map((v,n)=>v-paper[n]),norm=span.reduce((a,v)=>a+v*v,0)||1;
 return Float32Array.from({length:d.length/4},(_,i)=>Math.max(0,Math.min(1,span.reduce((a,v,n)=>a+v*(d[4*i+n]-paper[n]),0)/norm)));
};

// Same text for the purpose of the check: case, spaces and accents as read are compared as such;
// only spacing is loosened (a reader may join or split a space).
export const readsAs=(read:string,want:string)=>read.replace(/\s+/g,'')===want.replace(/\s+/g,'');

const rgb=(hex:string|undefined,fallback:[number,number,number]):[number,number,number]=>/^#[0-9a-f]{6}$/i.test(hex??'')?[1,3,5].map(i=>parseInt(hex!.slice(i,i+2),16)) as [number,number,number]:fallback;

// What the reader found, cut to the asked word when the model drew more around
// it (the word twice, a letter of the style line before it: "0 76009 7"). Only
// whole words, standing once; undefined when the word asked for is not there.
export function askedPart<T extends {text:string;left:number;width:number;glyphs?:{ch:string;x0:number;x1:number}[]}>(regions:T[],want:string):T[]|undefined{
 if(readsAs(regions.map(r=>r.text).join(' '),want))return regions;
 const plain=want.replace(/\s+/g,''),found:T[]=[];
 for(const r of regions){
  const words=r.text.split(/\s+/).filter(Boolean),sizes=words.map(w=>Array.from(w).length);if(!r.glyphs||r.glyphs.length!==sizes.reduce((a,b)=>a+b,0))continue;
  for(let i=0;i<words.length;i++)for(let j=i+1;j<=words.length;j++){
   if(words.slice(i,j).join('')!==plain)continue;
   const at=sizes.slice(0,i).reduce((a,b)=>a+b,0),glyphs=r.glyphs.slice(at,at+Array.from(plain).length),left=Math.min(...glyphs.map(g=>g.x0));
   found.push({...r,text:words.slice(i,j).join(' '),glyphs,left,width:Math.max(...glyphs.map(g=>g.x1))-left,words:undefined,line:undefined});
  }
 }
 return found.length===1?found:undefined;
}

// Who draws: black on white, 64 pixels high; undefined when the model drew nothing.
export type Drawer=(style:HTMLCanvasElement,styleText:string,text:string,signal?:AbortSignal)=>Promise<ImageBitmap|HTMLCanvasElement|undefined>;
export const serverDrawer=(server:AiLettersServer):Drawer=>async(style,styleText,text,signal)=>{
 const png=style.toDataURL('image/png').split(',')[1];
 const res=await fetch(server.url.replace(/\/+$/,'')+'/redraw',{method:'POST',signal,headers:{'Content-Type':'application/json',...server.token?{Authorization:'Bearer '+server.token}:{}},body:JSON.stringify({style:png,style_text:styleText,text})});
 // 422: the model drew nothing for this line (not a fault of the server).
 if(res.status===422)return undefined;
 if(!res.ok)throw new Error(`The AI letters server answered ${res.status}.`);
 return createImageBitmap(await res.blob());
};

// The model's word, drawn at the line's size in its ink, with the regions the reader finds on it
// (letter cells included). `style`: the line cut from the page; `region` its text, ink and paper.
// `{read}`: what the reader made of a drawing that does not read as asked (so a refusal can say
// whether the model drew another word); undefined: the model drew nothing.
export async function aiDrawnWord(drawer:Drawer,style:HTMLCanvasElement,region:TextRegion,text:string,{signal}:{signal?:AbortSignal}={}):Promise<{raster:HTMLCanvasElement;regions:TextRegion[]}|{read:string}|undefined>{
 const img=await drawer(style,region.text,text,signal);if(!img)return undefined;
 // The model works on lines 64 pixels high: back to the line's own height (times `k`), with a margin of paper around it.
 const ink=rgb(region.color,[0,0,0]),paper=rgb(region.background,[255,255,255]);
 const paint=(k:number,match=false)=>{
  const s=style.height*k/img.height,pad=Math.round(style.height*.5*k),w=Math.max(1,Math.round(img.width*s)),h=Math.round(style.height*k);
  const c=document.createElement('canvas');c.width=w+2*pad;c.height=h+2*pad;
  const ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingQuality='high';ctx.drawImage(img,pad,pad,w,h);
  const gain=match?contrastFor(darkness(style,paper,ink),darkness(c,[255,255,255],[0,0,0])):1,pixels=ctx.getImageData(0,0,c.width,c.height),d=pixels.data;
  if(gain>1)for(let i=0;i<d.length;i++)if(i%4<3)d[i]=255*(1-sharper(1-d[i]/255,gain));
  inked(d,ink,paper);ctx.putImageData(pixels,0,0);
  return c;
 };
 const raster=paint(1,true);
 // Read on a copy at least 64 pixels high (the model's own scale, at most 4x): a small line of
 // print, 15-25 pixels on a scan, misreads far more often than the drawing is wrong.
 const k=Math.min(4,Math.max(1,64/style.height)),readable=k>1?paint(k):raster;if('close' in img)img.close();
 const {recognizeImage}=await import('./browser/ocr');
 const found=(await recognizeImage(readable,{signal,grouping:'lines',deskew:false,flatten:false})).filter(r=>r.glyphs);
 const regions=k>1?scaleRegions(found,raster.width/readable.width,raster.height/readable.height):found;
 const asked=askedPart(regions,text);
 return asked?{raster,regions:asked}:{read:regions.map(r=>r.text).join(' ')};
}
