// "Redraw with AI" after a refused edit: who draws the missing letters, what is
// said while and after, and, for a digital PDF's line, the picture that takes
// its place. The page itself is changed by the caller (App.tsx).
import type {Canvas,FabricObject} from 'fabric';
import type {OcrSettings} from './TextDetectionBar';
import type {Page} from './model';
import type {TextRegion} from './text-regions';
import {aiLettersServer,aiDrawnWord,serverDrawer,wordsToDraw,serverHost,type Drawer} from './ai-letters';
import {pdfLineCells,pdfLinePicture,type AiLetters} from './detected-text';
import {planOcrReplacement} from './ocr-replace';
import {removePdfText} from './browser/engine';
import {HOSTED_BUILD} from './build-flags';
// The hosted editions draw in the visitor's browser only: no server to set, nothing uploaded.
export const redrawServer=()=>HOSTED_BUILD?undefined:aiLettersServer();

export type AiRedraw={ai:AiLetters;failed:()=>string;note:(aiDrawn:string[]|undefined,otherwise:string)=>string};
// On the server the user set (they agreed to upload this line; the button names it), else on this computer.
export function aiRedraw(region:TextRegion,status:(text:string)=>void,stop:AbortSignal):AiRedraw{
 const server=redrawServer(),where=server?` (${serverHost(server)})`:' on this device';let failed='';
 const drawer:Drawer=server?serverDrawer(server):async(style,styleText,asked)=>(await import('./browser/emuru')).drawHere(style,styleText,asked,{signal:stop,onProgress:p=>status(p.loaded<p.total?`Loading the AI letters model (first use)… ${Math.round(100*p.loaded/p.total)}%`:`Redrawing “${asked}” with AI letters${where}…`)});
 const ai:AiLetters=async(style,lacking,wanted)=>{
  const asked=wordsToDraw(wanted,lacking);if(!asked){failed='the words to redraw are too long for the AI letters model (24 characters at most).';return undefined;}
  status(`Redrawing “${asked}” with AI letters${where}…`);
  try{
   const made=await aiDrawnWord(drawer,style,region.original??region,asked);
   if(made&&'read' in made){failed=made.read?`the AI letters model was asked for “${asked}”, but its drawing reads “${made.read}”.`:`the AI letters model did not draw “${asked}” legibly in this lettering.`;return undefined;}
   failed=made?`the AI letters model drew “${asked}”, but its letters could not be fitted into this line.`:`the AI letters model drew nothing for “${asked}” in this lettering.`;return made;
  }catch(e){if(stop.aborted){failed='you stopped the redraw.';return undefined;}failed=`${server?'the AI letters server could not be reached':'the AI letters model could not run'} (${e instanceof Error?e.message:String(e)}).`;return undefined;}
 };
 return {ai,failed:()=>failed,note:(aiDrawn,otherwise)=>{const letters=[...new Set(aiDrawn)];return letters.length?`The line keeps its own letters; ${letters.map(ch=>`“${ch}”`).join(', ')} ${letters.length>1?'were':'was'} redrawn in its lettering by AI letters${where}. Undo restores the original.`:otherwise;}};
}

// A digital PDF's line whose font lacks a letter: its own letters with the
// missing ones redrawn, as a picture, and the PDF without its stored text (the
// new text is stored invisibly on export, for search and copy). Undefined when
// the line's letters cannot be told apart; a LetteringError when it cannot be drawn.
export async function redrawnPdfLine(c:Canvas,page:Page&{source:string},region:TextRegion,text:string,{regions,settings,autoFont,ai}:{regions:TextRegion[];settings:OcrSettings;autoFont:boolean;ai:AiLetters}):Promise<{picture:FabricObject;source:{id:string;data:string};aiDrawn:string[]}|undefined>{
 const [line,...others]=await pdfLineCells(page,region,regions);if(!line)return undefined;
 const lines=[line,...others],plan=await planOcrReplacement(c,page,[{region:line,text}],{settings,pageRegions:lines,others:lines,letters:true,autoFont,ai}),made:unknown[]=[];await plan.apply(made);
 const picture=await pdfLinePicture(page,line,made[0] as Parameters<typeof pdfLinePicture>[2]);
 return {picture,source:await removePdfText(page.source,page.index,region.id),aiDrawn:plan.aiDrawn};
}
