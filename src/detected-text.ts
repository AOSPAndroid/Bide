// Detecting page text (PDF text layer, else local OCR) and turning a detected
// region into an editable text layer with a background patch.
import {FabricImage,Rect,StaticCanvas,Group,type Canvas,type FabricObject} from 'fabric';
import {growMask,maskBounds,type Mask} from './pixel-mask';
import {maskToCanvas} from './selection-canvas';
import {Textbox,clampTextSoftness,rasterizedText} from './text-appearance';
import {needsRasterExport} from './layer-style-render';
import {hasBlending} from './browser/layer-utils';
import {detectPdfText,pagePixels,pdfScanScale} from './browser/engine';
import {pageRaster,rasterLayer} from './retouch-canvas';
import {renderPageFrame} from './canvas-raster-frame';
import {repairTextBackground} from './text-replacement';
import {estimateOcrBold,glyphInk,wordInk,classifyWordWeights,lineWeight} from './ocr-weight';
import {darkenToInk,prepareOcrPixels,estimateLineHeight} from './ocr-image';
import {ensureFont,ensureEmbeddedFont,ensureDocumentFonts} from './fonts';
import {bundledFonts} from './font-catalog';
import {matchedInkColor,alphaCoverage,blurCoverage,contrastCoverage,coverageEdgeWidth} from './ocr-appearance';
import {busyBackground,flattenInk,inpaint} from './ink-flatten';
import {weightFamilies} from './font-weights';
import {rasterSearchWords} from './searchable-text';
import {fallbackFont,fallbackCharSpacing,fitOcrText,type TextRegion} from './text-regions';
import {lineCells,planGlyphEdit,missingLetters,withUnread,ownInk,lineMetrics,fusedCells,UNREAD,type LibraryGlyph} from './glyph-edit';
import {letterCover,letterFit,coverMass,sameLettering,overBackground,telling,LETTERING,type Cover} from './letter-match';
import {composeLetter,pieceLetters,mostLike,type Ink} from './letter-compose';
import type {LetterSheet} from './letter-store';
import {markDoubts} from './ocr-checks';
import {mixedWeights,attachNumberParts,recognitionKey,scaleRegions,unconvertedRegions,ocrPatchBounds,ocrScanStatus,isUncertain,frameOf,turn,turnedBounds,inFrame,type Frame} from './ocr-regions';
import type {OcrGrouping} from './ocr-segmentation';
import {uid,type Page} from './model';
import {letterRasterScale} from './render-budget';
import {bundledOcrLanguages,languageLabel} from './ocr-languages';
import {scriptLabels,type OcrScript} from './ai-image';

type Tagged=FabricObject&{recognizedKey?:string;id?:string;name?:string};
const originalFieldBounds=(r:TextRegion)=>turnedBounds(frameOf(r),{left:r.left,top:r.top,width:r.width,height:r.height});
export type ReplacementBackground='repair'|'ai'|'sampled'|'solid'|'transparent';

async function previewCanvas(source:string,index:number,scale:number,width?:number,height?:number){
 const pixels=await pagePixels(source,index,scale),canvas=Object.assign(document.createElement('canvas'),{width:pixels.width,height:pixels.height});canvas.getContext('2d')!.putImageData(pixels,0,0);
 if((width??pixels.width)===pixels.width&&(height??pixels.height)===pixels.height)return canvas;
 const sized=Object.assign(document.createElement('canvas'),{width:width??pixels.width,height:height??pixels.height});sized.getContext('2d')!.drawImage(canvas,0,0,sized.width,sized.height);canvas.width=canvas.height=0;return sized;
}

// A tilted line (TextRegion.angle) is worked on level, as OCR read it: the
// raster turned back about the line's centre (`k` pixels per page unit).
function levelRaster(raster:HTMLCanvasElement,f:Frame,k:number,fill:string){
 if(!f.angle)return raster;
 const out=document.createElement('canvas');out.width=raster.width;out.height=raster.height;const g=out.getContext('2d',{willReadFrequently:true})!;
 g.fillStyle=fill;g.fillRect(0,0,out.width,out.height);g.translate(f.cx*k,f.cy*k);g.rotate(-f.angle*Math.PI/180);g.translate(-f.cx*k,-f.cy*k);g.drawImage(raster,0,0);return out;
}
// The page's lines in a frame (lines tilted otherwise are left out; `near`
// lets in those within 3°, placed by their centre, to find neighbours).
const framed=(f:Frame,regions:TextRegion[],near=false)=>regions.flatMap(r=>{const m=inFrame(f,r,near?3:undefined);return m?[m]:[];});
// A layer made in a tilted line's level frame, turned onto the page with it
// (layers turn about their top left corner).
function turnLayer<T extends FabricObject>(o:T,region:TextRegion){
 const f=frameOf(region);if(!f.angle)return o;
 const at=turn(f,o.left,o.top);o.set({left:at.x,top:at.y,angle:f.angle});o.setCoords();return o;
}
// Paint in a tilted line's frame on a page-unit canvas.
function inLineFrame(g:CanvasRenderingContext2D,f:Frame,paint:()=>void){
 if(!f.angle)return paint();
 g.save();g.translate(f.cx,f.cy);g.rotate(f.angle*Math.PI/180);g.translate(-f.cx,-f.cy);paint();g.restore();
}

// Page raster for OCR, flattened onto the page colour and capped at 3600px
// (photos are read at up to 3600px too: small print reads better at full size).
async function ocrRaster(p:Page,c:Canvas,longest=3600){
 const pdfScale=Math.min(4,longest/Math.max(p.width,p.height));
 const source=p.source?await previewCanvas(p.source,p.index,pdfScale):pageRaster(c,p.width,p.height,c.getObjects().filter(o=>o instanceof FabricImage),3600);
 // Edits drawn over a PDF page are read too: a rescan after an edit used to read the old digits again.
 const edits=p.source?c.getObjects().filter(o=>o instanceof FabricImage&&o.visible):[];
 if(edits.length){const background=c.backgroundColor;c.backgroundColor='';try{source.getContext('2d')!.drawImage(renderPageFrame(c,p.width,p.height,pdfScale,o=>edits.includes(o as FabricObject)),0,0,source.width,source.height);}finally{c.backgroundColor=background;}}
 const ratio=Math.min(1,3600/Math.max(source.width,source.height)),reduced=document.createElement('canvas');reduced.width=Math.round(source.width*ratio);reduced.height=Math.round(source.height*ratio);
 const ctx=reduced.getContext('2d')!;ctx.fillStyle=p.color==='transparent'?'#ffffff':p.color;ctx.fillRect(0,0,reduced.width,reduced.height);ctx.drawImage(source,0,0,reduced.width,reduced.height);return reduced;
}

// Export always reads the current visible composite. The first OCR scan is
// an appearance/letter reference, never a valid snapshot of edited content.
export async function searchableText(p:Page,{engine,languages,signal,script,accurate}:{engine:'tesseract'|'paddle';languages:string[];signal?:AbortSignal;script?:OcrScript|'auto';accurate?:boolean}){
  signal?.throwIfAborted();
  const detected=p.source?await detectPdfText(p.source,p.index):undefined;
  // The scanner already supplied searchable text; never add a duplicate layer.
  if(detected?.ocrLayer)return [];
  const native=detected?.regions??[];
 const c=new StaticCanvas(undefined,{width:p.width,height:p.height});
 try{
   await ensureDocumentFonts(p.canvas);
  await c.loadFromJSON(p.canvas);
   const scale=Math.min(3,3600/Math.max(p.width,p.height)),raster=document.createElement('canvas');
   raster.width=Math.max(1,Math.ceil(p.width*scale));raster.height=Math.max(1,Math.ceil(p.height*scale));
   const ctx=raster.getContext('2d')!;ctx.fillStyle=p.color==='transparent'?'#fff':p.color;ctx.fillRect(0,0,raster.width,raster.height);
   if(p.source)ctx.drawImage(await previewCanvas(p.source,p.index,scale),0,0,raster.width,raster.height);
   ctx.drawImage(c.toCanvasElement(scale),0,0,raster.width,raster.height);
   const {recognizeImage}=await import('./browser/ocr');
   const regions=scaleRegions(await recognizeImage(raster,{signal,grouping:'words',languages,engine,script,accurate}),p.width/raster.width,p.height/raster.height);
   const textBounds:{text:string;left:number;top:number;width:number;height:number}[]=[...native];
   const nativeText=(o:FabricObject)=>{
    if(!o.visible||o.opacity<=0||needsRasterExport(o))return;
    if(o instanceof Textbox&&!rasterizedText(o)&&o.text.trim())textBounds.push({...o.getBoundingRect(),text:o.text});
    else if(o instanceof Group)o.getObjects().forEach(nativeText);
   };
   if(!hasBlending(c.getObjects()))c.getObjects().forEach(nativeText);
   return rasterSearchWords(regions,textBounds).map(r=>({text:r.text,left:r.left,top:r.top,width:r.width,height:r.height}));
 }finally{await c.dispose();}
}

export function hasScannableContent(p:Page,c:Canvas){return !!p.source||c.getObjects().some(o=>o instanceof FabricImage);}

// "AI OCR (Latin languages)", or the alphabets the page was read in.
function aiOcrLabel(regions:TextRegion[]){
 const scripts=[...new Set(regions.map(r=>r.script).filter((s):s is OcrScript=>!!s))];
 return scripts.length?`AI OCR (${scripts.map(s=>scriptLabels[s]).join(' + ')})`:'AI OCR (Latin languages)';
}
// The page's own text painted out with the colour around each line.
function paintOut(raster:HTMLCanvasElement,regions:TextRegion[],sx:number,sy:number){
 const ctx=raster.getContext('2d',{willReadFrequently:true})!;
 for(const r of regions){
  const pad=Math.max(2,r.height*sy*.15),x=Math.floor(r.left*sx-pad),y=Math.floor(r.top*sy-pad),w=Math.ceil(r.width*sx+pad*2),h=Math.ceil(r.height*sy+pad*2);
  const at=ctx.getImageData(Math.max(0,Math.min(raster.width-1,x-1)),Math.max(0,Math.min(raster.height-1,y+(h>>1))),1,1).data;
  ctx.fillStyle=r.background||`rgb(${at[0]},${at[1]},${at[2]})`;ctx.fillRect(x,y,w,h);
 }
}
// Whether what is left on the page looks like lines of letters: many small
// marks of a letter's size (rules, frames and a logo are few, or long).
// Counted on the page about 1000 px high, where 10 pt letters are 6-9 px.
function drawnLettersLeft(raster:HTMLCanvasElement){
 const k=Math.min(1,1000/raster.height),w=Math.max(1,Math.round(raster.width*k)),h=Math.max(1,Math.round(raster.height*k)),small=document.createElement('canvas');small.width=w;small.height=h;
 const ctx=small.getContext('2d',{willReadFrequently:true})!;ctx.imageSmoothingQuality='high';ctx.drawImage(raster,0,0,w,h);
 const d=ctx.getImageData(0,0,w,h).data,lum=new Uint8Array(w*h),hist=new Uint32Array(256);
 for(let i=0;i<w*h;i++){const v=(d[i*4]*77+d[i*4+1]*150+d[i*4+2]*29)>>8;lum[i]=v;hist[v]++;}
 let paper=0;for(let v=1;v<256;v++)if(hist[v]>hist[paper])paper=v;
 const ink=new Uint8Array(w*h);for(let i=0;i<w*h;i++)ink[i]=Math.abs(lum[i]-paper)>48?1:0;
 let letters=0;const stack:number[]=[];
 for(let i=0;i<w*h;i++){
  if(ink[i]!==1)continue;let x0=w,x1=0,y0=h,y1=0,n=0;stack.push(i);ink[i]=2;
  while(stack.length){const j=stack.pop()!,x=j%w,y=(j/w)|0;n++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=w||ny>=h)continue;const q=ny*w+nx;if(ink[q]===1){ink[q]=2;stack.push(q);}}}
  const bw=x1-x0+1,bh=y1-y0+1;if(bh>=4&&bh<=40&&bw>=2&&bw<=60&&n>=6)letters++;
 }
 return letters>=24;
}
let scannedDocument='';
export async function scanPageText(p:Page,c:Canvas,{signal,grouping,thorough,languages,engine='tesseract',aiSharpen=false,script='auto',accurate=false,onStatus,onRegions}:{signal:AbortSignal;grouping:OcrGrouping;thorough:boolean;languages:string[];engine?:'tesseract'|'paddle';aiSharpen?:boolean;script?:OcrScript|'auto';accurate?:boolean;onStatus:(status:string)=>void;onRegions?:(regions:TextRegion[])=>void}):Promise<{regions:TextRegion[];all?:TextRegion[];status:string;suggestedFont?:string}>{
 // Another document: the faces matched on the last one no longer apply.
 {const key=p.source??p.id;if(key!==scannedDocument){scannedDocument=key;try{(await import('./browser/ocr-appearance')).forgetPageFaces();}catch{}}}
 onStatus('Detecting text…');
 let ocrLayer=false,pdfText:TextRegion[]=[],pdfStatus='',raster:HTMLCanvasElement|undefined;
 if(p.source){
  const detected=await detectPdfText(p.source,p.index);signal.throwIfAborted();ocrLayer=!!detected.ocrLayer;
  if(detected.regions.length){
   // A page can hold its text twice over: some lines as text, the rest drawn
   // as shapes or inside a picture (Word exports a font it may not embed as
   // outlines: a 14-page brochure came out with its page numbers as its only
   // text). Those letters are read from the page with its own text painted out.
   pdfText=detected.regions;pdfStatus=`${pdfText.length} editable text regions${detected.skipped?' · rotated text kept unchanged':''}`;
   // Most pages have none, so they are looked for on a smaller raster (they are
   // counted at 1000 px anyway), and the text can be tapped meanwhile.
   onRegions?.(pdfText);
   const painted=async(longest?:number)=>{const page=await ocrRaster(p,c,longest);signal.throwIfAborted();paintOut(page,pdfText,page.width/p.width,page.height/p.height);return page;};
   if(!drawnLettersLeft(await painted(2000)))return {regions:pdfText,status:pdfStatus};
   raster=await painted();
  }
 }
 onStatus(pdfText.length?'Reading the letters drawn on this page (not stored as text)…':ocrLayer?'Scanned page: reading the image (its own text layer is invisible)…':'Recognizing image text locally…');
 raster??=await ocrRaster(p,c);signal.throwIfAborted();
 // AI sharpening (Real-ESRGAN, 2x) only pays off for small or soft text; it is
 // skipped for large rasters, where it would take minutes on a CPU.
 if(aiSharpen&&raster.width*raster.height<=2.5e6){
  const probe=raster.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,raster.width,raster.height);prepareOcrPixels(probe);const line=estimateLineHeight(probe);
  if(line!==undefined&&line<20){const {upscaleCanvas}=await import('./browser/ai-tools');raster=await upscaleCanvas(raster,2,f=>onStatus(`Sharpening with AI… ${Math.round(f*100)}%`),signal);}
 }
 const {recognizeImage}=await import('./browser/ocr');let detected=await recognizeImage(raster,{signal,grouping,thorough,languages,engine,script,accurate,onProgress:(fraction,label)=>onStatus(`${label}… ${Math.round(fraction*100)}%`)});signal.throwIfAborted();
 // Look-alike characters (0 and O, 1 and l…) settled by drawing them in the line's own face (ocr-redraw.ts).
 try{detected=await (await import('./browser/ocr-redraw')).redrawCheck(raster,detected);}catch{}signal.throwIfAborted();
 const layers=c.getObjects().map(o=>({recognizedKey:(o as Tagged).recognizedKey,bounds:o.getBoundingRect()}));
 const all=scaleRegions(detected,p.width/raster.width,p.height/raster.height),regions=markDoubts(unconvertedRegions(all,layers),{ai:engine==='paddle'});
 if(pdfText.length){
  if(!regions.length)return {regions:pdfText,status:pdfStatus};
  onRegions?.([...pdfText,...regions]);let font:string|undefined;try{font=await suggestFont(raster,detected);}catch{}signal.throwIfAborted();
  return {regions:[...pdfText,...regions],all,suggestedFont:font,status:`${pdfStatus} · ${regions.length} more read from drawn letters`+(font?` · closest font: ${font}`:'')};
 }
 let suggestedFont:string|undefined;
 // The fields can be tapped while the font is matched (1.5 to 3 s).
 if(regions.length){onRegions?.(regions);onStatus(`${regions.length} OCR regions · matching the font…`);try{suggestedFont=await suggestFont(raster,detected);}catch{}signal.throwIfAborted();}
 return {regions,all,suggestedFont,status:ocrScanStatus(regions.length,engine==='paddle'?aiOcrLabel(detected):languageLabel(languages,await bundledOcrLanguages()),layers.some(l=>l.recognizedKey),regions.filter(isUncertain).length)+(suggestedFont?` · closest font: ${suggestedFont}`:'')};
}

