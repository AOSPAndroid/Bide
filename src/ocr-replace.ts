// Replacing detected image text: each line is rebuilt from the image's own
// letters when requested. A substitute font is used only in explicit font mode.
import type {Canvas,FabricObject} from 'fabric';
import type {Textbox} from './text-appearance';
import type {Page} from './model';
import type {TextRegion} from './text-regions';
import type {OcrSettings} from './TextDetectionBar';
import {detectedTextbox,matchedDetectedTextbox,coverOcrText,pageInkLevel,glyphEditPatch,fitOneLine,rightAligned,spacedText,type LetterSource,type LetterFace,type AiLetters,letterEditBlocker,letterSheet,pageBefore} from './detected-text';
import {letterSheets,saveSheet,lettersKept} from './letter-store';
// (`font`: the page's own closest font, read from all its lines: a short line alone may point elsewhere.)
const facesWith=(font:string)=>async(raster:HTMLCanvasElement,region:TextRegion,regions:TextRegion[],face:LetterFace)=>(await import('./browser/ocr-appearance')).otherLetterFaces(raster,region,regions,face,font?[font]:[]);

// Where borrowed letters stood: another line of the page, another page, or an earlier document (letter-store.ts).
export type Lent='line'|'page'|'document';
export type OcrEdit={region:TextRegion;text?:string};
// An edit the line's own letters cannot rebuild: nothing changes, and the
// reason says why (which letters the line lacks, or that it has none to reuse).
export class LetteringError extends Error{
 constructor(readonly reason:string){super(`Cannot preserve the original lettering for this edit: ${reason} Nothing was changed. Choose New font explicitly to allow a replacement font.`);}
}

// (A face that fits the line only roughly was fitted softer than the line is, to make up for its shapes: its letters are drawn no softer than the line was measured.)
const faceSoftness=(made:{text:Textbox;score?:number},region:TextRegion)=>(made.score??0)>=.9?made.text.textSoftness??0:Math.min(made.text.textSoftness??0,region.blur??0);

