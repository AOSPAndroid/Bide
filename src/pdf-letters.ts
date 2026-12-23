// A digital PDF's line whose own font lacks a letter: only that letter is
// added, from the closest font Bide carries (browser/pdf-donor.ts), so the
// line stays real text. The font's own family or its metric twin first, then
// the common document faces; each is judged on the PDF's own letters.
import {replacePdfText} from './browser/engine';
import {bundledFonts} from './font-catalog';
import {familyWeights,baseFamily} from './font-weights';
import {bundledFaces} from './fonts';
import {sameFamily,fallbackFont,type TextRegion} from './text-regions';

const COMMON=['Liberation Sans','Carlito','Open Sans','Roboto','Inter','Lato','Source Sans 3','Montserrat','Liberation Serif','Caladea','PT Serif','Lora','Merriweather','Liberation Mono','Cousine','Cutive Mono','Courier Prime','Roboto Mono'];
export async function addMissingLetters(source:string,index:number,region:TextRegion,text:string){
 const names=bundledFonts.map(f=>f.family),first=sameFamily(region.fontName,names)??fallbackFont(region.fontName,names),near=[first,baseFamily(first)];
 const italic=region.italic||/italic|oblique/i.test(region.fontName),faces=(families:string[])=>bundledFaces(families,region.bold,italic);
 const sure=await replacePdfText(source,index,region.id,text,await faces(near),.1);if('data' in sure)return sure;
 return replacePdfText(source,index,region.id,text,await faces([...near,...familyWeights(baseFamily(first)).map(w=>w.family),...COMMON]));
}
export const addedNote=(added:{letters:string[];font:string})=>`Edited in the PDF's own font; only ${added.letters.map(ch=>`“${ch}”`).join(', ')}, which it does not have, ${added.letters.length>1?'are':'is'} added from ${added.font}. The line stays text. Undo restores the original.`;