// Compare the clearest recognized words against bundled fonts. Only confident
// regions are used: a misread character skews the shape comparison. A tilted
// page's words are compared level, on the raster turned back as OCR read it.
async function suggestFont(raster:HTMLCanvasElement,regions:TextRegion[]){
 const picked=regions.filter(r=>(r.confidence??0)>=85&&r.text.replace(/\s/g,'').length>=4&&r.height>=8).sort((a,b)=>b.width*b.height-a.width*a.height).slice(0,6),f=picked.length?frameOf(picked[0]):undefined;
 const ctx=(f?levelRaster(raster,f,1,picked[0].background||'#ffffff'):raster).getContext('2d',{willReadFrequently:true})!;
 const samples=(f?framed(f,picked,true):picked).map(r=>{
  const left=Math.max(0,Math.floor(r.left-2)),top=Math.max(0,Math.floor(r.top-2)),width=Math.min(raster.width-left,Math.ceil(r.width+4)),height=Math.min(raster.height-top,Math.ceil(r.height+4));
  const hex=r.background||'#ffffff';return {text:r.text,pixels:ctx.getImageData(left,top,width,height),background:[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))};
 });
 if(!samples.length)return undefined;
 const {suggestOcrFont}=await import('./ocr-font');return (await suggestOcrFont(samples))?.family;
}

// A field's new value stays on its line: a longer value widens the box
// instead of wrapping (by letter) onto the line below.
export function fitOneLine(text:Textbox){
 if(text.text.includes('\n'))return;
 const width=text.width;text.set({width:1e4});text.initDimensions();
 let w=Math.max(width,Math.ceil(text.calcTextWidth())+2);text.set({width:w});text.initDimensions();
 // Fabric wraps by its own word widths, a little wider than the line it
 // measures: "Tuile - Ardoise - Zinc" fitted to 547 px wrapped its "c" onto a
 // second line, which the edit then cut off. Widen until it is one line.
 for(let i=0;i<40&&text.textLines.length>1;i++){w+=Math.max(1,text.fontSize*.1);text.set({width:w});text.initDimensions();}
}
// A scanned line's wide gaps kept when it is set in a font: "REF 5521-0934
// COLIS 1/2" printed with two spaces before COLIS was laid out with one, its
// letters stretched across the line to make up for it. A gap about N times
// the line's narrowest word space (N of 2 or more) becomes N spaces, in the
// text as read and in an edit of it that keeps the same number of words.
export function spacedText(region:TextRegion,text=region.text){
 if(region.kind!=='ocr'||!region.glyphs)return text;
 const cells=lineCells(region.text,region.glyphs);if(!cells)return text;
 const gaps=cells.filter(c=>c.space).map(c=>c.x1-c.x0);if(gaps.length<2)return text;
 const base=Math.min(...gaps);if(!(base>=region.height*.12))return text;
 const counts=gaps.map(g=>g>1.7*base?Math.min(8,Math.round(g/base)):1);if(counts.every(n=>n===1))return text;
 const parts=text.split(' ');if(parts.length!==counts.length+1)return text;
 return parts.map((w,i)=>i?' '.repeat(counts[i-1])+w:w).join('');
}
// Editable text positioned so its first baseline matches the detected text.
// matchBlur gives OCR text the measured softness of the original letters.
// A tilted line's text is turned with it, unless `level` (for fitting in its frame).
export async function detectedTextbox(region:TextRegion,{ocrFont,ocrStyle,matchBlur=false,pageInk,level=false,slanted}:{ocrFont:string;ocrStyle:string;matchBlur?:boolean;pageInk?:PageInk;level?:boolean;slanted?:boolean}){
 let family=region.kind==='ocr'?ocrFont:fallbackFont(region.fontName,bundledFonts.map(f=>f.family)),embedded=false;
 if(region.fontData&&region.fontId){try{await ensureEmbeddedFont(region.fontId,region.fontData);family=region.fontId;embedded=true;}catch{}}
 await ensureFont(family);
 const italic=region.kind==='ocr'?slanted??ocrStyle.includes('italic'):region.italic,words=region.words;
 // Auto weight is estimated per word so mixed bold/regular lines keep both.
 const auto=region.kind==='ocr'&&ocrStyle==='auto',measurable=(t:string)=>/[\p{L}\p{N}\p{Sc}%&@#]/u.test(t);
 const inks=new Map<object,ReturnType<typeof wordInk>|undefined>(),inkOf=(w:{text:string;inkMass?:number;width?:number})=>{if(!measurable(w.text)||!w.inkMass||!w.width)return undefined;if(!inks.has(w)){const regular=glyphInk(w.text,family,'normal'),heavy=glyphInk(w.text,family,'bold');inks.set(w,regular&&heavy?wordInk(w.text,w.inkMass,w.width,regular,heavy):undefined);}return inks.get(w);};
 // The weight of a region set in one weight, from the shape of its strokes
 // (lineWeight): its words' cores against the face drawn in both weights at
 // the scan's blur. Scan measures are in scan pixels (`scale` per page unit).
 const scale=pageInk?.scale??1,rgb=(h:string)=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)||0),peak=/^#[0-9a-f]{6}$/i.test(region.color)?Math.max(...rgb(region.color).map((v,i)=>Math.abs(v-rgb(region.background||'#ffffff')[i])))/255:undefined;
 const single=(own:{text:string;inkDensity?:number;inkMass?:number;width?:number}[])=>{
  const list=own.filter(w=>measurable(w.text)).map(w=>({text:w.text,density:w.inkDensity,ink:inkOf(w)})),regular=list.some(w=>w.ink)?undefined:glyphInk(region.text,family,'normal'),heavy=regular&&glyphInk(region.text,family,'bold');
  return lineWeight(list,family,(region.blur??0)*scale,peak,regular&&heavy?[64*region.width*scale/regular.width,64*region.width*scale/heavy.width]:undefined)??{bold:false,sure:false};
 };
 // Ink levels only settle a line whose own strokes leave it open.
 const classify=(list:{text:string;inkDensity?:number;inkMass?:number;width?:number}[],own:typeof list)=>{const w=single(own);return classifyWordWeights(list.map(inkOf),w.bold,sameInk(region,pageInk),w.sure);};
 let weights:ReturnType<typeof mixedWeights>|undefined,inkLevel:number|undefined,ownBold:boolean|undefined;
 if(auto&&region.line&&region.line.words.every(w=>!measurable(w.text)||(w.inkMass!==undefined&&w.width))){
  // Judge weights across the full text line (blur-proof ink comparison), then
  // take this region's words: a lone word is compared with its neighbours.
  const {words:line,start,count}=region.line,result=classify(line,line.slice(start,start+count)),own=attachNumberParts(line.map(w=>w.text),result.bold).slice(start,start+count);inkLevel=result.ink;
  if(words&&words.length>1&&words.length===own.length&&words.map(w=>w.text).join(' ')===region.text)weights=mixedWeights(words,own);
  else if(count===1)ownBold=own[0];
 }else if(auto&&words&&words.length>1&&words.map(w=>w.text).join(' ')===region.text){
  if(words.every(w=>!measurable(w.text)||(w.inkMass!==undefined&&w.width))){const result=classify(words,words);weights=mixedWeights(words,result.bold);inkLevel=result.ink;}
  else weights=mixedWeights(words,words.map(w=>w.inkDensity===undefined||!measurable(w.text)?undefined:estimateOcrBold(w.text,family,region.height,w.inkDensity,region.blur)));
 }
 let bold=weights?weights.base:ownBold??(region.kind==='ocr'?(auto?single(words??[{text:region.text,inkDensity:region.inkDensity}]).bold:ocrStyle.includes('bold')):region.bold&&!weightFamilies.has(family));
 // A face that is a weight of its own (Raleway Light, Nunito ExtraBold) is never made bold on top.
 if(weightFamilies.has(family)){weights=undefined;bold=false;}
 let size=region.size,ocrAscent=region.height,charSpacing=region.kind==='pdf'&&!embedded?fallbackCharSpacing(family):0,boxWidth=Math.max(region.width+4,20);
 // (Not on a line with words in two weights: their ranges are character offsets in the text as read.)
 const shown=weights?.ranges.length?region.text:spacedText(region);
 if(region.kind==='ocr'){
  const measure=document.createElement('canvas');measure.width=measure.height=0;
  const ctx=measure.getContext('2d')!,font=(b:boolean)=>`${italic?'italic ':''}${b?'bold ':''}100px "${family}"`;ctx.font=font(bold);const metrics=ctx.measureText(shown);
  // Ink width (not advance), to compare with the original's inked extent.
  let width=metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight;
  if(weights?.ranges.length){width=0;let offset=0;for(const w of words!){const own=weights.ranges.find(r=>offset>=r.start&&offset<r.end);ctx.font=font(own?own.bold:bold);width+=ctx.measureText(w.text).width;offset+=Array.from(w.text).length+1;}ctx.font=font(bold);width+=ctx.measureText(' ').width*(words!.length-1)-(metrics.width-(metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight));}
  const fit=fitOcrText(region,{width,actualBoundingBoxAscent:metrics.actualBoundingBoxAscent,actualBoundingBoxDescent:metrics.actualBoundingBoxDescent},Array.from(shown).length);size=fit.size;ocrAscent=fit.ascent;charSpacing=fit.charSpacing;
  // Box wide enough for the fitted line, so Fabric never wraps it.
  boxWidth=Math.max(boxWidth,width*size/100+(Array.from(shown).length-1)*charSpacing*size/1000+6);
 }
 const text=Object.assign(new Textbox(shown,{left:region.left,top:region.top,width:boxWidth,fontSize:size,charSpacing,fontFamily:family,fontWeight:embedded?'normal':bold?'bold':'normal',fontStyle:embedded?'normal':italic?'italic':'normal',fill:region.kind==='ocr'?darkenToInk(region.color,region.background,inkLevel):region.color,lineHeight:1,splitByGrapheme:true,objectCaching:false}),{id:uid(),name:region.text.slice(0,40),pdfOriginalFont:region.fontName,pdfFontData:embedded?region.fontData:undefined,pdfFontFallback:fallbackFont(region.fontName),pdfFontBold:bold,pdfFontItalic:italic,recognizedKey:recognitionKey(region),...(region.kind==='ocr'?{ocrOriginalBounds:originalFieldBounds(region)}:{})});
 for(const r of weights?.ranges??[])text.setSelectionStyles({fontWeight:r.bold?'bold':'normal'},r.start,r.end);
 fitOneLine(text);
 if(matchBlur&&region.kind==='ocr'&&(region.blur??0)>=.3)Object.assign(text,{textSoftness:clampTextSoftness(region.blur!)});
 // Fabric's top includes its ascender allowance; anchor the first baseline.
 // A PDF line goes exactly on its pen position and baseline: Fabric draws the
 // first baseline 1.13 × (1 − 0.222) em below the text's top, and the text sits
 // half a stroke width inside the box that left/top place (0.93 em left a
 // 26 pt line 0.7 pt high and 0.5 pt right).
 if(region.kind==='pdf'){const inset=text.strokeWidth/2;text.left=region.left-inset;text.top=region.baseline-text.fontSize*text._fontSizeMult*(1-text._fontSizeFraction)-inset;}
 else text.top=region.top+ocrAscent-size*.93;
 if(!level)turnLayer(text,region);
 return {text,embedded};
}

// How far the strokes of a line lean: the horizontal shear per pixel of
// height (0 upright, about 0.2 for an italic at 12 degrees) at which its
// columns of ink are sharpest (stems stand up, the gaps between letters open).
const SLANTED=.1;
export function lineSlant(raster:HTMLCanvasElement,region:{left:number;top:number;width:number;height:number;background?:string}){
 const x=Math.max(0,Math.floor(region.left)-2),y=Math.max(0,Math.floor(region.top)),w=Math.min(raster.width-x,Math.ceil(region.width)+4),h=Math.min(raster.height-y,Math.ceil(region.height));if(w<8||h<6)return 0;
 const ctx=raster.getContext('2d',{willReadFrequently:true})!,cover=contrastCoverage(ctx.getImageData(x,y,w,h).data,w,h,paperOf(ctx,region)).data;
 let best=0,top=-1,upright=0;
 for(let n=-4;n<=14;n++){
  const sh=n*.025,cols=new Float32Array(w+h+2);
  // Sheared back by sh: a pixel `up` rows above the bottom moves left by sh*up.
  for(let r=0;r<h;r++){const shift=-sh*(h-1-r)+h*.4;for(let c=0;c<w;c++){const v=cover[r*w+c];if(!v)continue;const at=c+shift,i=Math.floor(at),f=at-i;if(i>=0&&i+1<cols.length){cols[i]+=v*(1-f);cols[i+1]+=v*f;}}}
  let sq=0;for(const v of cols)sq+=v*v;
  if(n===0)upright=sq;if(sq>top){top=sq;best=sh;}
 }
 // (Upright unless leaning is clearly sharper.)
 if(upright>=top*.97)return 0;
 return best;
}
// (Benchmark) how unlike each pair of lines' letters are, on the page as opened.
export async function pageShapeDistances(c:Canvas,p:Page,regions:TextRegion[]){
 const {lineShapes,shapeDistance}=await import('./browser/ocr-appearance'),raster=await pageComposite(c,p),lines=regions.filter(r=>r.kind==='ocr'&&r.glyphs&&!r.angle);
 const shapes=lines.map(r=>lineShapes(raster,r,regions));
 return lines.map((r,i)=>({id:r.id,text:r.text,to:lines.map((o,j)=>j===i?undefined:shapeDistance(shapes[i],shapes[j])?.distance)}));
}