// Everything is rendered before the page is touched; `apply` then adds the
// result to the page's serialized objects (clearing the background under
// font-rendered lines first), so the caller can commit it as one undo step.
// `mix` (a single edit set in a font): the line keeps its own letters, and
// only those the page cannot lend are drawn in the matched face; the whole
// line is set in the font when that cannot be done.
// `fill` (a letters edit): letters found nowhere are drawn in the closest face,
// each judged on the page's letters most like it; refused when none comes close.
// `otherPages`: the document's other pages as read. `recall`: letters kept from
// earlier documents may lend, and this page's are kept (`remember`).
export async function planOcrReplacement(c:Canvas,page:Page,items:OcrEdit[],{settings,pageRegions,others,letters,autoFont,mix=true,rule=true,fill=false,recall=false,otherPages=[],redraw,ai}:{ai?:AiLetters;fill?:boolean;recall?:boolean;settings:OcrSettings;pageRegions:TextRegion[];others:TextRegion[];letters:boolean;autoFont:boolean;otherPages?:LetterSource[];mix?:boolean;rule?:boolean;redraw?:{face:LetterFace;ink:number}}){
 const patches:FabricObject[]=[],fonts:OcrEdit[]=[],edits:{region:TextRegion;text?:string;layer:string;letters:boolean}[]=[],drawn:string[]=[],aiDrawn:string[]=[],composed:string[]=[];let borrowed=0,closeness:number|undefined,lent:Lent='line';
 const sheets=recall?letterSheets:undefined,note=(patch:FabricObject)=>{const p=patch as FabricObject&{lent?:Lent;drawn?:string[];composed?:string[];closeness?:number};drawn.push(...p.drawn??[]);composed.push(...p.composed??[]);if(p.lent&&p.lent!=='line')lent=p.lent;if(p.closeness!==undefined)closeness=Math.max(closeness??0,p.closeness);};
 for(const item of items){
  if(letters){
   // Back to the text as read: the field shows the original again (no layer).
   if(item.text===item.region.text){edits.push({region:item.region,text:item.text,layer:'',letters:true});continue;}
   // Neighbouring lines may use another face or weight: a letter this line
   // lacks is taken only from a line of the page verified to be in the same
   // lettering (letter-match.ts), never from unverified lettering.
   // The matched face is only a ruler here (where letters laid by their ink
   // go): every pixel is the page's own.
   const face=rule&&(items.length===1||fill&&letterEditBlocker(item.region,item.text??'').includes('not appear'))&&item.text!==undefined?async():Promise<LetterFace|undefined>=>{try{const made=await matchedDetectedTextbox(item.region,c,page,pageRegions,{ocrFont:settings.font,ocrStyle:settings.style,matchBlur:settings.matchBlur,autoFont,appearanceRegions:others});return 'score' in made?{family:made.text.fontFamily,weight:made.text.fontWeight,style:made.text.fontStyle,size:made.text.fontSize,fill:String(made.text.fill),softness:fill?faceSoftness(made,item.region):0,charSpacing:made.text.charSpacing,scaleX:made.text.scaleX,score:made.score as number,draw:fill&&settings.background!=='transparent'}:undefined;}catch{return undefined;}}:undefined;
   let far:string[]=[];
   const patch=item.text!==undefined?await glyphEditPatch(c,page,item.region,item.text,pageRegions,otherPages,face,{ai,sheets,otherFaces:facesWith(settings.font),poor:l=>{far=l;}}):undefined;
   if(!patch)throw new LetteringError(letterEditBlocker(item.region,item.text??item.region.text)+(far.length?` No font here comes close enough to these letters to draw ${far.map(ch=>`“${ch}”`).join(', ')}.`:''));
   note(patch);patches.push(patch);if((patch as FabricObject&{borrowed?:boolean}).borrowed)borrowed++;aiDrawn.push(...((patch as FabricObject&{aiDrawn?:string[]}).aiDrawn??[]));edits.push({region:item.region,text:item.text,layer:(patch as FabricObject&{id:string}).id,letters:true});
  }else fonts.push(item);
 }
 const transparent=fonts.length>0&&settings.background==='transparent';
 if(transparent&&page.source)throw new Error('Unlock Original PDF first to clear scanned text to transparency.');
 // Explicit single font edits keep the native-pixel
 // appearance fit and its edge-clarity guard. Bulk conversion stays crisp and
 // uses the scan's suggested face without re-ranking every line on the page.
 const single=items.length===1&&items[0].text!==undefined,pageInk=!single&&settings.style==='auto'?await pageInkLevel(pageRegions,settings.font):undefined,texts:Textbox[]=[];
 const whole:OcrEdit[]=[];let fit:number|undefined;
 for(const item of fonts){
  // The same edit again with its drawn letters as the user set them (softness, ink): no matching, the face as stored.
  if(redraw&&single){
   const patch=await glyphEditPatch(c,page,item.region,item.text!,pageRegions,[],redraw.face,{tune:false,ink:redraw.ink});
   if(!patch)throw new Error('These letters cannot be drawn with that setting (too soft or too pale for their size). The edit is unchanged.');
   patches.push(patch);drawn.push(...((patch as FabricObject&{drawn?:string[]}).drawn??[]));edits.push({region:item.region,text:item.text,layer:(patch as FabricObject&{id:string}).id,letters:true});continue;
  }
  const made=single
  ?await matchedDetectedTextbox(item.region,c,page,pageRegions,{ocrFont:settings.font,ocrStyle:settings.style,matchBlur:settings.matchBlur,autoFont,appearanceRegions:others})
  :await detectedTextbox(item.region,{ocrFont:settings.font,ocrStyle:settings.style,pageInk,matchBlur:false});
  const {text}=made,score='score' in made?made.score as number:undefined;
  fit=score;
  if(single&&mix&&item.text!==item.region.text&&settings.background!=='transparent'){
   const patch=await glyphEditPatch(c,page,item.region,item.text!,pageRegions,otherPages,{family:text.fontFamily,weight:text.fontWeight,style:text.fontStyle,size:text.fontSize,fill:String(text.fill),softness:faceSoftness({text,score},item.region),scaleX:text.scaleX,charSpacing:text.charSpacing,score},{sheets,otherFaces:facesWith(settings.font)}).catch(()=>undefined);
   if(patch){patches.push(patch);note(patch);edits.push({region:item.region,text:item.text,layer:(patch as FabricObject&{id:string}).id,letters:true});continue;}
  }
  whole.push(item);
  if(item.text!==undefined&&item.text!==item.region.text){
   // A right-aligned line (an amount in a column) keeps its right edge when its length changes.
   const before=text.calcTextWidth(),right=!item.region.angle&&rightAligned(item.region,pageRegions);
   text.set({text:spacedText(item.region,item.text)});fitOneLine(text);
   if(right)text.set({left:text.left-(text.calcTextWidth()-before)});
  }texts.push(text);edits.push({region:item.region,text:item.text,layer:(text as Textbox&{id:string}).id,letters:false});}
  // A whole line set in a font over a drawing (ink-flatten.ts): only the old
 // letters' ink is taken off the page, so the drawing behind the line stays.
 // On plain paper or a gradient the chosen background mode covers the line
 // as before: there, erasing letter by letter left a faint halo of the old
 // letters on soft scans (20 font edits of the benchmark read heavy).
 const erasers:FabricObject[]=[],covered:OcrEdit[]=[];
 for(const item of whole){
  const eraser=single&&settings.background==='sampled'?await glyphEditPatch(c,page,item.region,'',pageRegions,[],undefined,{overDrawingOnly:true}).catch(()=>undefined):undefined;
  if(eraser)erasers.push(Object.assign(eraser,{name:'Text background patch',editedText:undefined,ocrOriginalBounds:undefined,borrowed:undefined,drawn:undefined}));else covered.push(item);
 }
 // This page's letters, kept for later documents (letter-store.ts); called once the edit is on the page.
 const before=recall&&lettersKept()?await pageBefore(c,page).catch(()=>undefined):undefined;
 const remember=async()=>{if(!recall||!lettersKept())return;const item=items.find(i=>i.text!==undefined&&i.text!==i.region.text);if(!item)return;try{const made=await letterSheet(c,page,item.region,pageRegions,await letterSheets(),before);if(made)await saveSheet(made.sheet,made.instead);}catch{}};
 return {letters:patches.length,fonts:texts.length,borrowed,lent,drawn,composed,closeness,aiDrawn,remember,fit,face:texts[0]?.fontFamily as string|undefined,transparent,edits,
  async apply(objects:unknown[],onProgress?:(fraction:number)=>void){
   if(covered.length)await coverOcrText(c,page,covered.map(f=>f.region),objects,{mode:settings.background,color:settings.color,padding:settings.padding,others,onProgress});
   objects.push(...erasers.map(p=>p.toObject()),...patches.map(p=>p.toObject()),...texts.map(t=>t.toObject()));
  }};
}

// Toast after a letters-first edit.
// `borrowed`: edits that took a letter from another line of the page.
const named=(l:string[])=>[...new Set(l)].map(ch=>`“${ch}”`).join(', ');
export const lettersNote=(letters:number,_fonts:number,borrowed=0,drawn:string[]=[],composed:string[]=[],_face?:string,_ai?:string[],lent:Lent='line')=>{
 if(!letters)return 'No text was changed.';
 const made=composed.length?` ${named(composed)} ${new Set(composed).size>1?'were':'was'} built from pieces of them.`:'';
 if(drawn.length)return `The line keeps its own letters; only ${named(drawn)} ${new Set(drawn).size>1?'are':'is'} drawn in the matched font.${made} Select the edit to adjust their softness and ink. Undo restores the original.`;
 return `Edited with the image's own letters${borrowed?` (a missing one came from ${lent==='document'?'an earlier document, kept on this device,':lent==='page'?'another page':'another line'} in the same lettering)`:''}.${made} Undo restores the original.`;
};