export async function matchedDetectedTextbox(region:TextRegion,c:Canvas,p:Page,regions:TextRegion[],options:{ocrFont:string;ocrStyle:string;matchBlur:boolean;autoFont:boolean;appearanceRegions?:TextRegion[]}){
 if(region.kind!=='ocr')return detectedTextbox(region,options);
 const all=regions.length?regions:[region],inkCache=new Map<string,Promise<PageInk|undefined>>();
 const ink=(family:string)=>{if(!inkCache.has(family))inkCache.set(family,options.ocrStyle==='auto'?pageInkLevel(all,family):Promise.resolve(undefined));return inkCache.get(family)!;};
 const makeText=async(r:TextRegion,family:string)=>(await detectedTextbox(r,{...options,ocrFont:family,matchBlur:false,pageInk:await ink(family),level:true})).text;
 const {matchOcrAppearance,applyOcrAppearance,matchOcrSoftness,matchOcrInk,SURE_FACE}=await import('./browser/ocr-appearance');
 // A PDF page's units are points (72 dpi): scanned letters are a few pixels
 // at that scale, where the font ranking, size, place and softness all came
 // out coarse (a bold Arial total set in Inter, text a third of a point off,
 // a blur the scan does not have). A scanned page is fitted on a render at the
 // scan's own resolution when the render budget reaches it, else with about
 // 32 px letters; the fit is brought back to page units.
 // A tilted line is fitted level, on the page turned back about its centre.
 const pdf=!!p.source,f=frameOf(region),fill=region.background||'#ffffff',regionsAll=framed(f,options.appearanceRegions??all,true);
 const native=pdf?await pdfScanScale(p.source!,p.index):undefined,k=pdf?native!==undefined&&native<=letterRasterScale(p.width,p.height,true)?native:Math.max(1,Math.min(4,32/Math.max(1,region.height),Math.sqrt(16e6/(p.width*p.height)))):1;
 const source=pdf?await previewCanvas(p.source!,p.index,k,Math.ceil(p.width*k),Math.ceil(p.height*k)):await pageComposite(c,p);
 let truth:HTMLCanvasElement|undefined,flat:HTMLCanvasElement|undefined;
 try{
 truth=levelRaster(source,f,k,fill);
 if(truth!==source)source.width=source.height=0;
 const fine=(list:TextRegion[])=>k===1?list:scaleRegions(list,k,k),fineRegion=fine([region])[0],fineAll=fine(regionsAll);
 // Over a drawing the faces are compared with the line as on plain paper.
 const {raster}=measuredRaster(truth,fineRegion,fineAll);flat=raster;
 const fitted=await matchOcrAppearance(raster,fineRegion,fineAll,options.ocrFont,{autoFont:options.autoFont,matchBlur:options.matchBlur,makeText,weights:options.ocrStyle==='auto',alike:alikeLines(raster,fineAll,fineRegion)});
 if(!fitted)return detectedTextbox(region,{...options,pageInk:await ink(options.ocrFont)});
 // Italics. A line whose strokes lean (lineSlant) is fitted again in the
 // face's italic (or the face slanted, when it has none) and set in it when
 // that fits its letters better: an oblique line set upright misses every stem.
 let made=fitted,makeMine=makeText;
 if(options.ocrStyle==='auto'&&lineSlant(raster,fineRegion)>=SLANTED){
  const makeItalic=async(r:TextRegion,family:string)=>(await detectedTextbox(r,{...options,ocrFont:family,matchBlur:false,pageInk:await ink(family),level:true,slanted:r.id===region.id})).text;
  const leaning=await matchOcrAppearance(raster,fineRegion,fineAll,fitted.family,{autoFont:false,matchBlur:options.matchBlur,makeText:makeItalic,own:true,floor:0});
  const upright=await matchOcrAppearance(raster,fineRegion,fineAll,fitted.family,{autoFont:false,matchBlur:options.matchBlur,makeText,own:true,floor:0,weights:false});
  if(leaning&&leaning.score>(upright?.score??fitted.score)+.02){made=leaning;makeMine=makeItalic;}
 }
 const text=await makeMine(region,made.family);applyOcrAppearance(text,region,{...made,dx:made.dx/k,dy:made.dy/k,softness:made.softness/k});
 // A face that is not the page's own fits its shapes better blurred, and the
 // fit took that blur on crisp letters (a sharp Helvetica-like line set in
 // Liberation Sans at softness 0.6): there the softness is the one whose edges
 // are as wide as the line's own, never more than the fit's.
 if(!pdf&&options.matchBlur&&made.score<SURE_FACE&&(text.textSoftness??0)>0){
  const fittedSoftness=text.textSoftness??0;text.textSoftness=Math.min(fittedSoftness,matchOcrSoftness(raster,region,regionsAll,text,k));text.initDimensions();
  // The colour was measured at the fit's blur: crisper strokes reach more of
  // their ink, and kept that colour too dark (#202124 letters set #101115).
  if(text.textSoftness<fittedSoftness){const gain=matchOcrInk(raster,region,regionsAll,text,k);if(gain!==undefined)text.set({fill:made.ink&&made.inkGain!==undefined&&gain<=made.inkGain&&made.inkGain-gain<=.08?made.ink:matchedInkColor(region.color,region.background||'#ffffff',gain)});}
 }
 if(pdf){
  // The shape fit settles on a crisper softness than a soft scan has, and ink
  // measured against it came out pale (grey #555 lines set 18% too light):
  // softness by edge width, then the line's own ink at that softness.
  if(options.matchBlur){text.textSoftness=matchOcrSoftness(raster,region,regionsAll,text,k);text.initDimensions();}
  const gain=matchOcrInk(raster,region,regionsAll,text,k);if(gain!==undefined)text.set({fill:made.ink&&made.inkGain!==undefined&&gain<=made.inkGain&&made.inkGain-gain<=.08?made.ink:matchedInkColor(region.color,region.background||'#ffffff',gain)});
  // Exported as it was fitted: pixels at this scale, not vector text over the scan.
  text.rasterScale=k;
 }
 return {text:turnLayer(text,region),embedded:false,score:made.score};
 }finally{for(const canvas of new Set([source,truth,flat]))if(canvas)canvas.width=canvas.height=0;}
}

// Hide the original OCR text by clearing, repairing or patching the area under
// each region. Several regions are handled in one pass (Convert all), so each
// image layer is rasterized once. Mutates the serialized `objects` list of the page.
// A tilted line's area is a box in its level frame, turned with it.
export async function coverOcrText(c:Canvas,p:Page,regions:TextRegion[],objects:unknown[],{mode,color,padding,others=[],onProgress}:{mode:ReplacementBackground;color:string;padding:number;others?:TextRegion[];onProgress?:(fraction:number)=>void}){
 const areas=regions.map(region=>{const f=frameOf(region);return {region,f,...ocrPatchBounds(region,padding,p,framed(f,others.filter(o=>o!==region&&o.kind==='ocr'),true))};});
 if(mode==='transparent'){
  const overlaps=(o:FabricObject)=>{const b=o.getBoundingRect();return areas.some(area=>{const a=turnedBounds(area.f,area);return b.left<a.left+a.width&&b.top<a.top+a.height&&b.left+b.width>a.left&&b.top+b.height>a.top;});};
  const images=c.getObjects().filter(o=>o instanceof FabricImage&&o.visible&&overlaps(o));
  if(!images.length)throw new Error('Select image text to clear its background.');
  if(images.some(o=>o.lockMovementX))throw new Error('Unlock the image layers beneath this text first.');
  for(const image of images){
   const blend=image.globalCompositeOperation;let raster:HTMLCanvasElement;try{image.globalCompositeOperation='source-over';raster=pageRaster(c,p.width,p.height,[image]);}finally{image.globalCompositeOperation=blend;}
   const g=raster.getContext('2d')!;for(const a of areas)inLineFrame(g,a.f,()=>g.clearRect(a.left,a.top,a.width,a.height));
   const replacement=rasterLayer(raster,(image as Tagged).name||'Image',(image as Tagged).id!),index=objects.findIndex(o=>(o as Tagged).id===(image as Tagged).id);
   if(index>=0){if(replacement){replacement.globalCompositeOperation=blend;objects[index]=replacement.toObject();}else objects.splice(index,1);}
  }
 }else if(mode==='ai'){
  // LaMa reconstructs textures (photos, maps, gradients) behind the old text.
  const raster=await pageComposite(c,p),mask=document.createElement('canvas');mask.width=raster.width;mask.height=raster.height;const mctx=mask.getContext('2d')!;mctx.fillStyle='#000';
  for(const a of areas)inLineFrame(mctx,a.f,()=>mctx.fillRect(a.left,a.top,a.width,a.height));
  const {inpaintCanvas}=await import('./browser/ai-tools');
  for(const patch of await inpaintCanvas(raster,mask,areas.map(area=>{const a=turnedBounds(area.f,area);return {x:a.left,y:a.top,width:a.width,height:a.height};}),onProgress))objects.push(Object.assign(new FabricImage(patch.canvas,{left:patch.x,top:patch.y}),{id:uid(),name:'AI-filled background'}).toObject());
 }else if(mode==='repair'){
  const raster=await pageComposite(c,p);
  const pixels=raster.getContext('2d')!.getImageData(0,0,raster.width,raster.height);
  for(const a of areas){
   // A tilted line is repaired on the page levelled about its centre.
   const level=a.f.angle?levelRaster(raster,a.f,1,a.region.background||'#ffffff'):undefined,source=level?level.getContext('2d')!.getImageData(0,0,level.width,level.height):pixels;
   const repaired=repairTextBackground(source,{left:a.left,top:a.top,width:a.width,height:a.height});
   const patchCanvas=document.createElement('canvas');patchCanvas.width=repaired.width;patchCanvas.height=repaired.height;const context=patchCanvas.getContext('2d')!,patch=context.createImageData(repaired.width,repaired.height);patch.data.set(repaired.data);context.putImageData(patch,0,0);
   objects.push(Object.assign(turnLayer(new FabricImage(patchCanvas,{left:repaired.left,top:repaired.top}),a.region),{id:uid(),name:'Repaired text background'}).toObject());
  }
 }else for(const a of areas)objects.push(Object.assign(turnLayer(new Rect({left:a.left,top:a.top,width:a.width,height:a.height,fill:mode==='solid'?color:a.region.background||'#ffffff',strokeWidth:0}),a.region),{id:uid(),name:'Text background patch'}).toObject());
}

// The page as shown under the editable layers, in page units: the PDF preview,
// or the visible image layers of a design page.
export async function pageComposite(c:Canvas,p:Page){
 return p.source?await previewCanvas(p.source,p.index,1,Math.ceil(p.width),Math.ceil(p.height)):pageRaster(c,p.width,p.height,c.getObjects().filter(o=>o instanceof FabricImage&&o.visible));
}

// Remove whatever is inside a selection mask (page-sized) with LaMa; returns
// new patch layers. The hole reaches 2px past the selection edge.
export async function aiRemoveSelection(c:Canvas,p:Page,selection:Mask,onProgress?:(fraction:number)=>void){
 const raster=await pageComposite(c,p),grown=growMask(selection,2),bounds=maskBounds(grown,9);
 if(!bounds||bounds.width<2||bounds.height<2)throw new Error('Draw a larger selection to remove.');
 const mask=document.createElement('canvas');mask.width=raster.width;mask.height=raster.height;
 const sx=raster.width/grown.width,sy=raster.height/grown.height;mask.getContext('2d')!.drawImage(maskToCanvas(grown,[0,0,0]),0,0,raster.width,raster.height);
 const hole={x:bounds.left*sx,y:bounds.top*sy,width:bounds.width*sx,height:bounds.height*sy};
 const {inpaintCanvas}=await import('./browser/ai-tools');
 return (await inpaintCanvas(raster,mask,[hole],onProgress)).map(patch=>Object.assign(new FabricImage(patch.canvas,{left:patch.x/sx,top:patch.y/sy,scaleX:1/sx,scaleY:1/sy}),{id:uid(),name:'AI-removed area'}));
}

// Sharpen an image layer with Real-ESRGAN, keeping its size and position on the page.
export async function aiSharpenImage(image:FabricImage,onProgress?:(fraction:number)=>void){
 const element=image.getElement() as HTMLImageElement|HTMLCanvasElement,source=document.createElement('canvas');
 source.width=element instanceof HTMLImageElement?element.naturalWidth:element.width;source.height=element instanceof HTMLImageElement?element.naturalHeight:element.height;
 if(source.width*source.height>4e6)throw new Error('This image is already large (over 4 megapixels); AI sharpening is for small or blurry images.');
 source.getContext('2d')!.drawImage(element,0,0);
 const {upscaleCanvas}=await import('./browser/ai-tools');const sharp=await upscaleCanvas(source,2,onProgress);
 const crop=image.cropX||image.cropY?{cropX:(image.cropX??0)*2,cropY:(image.cropY??0)*2}:{};
 return {element:sharp,props:{...crop,width:(image.width??source.width)*2,height:(image.height??source.height)*2,scaleX:(image.scaleX??1)/2,scaleY:(image.scaleY??1)/2}};
}

// What a page's lines share. `ink`: ink level of the page's text, measured on
// lines that mix bold and regular (their split pins the level down), used to
// settle single-weight lines on the same page when blur makes their own
// evidence ambiguous. `scale`: scan pixels per page unit (a scanned PDF is
// read on a larger raster): a region's box is in page units, its words' ink
// and blur were measured in scan pixels.
export type PageInk={scale:number;ink?:number;luma?:number};
const luma=(hex:string)=>{const v=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));return .299*v[0]+.587*v[1]+.114*v[2];};
export async function pageInkLevel(regions:TextRegion[],family:string):Promise<PageInk|undefined>{
 await ensureFont(family);
 const seen=new Set<unknown>(),levels:{ink:number;luma:number}[]=[],scales:number[]=[],ctx=document.createElement('canvas').getContext('2d')!;
 ctx.font=`64px "${family}"`;const span=(t:string)=>{const m=ctx.measureText(t);return m.actualBoundingBoxLeft+m.actualBoundingBoxRight;};
 for(const r of regions){
  if(r.kind!=='ocr'||!r.line)continue;
  // The region's text at the size that fits its words' scan widths, against its width on the page.
  const own=r.line.words.slice(r.line.start,r.line.start+r.line.count).filter(w=>w.width&&span(w.text)>0),drawn=own.reduce((s,w)=>s+span(w.text),0);
  if(drawn>0&&r.width>0)scales.push(span(r.text)*own.reduce((s,w)=>s+w.width!,0)/drawn/r.width);
  if(seen.has(r.line.words)||!/^#[0-9a-f]{6}$/i.test(r.color))continue;seen.add(r.line.words);
  const inks=r.line.words.map(w=>{if(!/[\p{L}\p{N}]/u.test(w.text)||!w.inkMass||!w.width)return undefined;const a=glyphInk(w.text,family,'normal'),b=glyphInk(w.text,family,'bold');return a&&b?wordInk(w.text,w.inkMass,w.width,a,b):undefined;});
  const result=classifyWordWeights(inks,false);
  if(result.ink!==undefined&&result.bold.includes(true)&&result.bold.includes(false))levels.push({ink:result.ink,luma:luma(r.color)});
 }
 const mid=(v:number[])=>v.sort((a,b)=>a-b)[v.length>>1];
 return {scale:scales.length?mid(scales):1,...levels.length?{ink:mid(levels.map(l=>l.ink)),luma:mid(levels.map(l=>l.luma))}:{}};
}
// Only text of a similar colour shares the page's ink level (a light grey
// caption must not be judged against black body text).
function sameInk(region:TextRegion,page:PageInk|undefined){return page?.ink!==undefined&&page.luma!==undefined&&/^#[0-9a-f]{6}$/i.test(region.color)&&luma(region.color)<=page.luma+90?page.ink:undefined;}

// Rebuild an edited OCR line from the image's own letters (see glyph-edit.ts):
// from the first changed character onward, this line's letters are erased and
// redrawn from their original pixels at their new positions. Ink is assigned to
// lines by connectivity: a blob reaching outside this line's rows belongs to a
// neighbouring line (lines can overlap by a pixel) and stays where it is.
// Letters missing from the line are borrowed from page regions of the same
// size. Returns undefined when a letter cannot be found (use font text then).
// Other pages a missing letter may be borrowed from (rendered only when needed).
export type LetterSource={page:Page;regions:TextRegion[]};
// The AI letters hook: the line cut from the page, the characters it lacks and the whole new text -> a drawing of them and its read regions.
export type AiLetters=(style:HTMLCanvasElement,lacking:string[],wanted:string)=>Promise<{raster:HTMLCanvasElement;regions:TextRegion[]}|undefined>;

// Ink per row over a region's box in a raster (page units), for line metrics.
function rowInk(raster:HTMLCanvasElement,r:{left:number;top:number;width:number;height:number;background?:string}){
 const x0=Math.max(0,Math.floor(r.left)),y0=Math.max(0,Math.floor(r.top)),w=Math.max(1,Math.min(raster.width-x0,Math.ceil(r.width))),h=Math.max(1,Math.min(raster.height-y0,Math.ceil(r.height)));
 const data=raster.getContext('2d',{willReadFrequently:true})!.getImageData(x0,y0,w,h).data,bg=hexRgb(r.background||'#ffffff'),rows=new Float32Array(h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(Math.max(Math.abs(data[i]-bg[0]),Math.abs(data[i+1]-bg[1]),Math.abs(data[i+2]-bg[2]))>60)rows[y]++;}
 return {rows,y0};
}

// Another page's pictures at `scale` pixels per page unit (for borrowing letters from it).
async function offscreenComposite(p:Page,scale=1){
 if(p.source)return previewCanvas(p.source,p.index,scale,Math.ceil(p.width*scale),Math.ceil(p.height*scale));
 const c=new StaticCanvas(undefined,{width:p.width,height:p.height});
 try{await c.loadFromJSON(p.canvas);const raster=pageRaster(c as unknown as Canvas,p.width,p.height,c.getObjects().filter(o=>o instanceof FabricImage));return scale===1?raster:scaledCanvas(raster,scale);}finally{await c.dispose();}
}
function scaledCanvas(source:HTMLCanvasElement,scale:number){
 const out=document.createElement('canvas');out.width=Math.ceil(source.width*scale);out.height=Math.ceil(source.height*scale);
 const g=out.getContext('2d')!;g.imageSmoothingQuality='high';g.drawImage(source,0,0,out.width,out.height);return out;
}
// PDF units are points (72 dpi). Preserve the finest bounded raster for all
// letter sizes: large text otherwise became a 72 dpi patch over a sharp scan.
export const letterScale=(_region:TextRegion,p:Page)=>letterRasterScale(p.width,p.height,!!p.source);
const scaledRegion=(r:TextRegion,k:number):TextRegion=>k===1?r:{...r,left:r.left*k,top:r.top*k,width:r.width*k,height:r.height*k,glyphs:r.glyphs?.map(g=>({...g,x0:g.x0*k,x1:g.x1*k}))};

// Glyphs of `regions` whose x-height matches (within 12%), each with its line's
// baseline, so letters from lines with or without descenders line up.
// `xHeight` undefined: letters drawn for this line at its scale (AI letters), not checked against its x-height,
// which a line of capitals does not have (its lowercase letters are smaller than its capitals).
function letterLibrary(raster:HTMLCanvasElement,regions:TextRegion[],xHeight:number|undefined,exclude:TextRegion,page?:string):LibraryGlyph[]{
 return regions.filter(r=>r!==exclude&&r.kind==='ocr'&&r.glyphs).flatMap(r=>{
  const {rows,y0}=rowInk(raster,r),m=lineMetrics(rows);if(!m||xHeight!==undefined&&Math.abs(m.xHeight-xHeight)>Math.max(1,xHeight*.12))return [];
  const own=lineCells(r.text,r.glyphs!);return own?own.filter(g=>!g.space&&g.ch!==UNREAD).map(g=>({...g,y0:r.top,y1:r.top+r.height,source:r.id,baseline:y0+m.baseline,page})):[];
 });
}

// In a line of equal letter cells (a monospaced font in a PDF, whose cells are
// the font's own), redrawn letters get cells of that width too, each letter in
// the middle of its own; they come cut to their ink, and would sit too close.
function onPitch(raster:HTMLCanvasElement,letters:LibraryGlyph[],cells:{x0:number;x1:number;space?:boolean}[],fill:string){
 const widths=cells.filter(c=>!c.space).map(c=>c.x1-c.x0),pitch=widths.reduce((a,b)=>a+b,0)/widths.length;
 if(widths.length<3||!letters.length||widths.some(w=>Math.abs(w-pitch)>pitch*.02))return {raster,letters};
 const step=Math.ceil(pitch)+2,out=document.createElement('canvas');out.width=step*letters.length;out.height=raster.height;const g=out.getContext('2d',{willReadFrequently:true})!;g.fillStyle=fill;g.fillRect(0,0,out.width,out.height);
 return {raster:out,letters:letters.map((l,i)=>{
  const a=Math.round(l.x0),w=Math.min(step,Math.round(l.x1)-a),d=raster.getContext('2d',{willReadFrequently:true})!.getImageData(a,0,Math.max(1,w),raster.height).data,paper=[d[0],d[1],d[2]];let i0=w,i1=0;
  for(let y=0;y<raster.height;y++)for(let x=0;x<w;x++){const p=(y*w+x)*4;if(Math.max(...[0,1,2].map(n=>Math.abs(d[p+n]-paper[n])))>60){i0=Math.min(i0,x);i1=Math.max(i1,x+1);}}
  const x=i*step+1,shift=Math.max(0,Math.round((pitch-(i1-i0))/2));g.drawImage(raster,a+i0,0,Math.max(1,i1-i0),raster.height,x+shift,0,Math.max(1,i1-i0),raster.height);
  return {...l,x0:x,x1:x+pitch};
 })};
}

// The middle of each letter's ink across (its centroid over the line's rows)
// and where that ink starts and ends, to put one letter where another stood.
// Undefined for spaces and empty cells.
function inkMiddles(ctx:CanvasRenderingContext2D,r:{top:number;height:number},paper:number[],cells:{x0:number;x1:number;space?:boolean}[]){
 const inked=cells.filter(c=>!c.space);if(!inked.length)return cells.map(()=>undefined);
 const x0=Math.max(0,Math.floor(Math.min(...inked.map(c=>c.x0)))),x1=Math.min(ctx.canvas.width,Math.ceil(Math.max(...inked.map(c=>c.x1)))),y0=Math.max(0,Math.floor(r.top)),h=Math.max(1,Math.min(ctx.canvas.height-y0,Math.ceil(r.height))),w=x1-x0;
 if(w<1)return cells.map(()=>undefined);
 const d=ctx.getImageData(x0,y0,w,h).data,col=new Float32Array(w);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(Math.max(Math.abs(d[i]-paper[0]),Math.abs(d[i+1]-paper[1]),Math.abs(d[i+2]-paper[2]))>60)col[x]++;}
 return cells.map(c=>{if(c.space)return undefined;let m=0,sum=0,i0=Infinity,i1=-Infinity;for(let x=Math.max(x0,Math.floor(c.x0));x<Math.min(x1,Math.ceil(c.x1));x++){const v=col[x-x0];if(!v)continue;m+=v;sum+=v*(x+.5);i0=Math.min(i0,x);i1=Math.max(i1,x+1);}return m?{m:sum/m,i0,i1}:undefined;});
}
// A line is right-aligned when its right edge lines up with other lines of
// its column (amounts in a table) more than its left edge does; a tie goes
// right for amounts. Boxes are trimmed to ink, hence the tolerance.
export function rightAligned(region:TextRegion,others:TextRegion[]){
 const tol=Math.max(2,region.height*.08),right=region.left+region.width,column=others.filter(o=>Math.min(o.top+o.height,region.top+region.height)-Math.max(o.top,region.top)<.5*Math.min(o.height,region.height));
 const rights=column.filter(o=>Math.abs(o.left+o.width-right)<tol).length,lefts=column.filter(o=>Math.abs(o.left-region.left)<tol).length;
 const digits=region.text.replace(/\D/g,'').length,letters=region.text.replace(/[^\p{L}]/gu,'').length;
 return rights>lefts||rights>0&&rights===lefts&&digits>letters;
}
// The paper under a line: the median colour of its box's pixels near the
// detected background (a banded table row is not the page's white).
function paperOf(ctx:CanvasRenderingContext2D,r:{left:number;top:number;width:number;height:number;background?:string}){
 const guess=hexRgb(r.background||'#ffffff'),x=Math.max(0,Math.floor(r.left)-1),y=Math.max(0,Math.floor(r.top)-1),w=Math.max(1,Math.min(ctx.canvas.width-x,Math.ceil(r.width)+2)),h=Math.max(1,Math.min(ctx.canvas.height-y,Math.ceil(r.height)+2));
 const d=ctx.getImageData(x,y,w,h).data,near:number[][]=[[],[],[]];
 for(let i=0;i<d.length;i+=4)if(Math.max(Math.abs(d[i]-guess[0]),Math.abs(d[i+1]-guess[1]),Math.abs(d[i+2]-guess[2]))<48)for(let n=0;n<3;n++)near[n].push(d[i+n]);
 return near[0].length<8?guess:near.map(v=>v.sort((p,q)=>p-q)[v.length>>1]);
}
// The colour of a line's ink: the mean of its strongest tenth of pixels.
function inkOf(ctx:CanvasRenderingContext2D,r:{left:number;top:number;width:number;height:number},paper:number[]){
 const x=Math.max(0,Math.floor(r.left)),y=Math.max(0,Math.floor(r.top)),w=Math.max(1,Math.min(ctx.canvas.width-x,Math.ceil(r.width))),h=Math.max(1,Math.min(ctx.canvas.height-y,Math.ceil(r.height)));
 const d=ctx.getImageData(x,y,w,h).data,px:{v:number;i:number}[]=[];
 for(let i=0;i<d.length;i+=4){const v=Math.max(Math.abs(d[i]-paper[0]),Math.abs(d[i+1]-paper[1]),Math.abs(d[i+2]-paper[2]));if(v>40)px.push({v,i});}
 if(px.length<8)return undefined;px.sort((a,b)=>b.v-a.v);const n=Math.max(1,Math.ceil(px.length*.1)),sum=[0,0,0];
 for(let k=0;k<n;k++)for(let c=0;c<3;c++)sum[c]+=d[px[k].i+c];
 return sum.map(v=>v/n);
}
// Letters the edited line lacks, from other lines of the page verified to be
// in its lettering (letter-match.ts): the characters the two lines share are
// alike in shape and ink. Nearest lines first; a line under an earlier edit
// (`blocked`) no longer shows what was read there. Each letter comes with its
// line's baseline as the shared letters place it against this line's.
// The lettering of one line, to judge other lines of the page by their own
// pixels (letter-match.ts): `judge` compares a measured line's letters with
// it, `line` measures another line (undefined when its ink colour differs).
function lettering(raster:HTMLCanvasElement,region:TextRegion,cells:{ch:string;x0:number;x1:number;space?:boolean}[],baseline:number){
 const ctx=raster.getContext('2d',{willReadFrequently:true})!,bg=paperOf(ctx,region),up=Math.ceil(baseline-region.top)+1,down=Math.ceil(region.top+region.height-baseline)+1;
 // The line's ink contrast: its strongest pixels (the 95th percentile of the inked ones).
 const box=ctx.getImageData(Math.max(0,Math.floor(region.left)),Math.max(0,Math.floor(region.top)),Math.max(1,Math.ceil(region.width)),Math.max(1,Math.ceil(region.height))).data,inked:number[]=[];
 for(let i=0;i<box.length;i+=4){const v=Math.max(Math.abs(box[i]-bg[0]),Math.abs(box[i+1]-bg[1]),Math.abs(box[i+2]-bg[2]));if(v>40)inked.push(v);}
 if(inked.length<8)return undefined;inked.sort((a,b)=>a-b);const contrast=inked[Math.floor((inked.length-1)*.95)];
 // (`on`: the letters stand on another raster, another page's or a kept sheet's.)
 const cover=(g:{x0:number;x1:number},base:number,paper:number[],on=ctx):Cover|undefined=>{const x=Math.floor(g.x0),w=Math.ceil(g.x1)-x,y=Math.round(base)-up;if(w<1||x<0||y<0||x+w>on.canvas.width||y+up+down>on.canvas.height)return undefined;return letterCover(on.getImageData(x,y,w,up+down).data,w,up+down,paper,contrast);};
 // Up to two instances of each telling character, none cut from a blot (fusedCells).
 const covers=(list:{ch:string;x0:number;x1:number;space?:boolean}[],base:number,paper:number[],only?:Set<string>,fused?:boolean[],on=ctx)=>{const m=new Map<string,Cover[]>();for(const [i,g] of list.entries()){if(g.space||fused?.[i]||!telling(g.ch)||only&&!only.has(g.ch)||(m.get(g.ch)?.length??0)>=2)continue;const c=cover(g,base,paper,on);if(c)m.set(g.ch,[...m.get(g.ch)??[],c]);}return m;};
 // Judged on letters standing clear; where too few do (soft digits touch), on all of them.
 const mineFused=fusedCells(cells),mine=covers(cells,baseline,bg,undefined,mineFused),mineAll=covers(cells,baseline,bg),ink=inkOf(ctx,region,bg);if(!mineAll.size||!ink)return undefined;
 const judge=(list:{ch:string;x0:number;x1:number;space?:boolean}[],base:number,paper:number[],fused:boolean[],on=ctx)=>{const clear=sameLettering(mine,covers(list,base,paper,new Set(mine.keys()),fused,on));return clear.shared>=2?clear:sameLettering(mineAll,covers(list,base,paper,new Set(mineAll.keys()),undefined,on));};
 const line=(r:TextRegion,on=ctx)=>{const {rows,y0}=rowInk(on.canvas,r),m=lineMetrics(rows),own=lineCells(r.text,r.glyphs!);if(!m||!own)return undefined;const paper=paperOf(on,r),theirs=inkOf(on,r,paper);if(!theirs||theirs.some((v,n)=>Math.abs(v-ink[n])>30))return undefined;const middles=inkMiddles(on,r,paper,own);return {r,own,base:y0+m.baseline,paper,middles,fused:fusedCells(own.map((g,i)=>({...g,...middles[i]})))};};
 // The same, as an even grey: text on screen has coloured edges (each channel a third of a pixel apart), which the strongest channel reads as thicker strokes.
 const even=(g:{x0:number;x1:number},base:number,paper:number[],on=ctx):Cover|undefined=>{
  const x=Math.floor(g.x0),w=Math.ceil(g.x1)-x,y=Math.round(base)-up,h=up+down;if(w<1||x<0||y<0||x+w>on.canvas.width||y+h>on.canvas.height)return undefined;
  const d=on.getImageData(x,y,w,h).data,full=Math.max(1,[0,1,2].reduce((n,c)=>n+Math.abs(ink[c]-bg[c]),0));for(let i=0;i<d.length;i+=4){const v=(Math.abs(d[i]-paper[0])+Math.abs(d[i+1]-paper[1])+Math.abs(d[i+2]-paper[2]))/full*contrast;d[i]=d[i+1]=d[i+2]=v;}
  return letterCover(d,w,h,[0,0,0],contrast);
 };
 return {ctx,bg,ink,mine,mineAll,cover,even,covers,judge,line};
}
// Lines of the page proven to be in the same lettering as this one (sharing
// two telling letters or more, alike in shape and ink): an edit set in a font
// is matched on all of them, so the lines of one list get one face and weight.
export function alikeLines(raster:HTMLCanvasElement,regions:TextRegion[],region:TextRegion){
 if(!region.glyphs)return [];
 const cells=lineCells(region.text,region.glyphs);if(!cells)return [];
 const target=rowInk(raster,region),metrics=lineMetrics(target.rows);if(!metrics)return [];
 const ctx=raster.getContext('2d',{willReadFrequently:true})!,middles=inkMiddles(ctx,region,paperOf(ctx,region),cells);cells.forEach((cell,i)=>Object.assign(cell,middles[i]));
 const L=lettering(raster,region,cells,target.y0+metrics.baseline);if(!L)return [];
 const shares=(r:TextRegion)=>new Set([...r.text].filter(ch=>L.mineAll.has(ch))).size;
 return regions.filter(r=>r.id!==region.id&&r.kind==='ocr'&&r.glyphs&&!r.angle===!region.angle&&shares(r)>=2).flatMap(r=>{const line=L.line(r);if(!line)return [];const verdict=L.judge(line.own,line.base,line.paper,line.fused);return verdict.ok&&verdict.shared>=2?[r]:[];});
}
// Letters from another page of the document, or from a sheet kept from an
// earlier one, held to the same proof as another line of this page: two
// telling letters or more in common, alike in shape and ink.
function lettersElsewhere(L:NonNullable<ReturnType<typeof lettering>>,source:HTMLCanvasElement,regions:TextRegion[],needed:string[],page:string,baseline?:number):LibraryGlyph[]{
 const on=source.getContext('2d',{willReadFrequently:true})!,left=new Set(needed),out:LibraryGlyph[]=[],shares=(r:TextRegion)=>new Set([...r.text].filter(ch=>L.mineAll.has(ch))).size;
 for(const r of regions.filter(r=>r.kind==='ocr'&&r.glyphs&&needed.some(ch=>r.text.includes(ch))&&shares(r)>=2).slice(0,24)){
  if(!left.size)break;if(![...left].some(ch=>r.text.includes(ch)))continue;
  const line=L.line(r,on);if(!line)continue;const base=baseline??line.base,verdict=L.judge(line.own,base,line.paper,line.fused,on);if(!verdict.ok||verdict.shared<2)continue;
  line.own.forEach((g,i)=>{if(g.space||g.ch===UNREAD||!left.has(g.ch)||line.fused[i])return;out.push({...g,y0:r.top,y1:r.top+r.height,source:r.id,baseline:base+verdict.dy,page,...line.middles[i]});});
  for(const g of out)left.delete(g.ch);
 }
 return out;
}
function verifiedLibrary(raster:HTMLCanvasElement,regions:TextRegion[],region:TextRegion,cells:{ch:string;x0:number;x1:number;space?:boolean}[],baseline:number,needed:string[],blocked:{left:number;top:number;width:number;height:number}[],page?:string):LibraryGlyph[]{
 const wanted=needed.filter(ch=>/\S/.test(ch));if(!wanted.length)return [];
 const L=lettering(raster,region,cells,baseline);if(!L)return [];
 const {ctx,ink,mine,mineAll,covers,judge}=L;
 const centre=(r:{left:number;top:number;width:number;height:number})=>[r.left+r.width/2,r.top+r.height/2],[cx,cy]=centre(region);
 const candidates=regions.filter(r=>r.id!==region.id&&r.kind==='ocr'&&r.glyphs&&wanted.some(ch=>r.text.includes(ch))&&[...mineAll.keys()].some(ch=>r.text.includes(ch))&&!blocked.some(b=>b.left<r.left+r.width&&b.left+b.width>r.left&&b.top<r.top+r.height&&b.top+b.height>r.top))
  .sort((a,b)=>Math.abs(centre(a)[1]-cy)+Math.abs(centre(a)[0]-cx)*.25-Math.abs(centre(b)[1]-cy)-Math.abs(centre(b)[0]-cx)*.25).slice(0,16);
 const out:LibraryGlyph[]=[],left=new Set(wanted);
 for(const r of candidates){
  if(!left.size)break;if(!wanted.some(ch=>left.has(ch)&&r.text.includes(ch)))continue;
  const {rows,y0}=rowInk(raster,r),m=lineMetrics(rows),own=lineCells(r.text,r.glyphs!);if(!m||!own)continue;
  const base=y0+m.baseline,paper=paperOf(ctx,r),theirs=inkOf(ctx,r,paper);
  // The same ink colour (black digits must not stand in a grey or green line).
  if(!theirs||theirs.some((v,n)=>Math.abs(v-ink[n])>30))continue;
  const middles=inkMiddles(ctx,r,paper,own),fused=fusedCells(own.map((g,i)=>({...g,...middles[i]})));
  const verdict=judge(own,base,paper,fused);
  if(!verdict.ok)continue;
  own.forEach((g,i)=>{if(g.space||g.ch===UNREAD||!left.has(g.ch))return;out.push({...g,y0:r.top,y1:r.top+r.height,source:r.id,baseline:base+verdict.dy,page,...middles[i],fused:fused[i]});});
  // A letter only found cut from a blot is kept, but a clearer one is still looked for.
  for(const ch of wanted)if(own.some((g,i)=>g.ch===ch&&!fused[i]))left.delete(ch);
 }
 // Through one other line: a line holding a missing letter but sharing none
 // with the edited line is compared with a line verified against it on two
 // letters or more (in a table, "1 205" with "1 482" for the cell "4,8"). The
 // ink of both steps together stays within the same 8%, so a slightly heavier
 // face cannot pass in two halves; a line that shares letters with the edited
 // one is only ever judged directly, above.
 if(left.size){
  const unblocked=(r:TextRegion)=>!blocked.some(b=>b.left<r.left+r.width&&b.left+b.width>r.left&&b.top<r.top+r.height&&b.top+b.height>r.top);
  const shares=(r:TextRegion)=>new Set([...r.text].filter(ch=>mineAll.has(ch))).size;
  const pool=regions.filter(r=>r.id!==region.id&&r.kind==='ocr'&&r.glyphs&&unblocked(r)).sort((a,b)=>Math.abs(centre(a)[1]-cy)+Math.abs(centre(a)[0]-cx)*.25-Math.abs(centre(b)[1]-cy)-Math.abs(centre(b)[0]-cx)*.25);
  const measured=(r:TextRegion)=>{const {rows,y0}=rowInk(raster,r),m=lineMetrics(rows),own=lineCells(r.text,r.glyphs!);if(!m||!own)return undefined;const paper=paperOf(ctx,r),theirs=inkOf(ctx,r,paper);if(!theirs||theirs.some((v,n)=>Math.abs(v-ink[n])>30))return undefined;const middles=inkMiddles(ctx,r,paper,own);return {r,own,base:y0+m.baseline,paper,middles,fused:fusedCells(own.map((g,i)=>({...g,...middles[i]})))};};
  const links:{covers:Map<string,Cover[]>;dy:number;mass:number}[]=[];
  for(const r of pool.filter(r=>shares(r)>=2).slice(0,8)){
   const line=measured(r);if(!line)continue;const verdict=judge(line.own,line.base,line.paper,line.fused);
   if(verdict.ok&&verdict.shared>=2)links.push({covers:covers(line.own,line.base,line.paper,undefined,line.fused),dy:verdict.dy,mass:verdict.mass});
  }
  for(const r of pool.filter(r=>!shares(r)&&[...left].some(ch=>r.text.includes(ch))).slice(0,12)){
   if(!links.length||!left.size)break;
   const line=measured(r);if(!line)continue;
   for(const link of links){
    const verdict=sameLettering(link.covers,covers(line.own,line.base,line.paper,new Set(link.covers.keys()),line.fused)),mass=link.mass*verdict.mass;
    if(!verdict.ok||verdict.shared<2||mass>LETTERING.mass||mass<1/LETTERING.mass)continue;
    const {middles,fused}=line;
    line.own.forEach((g,i)=>{if(g.space||g.ch===UNREAD||!left.has(g.ch))return;out.push({...g,y0:r.top,y1:r.top+r.height,source:r.id,baseline:line.base+verdict.dy+link.dy,page,...middles[i],fused:fused[i]});});
    for(const ch of [...left])if(line.own.some((g,i)=>g.ch===ch&&!fused[i]))left.delete(ch);
    break;
   }
  }
 }
 return out;
}

// A tilted line is edited in its level frame, on the page turned back about
// its centre as OCR read it (lines tilted the same way only shift into that
// frame); the patch is turned back onto the line, so it changes only pixels
// inside the line's own turned box.
// Why an edit with the line's own letters is impossible, in the user's words.
export function letterEditBlocker(region:TextRegion,next:string){
 if(region.kind!=='ocr'||!region.glyphs)return 'this line was read without the positions of its letters, so they cannot be reused.';
 const cells=lineCells(region.text,region.glyphs);if(!cells)return "the recognized text does not line up with this line's letters.";
 const missing=missingLetters(cells.map(c=>c.ch).join(''),cells,withUnread(region.text,cells,next)).map(c=>c===' '?'a space':`“${c}”`);
 if(missing.length)return `${missing.length===1?'':'the characters '}${missing.join(', ')} ${missing.length===1?'does':'do'} not appear in this line, nor in another line of the page verified to be in the same lettering.`;
 return 'this line could not be measured precisely enough to rebuild it.';
}
// The raster a line is measured on. Over a drawing (a ribbon, a photo:
// ink-flatten.ts) a copy where each line stands on plain paper in its own
// colours; the raster itself elsewhere. `band`: this line's box grown by
// that many pixels, flattened across the page's width (an edit may lengthen it).
const hexColour=/^#[0-9a-f]{6}$/i;
function measuredRaster(truth:HTMLCanvasElement,region:TextRegion,others:TextRegion[],band=0):{raster:HTMLCanvasElement;busy:boolean}{
 if(!hexColour.test(region.color)||!hexColour.test(region.background||'#ffffff'))return {raster:truth,busy:false};
 const g=truth.getContext('2d',{willReadFrequently:true})!,W=truth.width,H=truth.height;
 const box=(r:TextRegion,px:number,py:number)=>{const x=Math.max(0,Math.floor(r.left-px)),y=Math.max(0,Math.floor(r.top-py));return {x,y,w:Math.max(1,Math.min(W,Math.ceil(r.left+r.width+px))-x),h:Math.max(1,Math.min(H,Math.ceil(r.top+r.height+py))-y)};};
 const own=box(region,2,2);if(!busyBackground(g.getImageData(own.x,own.y,own.w,own.h).data,own.w,own.h,hexRgb(region.color),hexRgb(region.background||'#ffffff')))return {raster:truth,busy:false};
 const raster=document.createElement('canvas');raster.width=W;raster.height=H;const out=raster.getContext('2d',{willReadFrequently:true})!;out.drawImage(truth,0,0);
 const flat=(r:TextRegion,b:{x:number;y:number;w:number;h:number})=>{if(!hexColour.test(r.color)||!hexColour.test(r.background||'#ffffff'))return;const f=flattenInk(g.getImageData(b.x,b.y,b.w,b.h).data,b.w,b.h,hexRgb(r.color),hexRgb(r.background||'#ffffff'),Math.max(2,Math.min(5,Math.round(r.height*.08))));out.putImageData(new ImageData(f.flat,b.w,b.h),b.x,b.y);};
 if(band>0)flat(region,{x:0,y:Math.max(0,Math.floor(region.top-band)),w:W,h:Math.max(1,Math.min(H,Math.ceil(region.top+region.height+band))-Math.max(0,Math.floor(region.top-band)))});
 const pad=(r:TextRegion)=>Math.max(3,Math.round(r.height*.3));
 for(const r of others)if(r.id!==region.id&&r.kind==='ocr')flat(r,box(r,pad(r),band>0?2:pad(r)));
 if(!band)flat(region,box(region,pad(region),pad(region)));
 return {raster,busy:true};
}

// A digital PDF's line as a line of pixels with letter cells, so it can be
// edited like a scanned one when its font lacks a letter: the cells come from
// the PDF's own character boxes, the box and paper from the page as drawn.
// `others`: the page's other lines; those in the very same font and size lend
// their letters, so that only a letter found nowhere is redrawn.
export async function pdfLineCells(p:Page,region:TextRegion,others:TextRegion[]=[]):Promise<TextRegion[]>{
 if(!p.source)return [];
 const k=letterRasterScale(p.width,p.height,true),page=await previewCanvas(p.source,p.index,k,Math.ceil(p.width*k),Math.ceil(p.height*k));
 try{
  const line=lineOnPage(page,k,region);if(!line)return [];
  const has=new Set(Array.from(region.text)),same=others.filter(r=>r.id!==region.id&&r.kind==='pdf'&&r.fontName===region.fontName&&Math.abs(r.size-region.size)<.01*region.size&&r.color===region.color&&Array.from(r.text).some(ch=>/\S/.test(ch)&&!has.has(ch)));
  return [line,...same.slice(0,40).flatMap(r=>lineOnPage(page,k,r)??[])];
 }finally{page.width=page.height=0;}
}
function lineOnPage(page:HTMLCanvasElement,k:number,region:TextRegion):TextRegion|undefined{
 const chars=Array.from(region.text),quads=region.quads??[];if(!chars.length||quads.length!==chars.length)return undefined;
 const xs=(q:number[])=>[q[0],q[2],q[4],q[6]],shift=region.left-Math.min(...quads.flatMap(xs));
 const glyphs=chars.flatMap((ch,i)=>/\s/.test(ch)?[]:[{ch,x0:Math.min(...xs(quads[i]))+shift,x1:Math.max(...xs(quads[i]))+shift}]);if(!glyphs.length||glyphs.some(g=>!(g.x1>g.x0)))return undefined;
  const x=Math.max(0,Math.floor(region.left*k)),y=Math.max(0,Math.floor(region.top*k)),w=Math.min(page.width-x,Math.ceil(region.width*k)),h=Math.min(page.height-y,Math.ceil(region.height*k));if(w<4||h<4)return undefined;
  const d=page.getContext('2d',{willReadFrequently:true})!.getImageData(x,y,w,h).data,count=new Map<number,number>();let paper=0xffffff,most=0;
  for(let i=0;i<d.length;i+=4){const v=d[i]<<16|d[i+1]<<8|d[i+2],n=(count.get(v)??0)+1;count.set(v,n);if(n>most){most=n;paper=v;}}
  const bg=[paper>>16,paper>>8&255,paper&255];let top=h,bottom=-1;
  for(let r=0;r<h;r++)for(let c=0;c<w;c++){const i=(r*w+c)*4;if(Math.max(...[0,1,2].map(n=>Math.abs(d[i+n]-bg[n])))>48){if(r<top)top=r;bottom=r;break;}}
  if(bottom<top)return undefined;
  return {id:region.id,text:region.text,left:glyphs[0].x0,top:(y+top)/k,width:glyphs[glyphs.length-1].x1-glyphs[0].x0,height:(bottom-top+1)/k,size:region.size,baseline:region.baseline,fontName:region.fontName,bold:region.bold,italic:region.italic,color:region.color,background:'#'+bg.map(v=>v.toString(16).padStart(2,'0')).join(''),kind:'ocr',confidence:100,glyphs};
}
// The redrawn line as one picture, to stand in for the PDF's text once that is
// taken off: the line as the page draws it, with `patch` (a serialized letters
// edit, which starts at the first changed letter) laid over it.
export async function pdfLinePicture(p:Page,line:TextRegion,patch:Record<string,unknown>&{src:string;left:number;top:number;width:number;height:number;scaleX:number;scaleY:number}){
 const k=1/patch.scaleX,page=await previewCanvas(p.source!,p.index,k,Math.ceil(p.width*k),Math.ceil(p.height*k)),img=new Image();img.src=patch.src;await img.decode();
 // Whole pixels of the patch's own grid, so neither picture is resampled.
 const px=Math.round(patch.left*k),py=Math.round(patch.top*k),x0=Math.max(0,Math.min(px,Math.floor(line.left*k)-2)),y0=Math.max(0,Math.min(py,Math.floor(line.top*k)-2)),x1=Math.min(page.width,Math.max(px+patch.width,Math.ceil((line.left+line.width)*k)+2)),y1=Math.min(page.height,Math.max(py+patch.height,Math.ceil((line.top+line.height)*k)+2));
 const out=document.createElement('canvas');out.width=x1-x0;out.height=y1-y0;const g=out.getContext('2d')!;g.drawImage(page,x0,y0,x1-x0,y1-y0,0,0,x1-x0,y1-y0);g.drawImage(img,px-x0,py-y0);page.width=page.height=0;
 return Object.assign(new FabricImage(out,{left:x0/k,top:y0/k,scaleX:1/k,scaleY:1/k}),{id:uid(),name:patch.name as string,editedText:patch.editedText as string,ocrOriginalBounds:patch.ocrOriginalBounds,aiDrawn:patch.aiDrawn,textRemoved:true});
}

// The face a line was matched with (matchedDetectedTextbox), to draw the
// letters an edit needs and the page does not have. Sizes in page units.
export type LetterFace={family:string;weight:string|number;style:string;size:number;fill:string;softness:number;charSpacing?:number;scaleX?:number;score?:number;draw?:boolean;bolder?:number;per?:Record<string,LetterFace>};
// (`bolder`: strokes that much thicker, in em, or thinner when negative. `per`: a letter drawn in another face than the line's.)
// (`scaleX`: the face drawn that much wider, to the page's letters' proportions.)
// Where the ink of each character of `text` starts and ends when set in
// `face`, `k` raster pixels per page unit (none for a space): the face's own
// advances, kerning and letter spacing.
function faceRuler(text:string,face:LetterFace,k:number){
 const up=4,px=face.size*k,g=document.createElement('canvas').getContext('2d')!;g.font=`${face.style} ${face.weight} ${px*up}px "${face.family}"`;
 const chars=Array.from(text),spacing=(face.charSpacing??0)/1000*px;let prefix='';
 const sx=face.scaleX??1;
 return chars.map((ch,j)=>{
  prefix+=ch;if(/\s/.test(ch))return undefined;
  const m=g.measureText(ch),pen=(g.measureText(prefix).width-m.width)/up+j*spacing;
  return m.actualBoundingBoxLeft+m.actualBoundingBoxRight>0?{i0:(pen-m.actualBoundingBoxLeft/up)*sx,i1:(pen+m.actualBoundingBoxRight/up)*sx}:undefined;
 });
}
// Characters drawn in `face` at `k` raster pixels per page unit over `paper`,
// side by side on a strip, as letters to lend: each with its ink, its
// baseline and the blank the face gives it on each side. Drawn four times
// finer and reduced, softened by the line's own softness (computed, not the
// canvas blur filter, which some browsers lack).
function drawnLetters(chars:string[],face:LetterFace,k:number,paper:number[],page:string):{raster:HTMLCanvasElement;glyphs:LibraryGlyph[]}|undefined{
 const px=face.size*k,sigma=Math.max(0,face.softness)*k,pad=Math.ceil(sigma*3)+4,up=4,font=`${face.style} ${face.weight} ${px*up}px "${face.family}"`;
 const measure=document.createElement('canvas').getContext('2d')!;measure.font=font;
 const sx=face.scaleX??1,boxes=chars.map(ch=>{const m=measure.measureText(ch);return {ch,advance:m.width/up*sx,left:m.actualBoundingBoxLeft/up*sx,right:m.actualBoundingBoxRight/up*sx};}).filter(b=>b.right+b.left>0);
 if(boxes.length!==chars.length||!/^#[0-9a-f]{6}$/i.test(face.fill))return undefined;
 const base=Math.ceil(px*1.25)+pad,height=base+Math.ceil(px*.45)+pad;let x=pad;
 const cells=boxes.map(b=>{const w=Math.ceil(b.left+b.right)+2*pad,cell={...b,x0:x,x1:x+w,pen:x+pad+b.left};x+=w+pad;return cell;}),width=x;
 if(width*up>16000||height*up>4000)return undefined;
 const hi=document.createElement('canvas');hi.width=width*up;hi.height=height*up;const g=hi.getContext('2d',{willReadFrequently:true})!;g.font=font;g.fillStyle='#000';g.textBaseline='alphabetic';
 const bolder=face.bolder??0;g.lineJoin='round';g.lineWidth=Math.abs(bolder)*px*up;
 for(const cell of cells){g.setTransform(sx,0,0,1,cell.pen*up,0);g.fillText(cell.ch,0,base*up);if(bolder){g.globalCompositeOperation=bolder>0?'source-over':'destination-out';g.strokeText(cell.ch,0,base*up);g.globalCompositeOperation='source-over';}}g.setTransform(1,0,0,1,0,0);
 const soft=blurCoverage(alphaCoverage(g.getImageData(0,0,hi.width,hi.height).data,hi.width,hi.height),sigma*up);
 const raster=document.createElement('canvas');raster.width=width;raster.height=height;const out=new ImageData(width,height),ink=hexRgb(face.fill);
 for(let y=0;y<height;y++)for(let u=0;u<width;u++){let a=0;for(let dy=0;dy<up;dy++)for(let dx=0;dx<up;dx++)a+=soft.data[(y*up+dy)*hi.width+u*up+dx];a/=up*up;const o=(y*width+u)*4;for(let n=0;n<3;n++)out.data[o+n]=paper[n]+(ink[n]-paper[n])*a;out.data[o+3]=255;}
 const ctx=raster.getContext('2d',{willReadFrequently:true})!;ctx.putImageData(out,0,0);
 const middles=inkMiddles(ctx,{top:0,height},paper,cells),glyphs:LibraryGlyph[]=[];
 for(const [i,cell] of cells.entries()){
  const m=middles[i];if(!m)return undefined;
  let top=height,bottom=0;for(let y=0;y<height;y++)for(let u=m.i0;u<m.i1;u++){const o=(y*width+u)*4;if(Math.max(Math.abs(out.data[o]-paper[0]),Math.abs(out.data[o+1]-paper[1]),Math.abs(out.data[o+2]-paper[2]))>60){top=Math.min(top,y);bottom=Math.max(bottom,y+1);}}
  glyphs.push({ch:cell.ch,x0:cell.x0,x1:cell.x1,y0:top,y1:bottom,source:'font',baseline:base,page,...m,l:Math.max(0,m.i0-(cell.pen-cell.left)),r:Math.max(0,cell.pen-cell.left+cell.advance-m.i1)});
 }
 return {raster,glyphs};
}
// The face tuned to the line it will lend letters to. The softness and ink a
// face was matched with come from fitting whole shapes, and for a face that
// is not the page's own they are off: digits drawn into a soft grey line
// stood out darker and crisper than its own letters. The line's own letters
// are drawn in the face and measured as the line is: the softness whose edges
// are as wide as the line's, then the ink whose strongest pixels are as
// strong as the line's.
function tunedFace(face:LetterFace,ctx:CanvasRenderingContext2D,region:{left:number;top:number;width:number;height:number;text:string},paper:number[],k:number):LetterFace{
 const own=[...new Set(Array.from(region.text))].filter(ch=>/[\p{L}\p{N}]/u.test(ch)).slice(0,14);if(own.length<4||!/^#[0-9a-f]{6}$/i.test(face.fill))return face;
 const x=Math.max(0,Math.floor(region.left)),y=Math.max(0,Math.floor(region.top)),w=Math.min(ctx.canvas.width-x,Math.ceil(region.width)),h=Math.min(ctx.canvas.height-y,Math.ceil(region.height));if(w<3||h<3)return face;
 const edgesOf=(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number)=>coverageEdgeWidth(contrastCoverage(c.getImageData(x,y,w,h).data,w,h,paper));
 const target=edgesOf(ctx,x,y,w,h),core=inkOf(ctx,region,paper);if(target===undefined||!core)return face;
 const strip=(f:LetterFace)=>{const made=drawnLetters(own,f,k,paper,'tune');return made&&{c:made.raster.getContext('2d',{willReadFrequently:true})!,w:made.raster.width,h:made.raster.height};};
 // Softness in raster pixels, crisper unless a softer one is clearly closer.
 let softness=face.softness,error=Infinity;
 for(const px of [0,.3,.5,.7,.9,1.1,1.4,1.8,2.3,3]){const made=strip({...face,softness:px/k});if(!made)return face;const e=edgesOf(made.c,0,0,made.w,made.h);if(e===undefined)continue;const off=Math.abs(e-target);if(off<error-.03){error=off;softness=px/k;}}
 const made=strip({...face,softness}),mine=made&&inkOf(made.c,{left:0,top:0,width:made.w,height:made.h},paper);if(!mine)return {...face,softness};
 // Ink: strokes at this softness reach `mine` of the way from paper to the
 // fill; the fill is moved so they reach the line's own (within limits).
 const fill=hexRgb(face.fill),n=[0,1,2].reduce((a,b)=>Math.abs(fill[a]-paper[a])>=Math.abs(fill[b]-paper[b])?a:b),reach=(mine[n]-paper[n])/((fill[n]-paper[n])||1),want=(core[n]-paper[n])/((fill[n]-paper[n])||1);
 if(!(reach>.2))return {...face,softness};
 const t=Math.max(.6,Math.min(1.3,want/reach)),tuned=fill.map((v,c)=>Math.max(0,Math.min(255,Math.round(paper[c]+(v-paper[c])*t))));
 return {...face,softness,fill:'#'+tuned.map(v=>v.toString(16).padStart(2,'0')).join('')};
}
// The face to draw one missing letter in, judged by how each candidate draws
// the letters of the page most like it (an H and an M for an N): the same
// size as theirs, then the closest in shape and ink, its strokes brought to
// their thickness. `mismatch` 0-1 tells how close it came (letter-match.ts).
export const FACE_LIMIT=.3;
// Whether a face has a character itself. One it lacks is drawn by whatever
// font the browser falls back to: exactly as if the face were not there, after
// a serif and after a sans (either may be that very face, never both).
const facesHave=new Map<string,boolean>();
function faceHas(f:LetterFace,ch:string):boolean{
 const key=[f.style,f.weight,f.family,ch].join('|'),known=facesHave.get(key);if(known!==undefined)return known;
 const c=document.createElement('canvas');c.width=72;c.height=60;const g=c.getContext('2d',{willReadFrequently:true})!;
 const draw=(family:string,after:string)=>{g.clearRect(0,0,72,60);g.font=`${f.style} ${f.weight} 36px "${family}", ${after}`;g.fillText(ch,12,44);return g.getImageData(0,0,72,60).data;};
 const has=['serif','sans-serif'].some(after=>{const own=draw(f.family,after),none=draw('bide-no-such-font',after);return own.some((v,i)=>v!==none[i]);});
 facesHave.set(key,has);return has;
}
function faceForLetter(ch:string,faces:LetterFace[],L:NonNullable<ReturnType<typeof lettering>>,own:{ch:string;cover:Cover}[],k:number):{face:LetterFace;mismatch:number}|undefined{
 const like=mostLike(ch,own.map(o=>o.ch).filter(telling));if(!like.length)return undefined;
 const weight=like.map((_,i)=>1/(1+i*.6)),page=like.map(c=>own.find(o=>o.ch===c)!.cover);
 const tall=(c:Cover)=>{let top=-1,bottom=0;for(let y=0;y<c.height;y++){let m=0;for(let x=0;x<c.width;x++)m=Math.max(m,c.data[y*c.width+x]);if(m>=.4){if(top<0)top=y;bottom=y+1;}}return top<0?0:bottom-top;};
 const drawn=(f:LetterFace)=>{const made=drawnLetters(like,f,k,L.bg,'judge');if(!made)return undefined;const on=made.raster.getContext('2d',{willReadFrequently:true})!,out=made.glyphs.map(g=>L.even(g,g.baseline!,L.bg,on));made.raster.width=0;return out.every(Boolean)?out as Cover[]:undefined;};
 const mean=(v:number[])=>v.reduce((s,x,i)=>s+x*weight[i],0)/weight.reduce((a,b)=>a+b,0);
 const judge=(f:LetterFace)=>{const d=drawn(f);if(!d)return undefined;const mass=Math.exp(mean(d.map((c,i)=>Math.log(Math.max(.01,coverMass(c))/Math.max(.01,coverMass(page[i]))))));return {face:f,mismatch:mean(d.map((c,i)=>letterFit(page[i],c).mismatch)),mass,cost:0};};
 // Thickness: strokes are thickened or thinned (at most 3% of the size) until
 // the ink of these letters agrees. Done before faces are compared: a print
 // or a screen thickens every stroke, and the bold must not win for that.
 const thick=(first:ReturnType<typeof judge>)=>{
  if(!first||Math.abs(Math.log(first.mass))<=.04)return first;
  let best=first,last={b:0,m:Math.log(first.mass)},at=first.mass<1?.012:-.012;
  for(let i=0;i<3;i++){
   const v=judge({...first.face,bolder:at});if(!v)break;const m=Math.log(v.mass);if(v.mismatch<=best.mismatch+.005&&Math.abs(m)<Math.abs(Math.log(best.mass)))best=v;
   if(Math.abs(m)<.02||Math.abs(m-last.m)<1e-3)break;const next=Math.max(-.03,Math.min(.03,at-m*(at-last.b)/(m-last.m)));last={b:at,m};if(Math.abs(next-at)<.001)break;at=next;
  }
  return best;
 };
 let best:NonNullable<ReturnType<typeof judge>>|undefined;
 for(const [n,f] of faces.entries()){
  if(!faceHas(f,ch))continue;
  // (The matched face was sized on the whole line; another one is sized here, on these letters.)
  let sized=f;if(n){const d=drawn(f);if(!d)continue;const ratio=mean(d.map((c,i)=>Math.log(Math.max(1,tall(page[i]))/Math.max(1,tall(c)))));sized={...f,size:f.size*Math.max(.8,Math.min(1.25,Math.exp(ratio)))};}
  const v=thick(judge(sized));if(!v)continue;v.cost=v.mismatch+.5*Math.abs(Math.log(v.mass))+1.5*Math.abs(v.face.bolder??0)+(n?.01:0);if(!best||v.cost<best.cost)best=v;
 }
 if(!best)return undefined;
 return {face:best.face,mismatch:best.mismatch};
}
// `face`: the face matched with the line. It rules where letters laid by
// their ink go; unless `face.draw` is false, letters the page cannot lend are
// drawn in it (the caller chose a font for this edit), listed in `drawn`.
// The pixels of a line with its paper's slow change of colour taken out, as if
// it stood on `bg` all along: the paper of each column is read in the rows just
// above and below the line (wide medians, which skip a neighbour's letters).
// The pixels themselves where the paper is one colour.
function levelled(area:ImageData,bg:number[],above:number,below:number):Uint8ClampedArray{
 const {width:w,height:h,data}=area,half=Math.max(8,Math.round((below-above)*.5)),step=8,n=Math.ceil(w/step)+1;
 const read=(row:number)=>Array.from({length:n},(_,i)=>[0,1,2].map(c=>{const v:number[]=[];for(let x=Math.max(0,i*step-half);x<=Math.min(w-1,i*step+half);x++)v.push(data[(row*w+x)*4+c]);return v.length?v.sort((a,b)=>a-b)[v.length>>1]:bg[c];}));
 const a=read(above),b=read(below);if([...a,...b].every(v=>v.every((x,c)=>Math.abs(x-bg[c])<=5)))return data;
 // A column whose two rows disagree has something else than paper in one of them: the nearer to the line's paper counts.
 for(let i=0;i<n;i++)if(a[i].some((x,c)=>Math.abs(x-b[i][c])>24)){const far=(v:number[])=>Math.max(...v.map((x,c)=>Math.abs(x-bg[c])));if(far(a[i])<far(b[i]))b[i]=a[i];else a[i]=b[i];}
 const out=Uint8ClampedArray.from(data);
 for(let x=0;x<w;x++){const i=Math.floor(x/step),f=x/step-i,j=Math.min(n-1,i+1);for(let c=0;c<3;c++){const u=a[i][c]*(1-f)+a[j][c]*f,d=b[i][c]*(1-f)+b[j][c]*f;for(let y=0;y<h;y++){const t=below>above?Math.max(0,Math.min(1,(y-above)/(below-above))):0;out[(y*w+x)*4+c]=data[(y*w+x)*4+c]-(u*(1-t)+d*t)+bg[c];}}}
 return out;
}
// `sheets`: letters kept from earlier documents (letter-store.ts). `otherFaces`:
// more faces to draw a missing letter in, when another one draws it closer.
// `poor`: called instead of drawing when no face comes close to the line's letters.
type EditOptions={overDrawingOnly?:boolean;tune?:boolean;ink?:number;ai?:AiLetters;sheets?:()=>Promise<LetterSheet[]>;otherFaces?:(raster:HTMLCanvasElement,region:TextRegion,regions:TextRegion[],face:LetterFace)=>Promise<LetterFace[]>;poor?:(letters:string[])=>void};
export async function glyphEditPatch(c:Canvas,p:Page,lineRegion:TextRegion,next:string,pageRegions:TextRegion[]=[],sources:LetterSource[]=[],faceOf?:LetterFace|(()=>Promise<LetterFace|undefined>),{overDrawingOnly=false,tune=true,ink=1,ai,sheets,otherFaces,poor}:EditOptions={}){
 if(lineRegion.kind!=='ocr'||!lineRegion.glyphs)return undefined;
 // Everything below works in raster pixels, `k` per page unit.
 // A scanned PDF is cut at the scan's own resolution when the render budget
 // reaches it (letters are then the scan's pixels, not a resampling of them).
 const budget=letterScale(lineRegion,p),native=p.source?await pdfScanScale(p.source,p.index):undefined,k=native!==undefined&&native<=budget?native:budget,f=frameOf(lineRegion),fill=lineRegion.background||'#ffffff',region=scaledRegion(lineRegion,k),page=pageRegions.flatMap(r=>r.id===lineRegion.id?[]:framed(f,[r]).map(m=>scaledRegion(m,k)));
 // Another page's letters are cut in the frame of one of its lines.
 const otherPages=sources.map(o=>{const of=frameOf(o.regions.find(r=>r.glyphs)??lineRegion);return {...o,frame:of,regions:framed(of,o.regions).map(r=>scaledRegion(r,k))};});
 // Placeholder cells (ink the recognizer did not read) are planned as
 // characters of their own, kept where the edit leaves them alone.
 const cells=lineCells(region.text,region.glyphs!);if(!cells)return undefined;
 const read=cells.map(c=>c.ch).join(''),wanted=withUnread(region.text,cells,next);
 // `truth`: the page's pixels. Over a drawing, letters are found, measured and
 // cut on `raster`, the lines as on plain paper, and put back over the
 // drawing carried on under them (ink-flatten.ts).
 const truth=levelRaster(k===1?await pageComposite(c,p):await previewCanvas(p.source!,p.index,k,Math.ceil(p.width*k),Math.ceil(p.height*k)),f,k,fill),W=truth.width,H=truth.height;
 const {raster,busy}=measuredRaster(truth,region,page,Math.ceil(10*k));
 if(overDrawingOnly&&!busy)return undefined;
 const target=rowInk(raster,region),metrics=lineMetrics(target.rows);if(!metrics)return undefined;
 const rctx=raster.getContext('2d',{willReadFrequently:true})!,middles=inkMiddles(rctx,region,paperOf(rctx,region),cells);cells.forEach((cell,i)=>Object.assign(cell,middles[i]));
 // (A line taken off the page altogether has no edge to keep: laid from its right edge, nothing of it was erased.)
 const layout={right:next!==''&&rightAligned(region,page)};
 const baseline=target.y0+metrics.baseline,rasters=new Map<string,HTMLCanvasElement>([[p.id,raster]]);
 // Earlier edits drawn on a picture page changed what their lines show.
 const blocked=p.source?[]:c.getObjects().filter(o=>typeof (o as Tagged&{editedText?:string}).editedText==='string'||o instanceof Textbox).map(o=>o.getBoundingRect());
 // Letters to look for on the page's other lines: those this line lacks, and
 // those it only has cut from a blot (fusedCells) when the edit adds one.
 const fused=fusedCells(cells),cutOnly=[...new Set(Array.from(wanted))].filter(ch=>telling(ch)&&cells.some(c=>c.ch===ch)&&cells.every((c,i)=>c.ch!==ch||fused[i]));
 const library=page.length?verifiedLibrary(raster,page,region,cells,baseline,[...missingLetters(read,cells,wanted),...cutOnly],blocked,p.id):[];
 // The face also rules where the letters go, when its ruler describes the
 // line as it is: set against the ink of the line's own letters (a straight
 // fit of their middles), it is stretched to them (an approximate face, or
 // a size a percent off, runs a few pixels long by the end of a line), and
 // left aside when the letters stray from it by more than 6% of their size.
 // (The face is matched only for an edit it has a say in: letters laid by
 // their ink, or letters to draw. A digit swapped in place needs none.)
 const quick=planGlyphEdit(read,cells,wanted,library,layout),face=quick&&!quick.byInk?undefined:typeof faceOf==='function'?await faceOf():faceOf;
 let ruler:ReturnType<typeof faceRuler>|undefined,rulerFrom:number|undefined;
 if(face&&!wanted.includes(UNREAD)&&!f.angle){
  const old=faceRuler(read,face,k),pairs=cells.flatMap((cell,i)=>!cell.space&&cell.i0!==undefined&&cell.i1!==undefined&&old[i]?[{x:(old[i]!.i0+old[i]!.i1)/2,y:(cell.i0+cell.i1)/2}]:[]);
  if(pairs.length>=4){
   const n=pairs.length,mx=pairs.reduce((a,q)=>a+q.x,0)/n,my=pairs.reduce((a,q)=>a+q.y,0)/n,sxx=pairs.reduce((a,q)=>a+(q.x-mx)**2,0),slope=sxx>0?pairs.reduce((a,q)=>a+(q.x-mx)*(q.y-my),0)/sxx:1;
   const off=Math.sqrt(pairs.reduce((a,q)=>a+(my+slope*(q.x-mx)-q.y)**2,0)/n);
   if(slope>.85&&slope<1.15&&off<=face.size*k*.06){ruler=faceRuler(wanted,face,k).map(r=>r&&{i0:r.i0*slope,i1:r.i1*slope});rulerFrom=old.find(Boolean)!.i0*slope;}
  }
 }
 const ruled={...layout,ruler,rulerFrom};
 let plan=ruler?planGlyphEdit(read,cells,wanted,library,ruled):quick;
 const lackingNow=()=>[...new Set(Array.from(wanted))].filter(ch=>/\S/.test(ch)&&ch!==UNREAD&&!cells.some(cell=>cell.ch===ch)&&!library.some(l=>l.ch===ch));
 const L=plan||overDrawingOnly||!lackingNow().length?undefined:lettering(raster,region,cells,baseline),papers=new Map<string,number[]>(),composed:string[]=[];
 const replan=()=>{plan=planGlyphEdit(read,cells,wanted,library,ruled);};
 // A letter missing from this page: another page of the document in the same lettering, then a sheet kept from an earlier one.
 const lend=(from:HTMLCanvasElement,regions:TextRegion[],id:string,base?:number)=>{const found=lettersElsewhere(L!,from,regions,lackingNow(),id,base);if(!found.length)return;rasters.set(id,from);for(const r of regions)papers.set(id+'|'+r.id,paperOf(from.getContext('2d',{willReadFrequently:true})!,r));library.push(...found);replan();};
 if(L)for(const other of otherPages){
  if(plan||!lackingNow().length)break;if(other.page.id===p.id||!lackingNow().some(ch=>other.regions.some(r=>r.text.includes(ch))))continue;
  lend(levelRaster(await offscreenComposite(other.page,k),other.frame,k,fill),other.regions,other.page.id);
 }
 if(L&&!plan&&sheets)for(const sheet of await sheets().catch(()=>[])){
  if(plan||!lackingNow().length)break;const has=new Set(sheet.glyphs.map(g=>g.ch));
  if(!lackingNow().some(ch=>has.has(ch))||Math.abs(sheet.tall-metrics.xHeight)>Math.max(2,metrics.xHeight*.6)||hexRgb(sheet.color).some((v,n)=>Math.abs(v-L.ink[n])>30))continue;
  const kept=await sheetRaster(sheet).catch(()=>undefined);if(kept)lend(kept.raster,[kept.region],'sheet:'+sheet.id,sheet.baseline);
 }
 // Then built from pieces of the page's own letters (letter-compose.ts).
 if(L&&!plan&&lackingNow().some(ch=>pieceLetters(ch).length)){
  const lacking=lackingNow(),pieces=[...new Set(lacking.flatMap(pieceLetters))].filter(ch=>!library.some(l=>l.ch===ch)&&!cells.some(cell=>cell.ch===ch)),lent=page.length?verifiedLibrary(raster,page,region,cells,baseline,pieces,blocked,p.id):[];
  const clear=[...cells.flatMap((c,i)=>c.space||fused[i]||c.i0===undefined?[]:[{...c,y0:region.top,y1:region.top+region.height,baseline,page:p.id,source:''} as LibraryGlyph]),...library,...lent].filter(g=>!g.fused);
  const strength=Math.max(40,...[0,1,2].map(n=>Math.abs(L.ink[n]-L.bg[n])));
  const inkFor=(ch:string):Ink|undefined=>{
   const g=clear.find(g=>g.ch===ch);if(!g||g.i0===undefined||g.i1===undefined)return undefined;
   const from=rasters.get(g.page??p.id)??raster,on=from.getContext('2d',{willReadFrequently:true})!,x0=Math.max(0,Math.floor(Math.max(g.x0,g.i0-3))),x1=Math.min(from.width,Math.ceil(Math.min(g.x1,g.i1+3))),y0=Math.max(0,Math.floor(g.y0)-1),y1=Math.min(from.height,Math.ceil(g.y1)+1);if(x1<=x0||y1<=y0)return undefined;
   const lender=page.find(r=>r.id===g.source),paper=papers.get(g.page+'|'+g.source)??(lender?paperOf(on,lender):L.bg),d=on.getImageData(x0,y0,x1-x0,y1-y0).data,data=new Float32Array((x1-x0)*(y1-y0));
   for(let i=0;i<data.length;i++){const v=Math.max(...[0,1,2].map(n=>Math.abs(d[i*4+n]-paper[n])))/strength;data[i]=v<.03?0:Math.min(1.2,v);}
   return {data,width:x1-x0,height:y1-y0,base:Math.round(g.baseline??baseline)-y0};
  };
  // The x-height as this lettering's own small letters show it.
  const small=clear.filter(g=>'acemnorsuvwxz'.includes(g.ch)).flatMap(g=>{const i=inkFor(g.ch);if(!i)return [];for(let n=0;n<i.data.length;n++)if(i.data[n]>=.35)return [i.base-Math.floor(n/i.width)];return [];}).sort((a,b)=>a-b),xHeight=small.length?small[small.length>>1]:undefined;
  const made=lacking.flatMap(ch=>{const ink=composeLetter(ch,inkFor,xHeight);return ink?[{ch,ink}]:[];});
  if(made.length){
   const up=Math.max(...made.map(m=>m.ink.base)),down=Math.max(...made.map(m=>m.ink.height-m.ink.base)),strip=document.createElement('canvas');strip.width=made.reduce((n,m)=>n+m.ink.width+8,8);strip.height=up+down+4;const g=strip.getContext('2d',{willReadFrequently:true})!;let x=8;const at:{ch:string;x0:number;x1:number}[]=[];
   const all=g.createImageData(strip.width,strip.height);for(let i=0;i<all.data.length;i++)all.data[i]=i%4===3?255:L.bg[i%4];
   for(const {ch,ink} of made){for(let v=0;v<ink.height;v++)for(let u=0;u<ink.width;u++){const c=ink.data[v*ink.width+u];if(!c)continue;const o=((v+2+up-ink.base)*strip.width+x+u)*4;for(let n=0;n<3;n++)all.data[o+n]=Math.max(0,Math.min(255,Math.round(L.bg[n]+(L.ink[n]-L.bg[n])*c)));}at.push({ch,x0:x-3,x1:x+ink.width+3});x+=ink.width+8;}
   g.putImageData(all,0,0);const id='made:'+region.id,centres=inkMiddles(g,{top:0,height:strip.height},L.bg,at);rasters.set(id,strip);
   at.forEach((c,i)=>{if(centres[i]){library.push({...c,y0:0,y1:strip.height,source:'made',baseline:up+2,page:id,...centres[i]});composed.push(c.ch);}});replan();
  }
 }
 // Letters found nowhere, when the user agreed to it: redrawn by the AI letters
 // server in this line's lettering (ai-letters.ts), from the line itself, then
 // read again; its letters are laid like another page's, sized by x-height.
 let aiDrawn:string[]=[];
 if(!plan&&ai){
  const lacking=[...new Set(Array.from(wanted))].filter(ch=>/\S/.test(ch)&&ch!==UNREAD&&!cells.some(cell=>cell.ch===ch)&&!library.some(l=>l.ch===ch));
  const pad=Math.round(region.height*.15),x0=Math.max(0,Math.floor(region.left)),y0=Math.max(0,Math.floor(region.top)-pad),w=Math.min(W-x0,Math.ceil(region.width)),h=Math.min(H-y0,Math.ceil(region.height)+2*pad);
  if(lacking.length&&w>0&&h>0){
   const style=document.createElement('canvas');style.width=w;style.height=h;style.getContext('2d')!.drawImage(truth,x0,y0,w,h,0,0,w,h);
   const made=await ai(style,lacking,wanted);
   if(made){const id='ai:'+region.id,paced=onPitch(made.raster,letterLibrary(made.raster,made.regions,undefined,region,id),cells,fill);rasters.set(id,paced.raster);plan=planGlyphEdit(read,cells,wanted,[...library,...paced.letters],ruled);if(plan)aiDrawn=lacking;}
  }
 }
 // Letters found nowhere, when a font was chosen: drawn in the matched face.
 // The line keeps every letter it has; only those are new.
 let drawn:string[]=[],drawnFace:LetterFace|undefined,closeness:number|undefined;
 if(!plan&&face&&face.draw!==false){
  const lacking=lackingNow(),paper=paperOf(rctx,region);
  // `tune` false: the face as given (the user set its softness); `ink`: its ink made that much stronger or weaker.
  drawnFace=busy||!tune?face:tunedFace(face,rctx,region,paper,k);
  const inked=(f:LetterFace):LetterFace=>ink===1||!/^#[0-9a-f]{6}$/i.test(f.fill)?f:{...f,fill:'#'+hexRgb(f.fill).map((v,n)=>Math.max(0,Math.min(255,Math.round(paper[n]+(v-paper[n])*ink))).toString(16).padStart(2,'0')).join('')};
  // Each missing letter in the face that draws the page's letters like it closest.
  if(tune&&L&&lacking.length){
   const base=drawnFace,own=cells.flatMap((c,i)=>{if(c.space||fused[i]||!telling(c.ch))return [];const cover=L.even(c,baseline,L.bg);return cover?[{ch:c.ch,cover}]:[];}),others=otherFaces?(await otherFaces(raster,region,page,base).catch(()=>[])).map(o=>({...o,softness:base.softness,fill:base.fill})):[],per:Record<string,LetterFace>={},far:string[]=[];
   // The page's other lines in this very lettering say more: a short line may hold no letter like the missing one.
   if(own.length&&!region.angle)for(const o of page.filter(o=>o.id!==region.id&&o.kind==='ocr'&&o.glyphs&&!o.angle&&[...o.text].some(ch=>telling(ch)&&!own.some(q=>q.ch===ch))&&new Set([...o.text].filter(ch=>L.mineAll.has(ch))).size>=2).slice(0,24)){
    const line=L.line(o);if(!line)continue;const v=L.judge(line.own,line.base,line.paper,line.fused);if(!v.ok||v.shared<2)continue;
    line.own.forEach((g,i)=>{if(g.space||line.fused[i]||!telling(g.ch)||own.some(q=>q.ch===g.ch))return;const cover=L.even({...g,...line.middles[i]},line.base+v.dy,line.paper);if(cover)own.push({ch:g.ch,cover});});
   }
   if(own.length)for(const ch of lacking){const picked=faceForLetter(ch,[base,...others],L,own,k);if(!picked){if(![base,...others].some(f=>faceHas(f,ch)))far.push(ch);continue;}closeness=Math.max(closeness??0,picked.mismatch);if(picked.mismatch>FACE_LIMIT)far.push(ch);per[ch]=picked.face;}
   if(Object.keys(per).length)drawnFace={...base,per};
   if(poor&&(far.length||!own.length)){poor(far.length?far:lacking);return undefined;}
  }
  const strips=lacking.map((ch,n)=>{const own=drawnFace!.per?.[ch],made=drawnLetters([ch],inked(own?tune?own:{...own,softness:drawnFace!.softness}:drawnFace!),k,paper,'font:'+n);return made&&{id:'font:'+n,...made};});
  if(lacking.length&&strips.every(Boolean)){for(const m of strips){rasters.set(m!.id,m!.raster);library.push(...m!.glyphs);}replan();if(plan)drawn=lacking;}
 }
 if(!plan)return undefined;
 // Whole pixels: a placed piece moves by a whole number of them from where it was cut.
 const startX=Math.max(0,Math.round(plan.startX)),pieces=plan.pieces.map(q=>({...q,x0:Math.round(q.x0),x1:Math.round(q.x1),at:q.to===undefined?undefined:Math.round(q.x0)+Math.round(q.to-q.x0)-startX})),width=pieces.reduce((s,q)=>s+q.x1-q.x0,0);
 // The 300 dpi source scale is fractional in PDF points. Raster bounds and
 // array indices must still be integers; divide by k only for page placement.
 const pad=Math.ceil(k),sidePad=Math.ceil(2*k),rowPad=Math.ceil(8*k);
 let top=Math.max(0,Math.floor(region.top)-pad),bottom=Math.min(H,Math.ceil(region.top+region.height)+pad);const endX=Math.min(W,Math.ceil(Math.max(plan.oldEnd,plan.end,...pieces.map(q=>q.at===undefined?0:startX+q.at+q.x1-q.x0),pieces.some(q=>q.at===undefined)?startX+width:0))+pad);
 // Analyse the whole line plus a margin of rows to see where blobs lead.
 const ax0=Math.max(0,Math.floor(Math.min(region.left,startX))-sidePad),ax1=Math.min(W,Math.max(endX,Math.ceil(region.left+region.width)+sidePad)),ay0=Math.max(0,top-rowPad),ay1=Math.min(H,bottom+rowPad);
 const ctx=raster.getContext('2d',{willReadFrequently:true})!,area=ctx.getImageData(ax0,ay0,ax1-ax0,ay1-ay0),bg=paperOf(ctx,region);
 // Over a gradient the line's one paper colour is not its paper at both ends:
 // there the ground itself passed for ink, and old letters stayed on the page
 // under the new ones. Ink is told from the paper column by column instead.
 const level=levelled(area,bg,Math.max(0,top-1-ay0),Math.min(area.height-1,bottom-ay0));
 const own=ownInk(level,area.width,area.height,bg,top-ay0,bottom-ay0,2);
 // The patch covers the soft rows of the letters it takes off.
 for(let y=0;y<area.height;y++)if((y+ay0<top||y+ay0>=bottom)&&own.subarray(y*area.width,(y+1)*area.width).includes(1)){top=Math.min(top,y+ay0);bottom=Math.max(bottom,y+ay0+1);}
 // Over a drawing: the page's own pixels there, and how strong the line's ink is on plain paper.
 const real=busy?truth.getContext('2d',{willReadFrequently:true})!.getImageData(ax0,ay0,ax1-ax0,ay1-ay0):area,flatInk=hexRgb(region.color||'#000000'),inkStrength=Math.max(40,...[0,1,2].map(n=>Math.abs(flatInk[n]-bg[n])));
 // Soft letters fade below the ink threshold over a pixel or two. That fringe
 // (pixels within two of this line's ink, not ink themselves) goes with its
 // letter: left behind it outlines the old letters, left out it sharpens the
 // new ones. Where letters leave, the paper is the scan's own, noise included:
 // pixels of this line's band away from any ink, not one flat colour (a
 // smooth patch shows on a noisy scan once zoomed in).
 const aw=area.width,ah=area.height,away=(i:number)=>Math.max(Math.abs(level[i*4]-bg[0]),Math.abs(level[i*4+1]-bg[1]),Math.abs(level[i*4+2]-bg[2]));
 const fringe=new Uint8Array(aw*ah),nearInk=new Uint8Array(aw*ah);
 for(let y=0;y<ah;y++)for(let x=0;x<aw;x++){
  const i=y*aw+x;if(away(i)<=16)continue;
  for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=aw||ny>=ah)continue;const j=ny*aw+nx;nearInk[j]=1;if(own[i]&&Math.abs(dx)<=2&&Math.abs(dy)<=2&&away(j)<=16)fringe[j]=1;}
 }
 // The drawing carried on under this line's ink, and the ink's own colour on the page.
 let under:Uint8ClampedArray|undefined,inkTrue=flatInk;
 if(busy){
  const hole=new Uint8Array(aw*ah);for(let y=0;y<ah;y++)for(let x=0;x<aw;x++){const i=y*aw+x;if(!own[i]&&!fringe[i])continue;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(nx>=0&&ny>=0&&nx<aw&&ny<ah)hole[ny*aw+nx]=1;}}
  under=Uint8ClampedArray.from(real.data);inpaint(under,aw,ah,hole);
  const full:number[][]=[[],[],[]];for(let i=0;i<aw*ah;i++)if(own[i]&&away(i)>=inkStrength*.92)for(let n=0;n<3;n++)full[n].push(real.data[i*4+n]);
  if(full[0].length>=8)inkTrue=full.map(v=>v.sort((a,b)=>a-b)[v.length>>1]);
 }
 const grain:number[]=[];for(let y=Math.max(0,top-ay0);y<Math.min(ah,bottom-ay0);y++)for(let x=0;x<aw;x++){const i=y*aw+x;if(!nearInk[i]&&away(i)<=8)grain.push(i);}
 // The paper's own colour where a letter left, column by column: from the
 // rows just above and below the line (each a median of five pixels across),
 // blended down the line, so a gradient or a picture behind the text carries
 // on (one colour for the whole line left a lighter smudge on a pink-to-
 // purple card). The scan's grain is added as each grain pixel's departure
 // from that local colour, never as a colour from elsewhere on the line.
 const r0=Math.max(0,top-1-ay0),r1=Math.min(ah-1,bottom-ay0),edge=(row:number)=>Array.from({length:aw},(_,x)=>[0,1,2].map(c=>{const v:number[]=[];for(let dx=-2;dx<=2;dx++){const xx=Math.max(0,Math.min(aw-1,x+dx));v.push(area.data[(row*aw+xx)*4+c]);}return v.sort((a,b)=>a-b)[2];}));
 const above=edge(r0),below=edge(r1),local=(x:number,y:number,c:number)=>{const f=r1>r0?Math.max(0,Math.min(1,(y-r0)/(r1-r0))):0;return above[x][c]*(1-f)+below[x][c]*f;};
 const paperAt=(x:number,y:number,o:number)=>{
  const ax=Math.max(0,Math.min(aw-1,x-ax0)),ay=y-ay0;
  if(grain.length<64){for(let c=0;c<3;c++)out.data[o+c]=local(ax,ay,c);}
  else{const g=grain[((Math.imul(x,73856093)^Math.imul(y,19349663))>>>0)%grain.length],gx=g%aw,gy=(g-gx)/aw;for(let c=0;c<3;c++)out.data[o+c]=local(ax,ay,c)+area.data[g*4+c]-local(gx,gy,c);}
  out.data[o+3]=255;
 };
 // Borrowed letters may reach below the line box (descenders): the patch grows to fit them.
 const reach=Math.max(0,...pieces.filter(q=>q.source!==undefined).map(q=>Math.ceil((q.y1??0)-(q.baseline??0))-(bottom-baseline)));
 const patchW=Math.max(1,endX-startX),patchH=Math.min(H,bottom+reach)-top,out=new ImageData(patchW,patchH);
 for(let y=0;y<patchH;y++)for(let x=0;x<patchW;x++){
  const o=(y*patchW+x)*4;if(y+top>=ay1)continue;
  const ai=((y+top-ay0)*area.width+(x+startX-ax0));
  if(under){out.data.set((own[ai]||fringe[ai]?under:real.data).subarray(ai*4,ai*4+4),o);out.data[o+3]=255;}
  else if(own[ai]||fringe[ai])paperAt(x+startX,y+top,o);else out.data.set(area.data.subarray(ai*4,ai*4+4),o);
 }
 let x=0;
 for(const q of pieces){
  const w=q.x1-q.x0;if(w<=0)continue;
  if(q.at!==undefined)x=q.at;
  if(q.source!==undefined){
   // Borrowed letter: copy its ink, moved so its baseline sits on this line's baseline.
   const from=rasters.get(q.page??p.id)??raster,dy=Math.round(baseline-(q.baseline??baseline)),sy=Math.max(0,top-dy),sh=Math.min(from.height,top-dy+patchH)-sy;
   // Its paper may differ from this line's (banded table rows): the ink is kept, the paper exchanged.
   const lender=page.find(r=>r.id===q.source),paper=papers.get(q.page+'|'+q.source)??(lender?paperOf(from.getContext('2d',{willReadFrequently:true})!,lender):bg),strength=Math.max(40,...[0,1,2].map(n=>Math.abs(hexRgb(region.color||'#000000')[n]-paper[n])));
   if(sh>0){const src=from.getContext('2d',{willReadFrequently:true})!.getImageData(q.x0,sy,w,sh),offset=sy-(top-dy);
    for(let y=0;y<sh;y++)for(let dx=Math.max(0,-x);dx<w&&x+dx<patchW;dx++){const i=(y*w+dx)*4,dist=Math.max(...[0,1,2].map(n=>Math.abs(src.data[i+n]-paper[n])));if(dist>6&&y+offset<patchH){const o=((y+offset)*patchW+x+dx)*4,cover=Math.min(1,dist/strength);for(let n=0;n<3;n++)out.data[o+n]=under?Math.round(out.data[o+n]+(inkTrue[n]-out.data[o+n])*cover):overBackground(src.data[i+n],cover,paper[n],bg[n]);out.data[o+3]=255;}}}
  }else if(!q.blank)for(let y=0;y<patchH&&y+top<ay1;y++)for(let dx=Math.max(0,-x);dx<w&&x+dx<patchW;dx++){
   const ai=((y+top-ay0)*area.width+(q.x0+dx-ax0));if(!own[ai]&&!fringe[ai])continue;const o=(y*patchW+x+dx)*4;
   // Over a drawing a letter is laid as ink over what is there, not as a square of paper.
   if(under){const cover=Math.min(1,away(ai)/inkStrength);for(let n=0;n<3;n++)out.data[o+n]=Math.round(out.data[o+n]+(inkTrue[n]-out.data[o+n])*cover);}
   else out.data.set(area.data.subarray(ai*4,ai*4+4),o);
  }
  x+=w;
 }
 // A turned patch leaves the pixels it did not change to the page: turned
 // twice they would only come back softer.
 if(f.angle)for(let y=0;y<patchH&&y+top<ay1;y++)for(let u=0;u<patchW;u++){const o=(y*patchW+u)*4,ai=((y+top-ay0)*area.width+(u+startX-ax0))*4;if(out.data[o]===real.data[ai]&&out.data[o+1]===real.data[ai+1]&&out.data[o+2]===real.data[ai+2]&&out.data[o+3]===real.data[ai+3])out.data[o+3]=0;}
 const patch=document.createElement('canvas');patch.width=patchW;patch.height=patchH;patch.getContext('2d')!.putImageData(out,0,0);
 return Object.assign(turnLayer(new FabricImage(patch,{left:startX/k,top:top/k,scaleX:1/k,scaleY:1/k}),lineRegion),{id:uid(),name:`Edited text: ${next.slice(0,40)}`,editedText:next,ocrOriginalBounds:originalFieldBounds(lineRegion),borrowed:plan.pieces.some(q=>q.source!==undefined&&q.source!=='font'&&q.source!=='made'),lent:plan.pieces.some(q=>q.page?.startsWith('sheet:'))?'document':plan.pieces.some(q=>otherPages.some(o=>o.page.id!==p.id&&o.page.id===q.page))?'page':'line',drawn,...(composed.length?{composed}:{}),...(closeness!==undefined?{closeness}:{}),...(aiDrawn.length?{aiDrawn}:{}),...(drawn.length&&drawnFace?{drawnFace:{...drawnFace,score:undefined,draw:undefined},drawnInk:ink}:{})});
}
// A kept sheet as a line of letters on a raster.
async function sheetRaster(sheet:LetterSheet){
 const image=await createImageBitmap(sheet.png),raster=document.createElement('canvas');raster.width=image.width;raster.height=image.height;raster.getContext('2d',{willReadFrequently:true})!.drawImage(image,0,0);image.close();
 const first=sheet.glyphs[0],last=sheet.glyphs[sheet.glyphs.length-1],region={id:'sheet',text:sheet.glyphs.map(g=>g.ch).join(''),left:first.x0,top:0,width:last.x1-first.x0,height:raster.height,size:sheet.height,baseline:sheet.baseline,fontName:'',bold:false,italic:false,color:sheet.color,background:sheet.background,kind:'ocr',glyphs:sheet.glyphs} as TextRegion;
 return {raster,region};
}
type PageBefore={raster:HTMLCanvasElement;edits:{left:number;top:number;width:number;height:number}[]};
const editRects=(c:Canvas)=>c.getObjects().filter(o=>typeof (o as Tagged&{editedText?:string}).editedText==='string'||o instanceof Textbox).map(o=>o.getBoundingRect());
// An image page before its edit is placed; a PDF page is always read from its file.
export const pageBefore=async(c:Canvas,p:Page):Promise<PageBefore|undefined>=>p.source?undefined:{edits:editRects(c),raster:await pageComposite(c,p)};
// The letters of an edited line's lettering, from it and the page's lines
// proven alike, as a sheet to keep for later documents: each character at most
// twice, in alphabetical order. `before`: an image page as it was before the
// edit (`pageBefore`), whose letters the edit now covers. `known`: sheets kept before; one in this very
// lettering is taken in (`instead`). Letters drawn by an edit are never kept.
export async function letterSheet(c:Canvas,p:Page,lineRegion:TextRegion,pageRegions:TextRegion[],known:LetterSheet[]=[],before?:PageBefore):Promise<{sheet:LetterSheet;instead:string[]}|undefined>{
 if(lineRegion.kind!=='ocr'||!lineRegion.glyphs||lineRegion.angle)return undefined;
 const budget=letterScale(lineRegion,p),native=p.source?await pdfScanScale(p.source,p.index):undefined,k=native!==undefined&&native<=budget?native:budget,region=scaledRegion(lineRegion,k);
 const edits=p.source?[]:before?.edits??editRects(c),covered=(r:TextRegion)=>edits.some(b=>b.left<r.left+r.width&&b.left+b.width>r.left&&b.top<r.top+r.height&&b.top+b.height>r.top);
 if(covered(lineRegion))return undefined;
 const others=pageRegions.filter(r=>r.id!==lineRegion.id&&r.kind==='ocr'&&r.glyphs&&!r.angle&&!covered(r)).map(r=>scaledRegion(r,k)),raster=k===1?before?.raster??await pageComposite(c,p):await previewCanvas(p.source!,p.index,k,Math.ceil(p.width*k),Math.ceil(p.height*k));
 if(measuredRaster(raster,region,others).busy)return undefined;
 const cells=lineCells(region.text,region.glyphs!),target=rowInk(raster,region),metrics=lineMetrics(target.rows);if(!cells||!metrics)return undefined;
 const ctx=raster.getContext('2d',{willReadFrequently:true})!,middles=inkMiddles(ctx,region,paperOf(ctx,region),cells);cells.forEach((cell,i)=>Object.assign(cell,middles[i]));
 const base=target.y0+metrics.baseline,L=lettering(raster,region,cells,base);if(!L)return undefined;
 type Kept={ch:string;x0:number;x1:number;y0:number;y1:number;base:number;paper:number[];on:CanvasRenderingContext2D};const kept=new Map<string,Kept[]>();
 const take=(own:{ch:string;space?:boolean}[],m:({i0:number;i1:number}|undefined)[],fused:boolean[],y0:number,y1:number,base:number,paper:number[],on:CanvasRenderingContext2D)=>own.forEach((g,i)=>{const list=kept.get(g.ch)??[];if(g.space||g.ch===UNREAD||fused[i]||!m[i]||list.length>=2)return;kept.set(g.ch,[...list,{ch:g.ch,x0:m[i]!.i0,x1:m[i]!.i1,y0,y1,base,paper,on}]);});
 take(cells,middles,fusedCells(cells),region.top,region.top+region.height,base,L.bg,ctx);
 for(const r of others.slice(0,80)){if(new Set([...r.text].filter(ch=>L.mineAll.has(ch))).size<2||[...r.text].every(ch=>/\s/.test(ch)||(kept.get(ch)?.length??0)>=2))continue;const line=L.line(r);if(!line)continue;const v=L.judge(line.own,line.base,line.paper,line.fused);if(v.ok&&v.shared>=2)take(line.own,line.middles,line.fused,r.top,r.top+r.height,line.base+v.dy,line.paper,ctx);}
 const instead:string[]=[];
 for(const s of known.filter(s=>Math.abs(s.tall-metrics.xHeight)<=2).slice(0,8)){const drawn=await sheetRaster(s).catch(()=>undefined);if(!drawn)continue;const on=drawn.raster.getContext('2d',{willReadFrequently:true})!,line=L.line(drawn.region,on);if(!line)continue;const v=L.judge(line.own,s.baseline,line.paper,line.fused,on);if(!v.ok||v.shared<3)continue;instead.push(s.id);take(line.own,line.middles,line.fused,0,drawn.raster.height,s.baseline+v.dy,line.paper,on);}
 const list=[...kept.values()].flat().sort((a,b)=>a.ch<b.ch?-1:a.ch>b.ch?1:0);if(kept.size<6)return undefined;
 const gap=8,up=Math.ceil(Math.max(...list.map(g=>g.base-g.y0)))+2,down=Math.ceil(Math.max(...list.map(g=>g.y1-g.base)))+2,out=document.createElement('canvas');out.width=list.reduce((n,g)=>n+Math.ceil(g.x1)-Math.floor(g.x0)+gap,gap);out.height=up+down;
 const o=out.getContext('2d',{willReadFrequently:true})!,paper=L.bg,hex=(v:number[])=>'#'+v.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');o.fillStyle=hex(paper);o.fillRect(0,0,out.width,out.height);const glyphs:LetterSheet['glyphs']=[];let x=gap;
 for(const g of list){
  const sx=Math.max(0,Math.floor(g.x0)-2),w=Math.min(g.on.canvas.width,Math.ceil(g.x1)+2)-sx,y0=Math.max(0,Math.floor(g.y0)-1),h=Math.min(g.on.canvas.height,Math.ceil(g.y1)+1)-y0,d=g.on.getImageData(sx,y0,w,h),dy=up-Math.round(g.base)+y0,strength=Math.max(40,...[0,1,2].map(n=>Math.abs(L.ink[n]-g.paper[n])));
  const to=o.getImageData(x-2,dy,w,h);for(let i=0;i<d.data.length;i+=4){const far=Math.max(...[0,1,2].map(n=>Math.abs(d.data[i+n]-g.paper[n])));if(far<=6)continue;for(let n=0;n<3;n++)to.data[i+n]=overBackground(d.data[i+n],Math.min(1,far/strength),g.paper[n],paper[n]);}
  o.putImageData(to,x-2,dy);const wide=Math.ceil(g.x1)-Math.floor(g.x0);glyphs.push({ch:g.ch,x0:x-3,x1:x+wide+3});x+=wide+gap;
 }
 const png=await new Promise<Blob|null>(resolve=>out.toBlob(resolve,'image/png'));if(!png)return undefined;
 return {sheet:{id:uid(),at:Date.now(),glyphs,height:region.height,baseline:up,tall:metrics.xHeight,color:hex(L.ink),background:hex(paper),png},instead};
}
const hexRgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)||0);
