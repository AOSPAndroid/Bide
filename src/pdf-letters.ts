// A digital PDF's line whose own font lacks a letter: only that letter is
// added, from the closest font there is (browser/pdf-donor.ts), so the line
// stays real text. The font's own family first (carried by Bide, added by the
// user, or downloaded by the name the PDF gives), or its metric twin; then the
// common document faces and the open fonts of the same shapes. Each is judged
// on the PDF's own letters. Only font files are requested, never the document.
import {replacePdfText} from './browser/engine';
import {bundledFonts} from './font-catalog';
import {familyWeights,baseFamily} from './font-weights';
import {bundledFaces} from './fonts';
import {ownFontFiles,restoreFonts} from './extra-fonts';
import {WEB_FONTS,fontIndex,shortlist,webFontFile} from './web-fonts';
import type {DonorFile} from './browser/pdf-donor';
import {sameFamily,fallbackFont,type TextRegion} from './text-regions';

const COMMON=['Liberation Sans','Carlito','Open Sans','Roboto','Inter','Lato','Source Sans 3','Montserrat','Liberation Serif','Caladea','PT Serif','Lora','Merriweather','Liberation Mono','Cousine','Cutive Mono','Courier Prime','Roboto Mono'];
const base64=(bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
// The weight a PDF font's name gives ("Raleway-SemiBold"), else by whether the line is bold.
export function namedWeight(name:string,bold:boolean){
 const n=name.replace(/^[A-Z]{6}\+/,'');
 return /semi-?bold|demi/i.test(n)?600:/(extra|ultra)-?bold/i.test(n)?800:/black|heavy/i.test(n)?900:/medium/i.test(n)?500:/(extra|ultra)-?light/i.test(n)?200:/thin|hairline/i.test(n)?100:/light/i.test(n)?300:bold?700:400;
}
export async function addMissingLetters(source:string,index:number,region:TextRegion,text:string){
 const names=bundledFonts.map(f=>f.family),own=sameFamily(region.fontName,names),first=own??fallbackFont(region.fontName,names),near=[first,baseFamily(first)];
 const italic=region.italic||/italic|oblique/i.test(region.fontName),style=region.bold?italic?'BoldItalic':'Bold':italic?'Italic':'Regular',weight=namedWeight(region.fontName,region.bold),faces=(families:string[])=>bundledFaces(families,region.bold,italic);
 const file=(family:string,got:{bytes:Uint8Array;variable:boolean}):DonorFile=>({family,style,data:base64(got.bytes),...(got.variable?{weight}:{})});
 // The user's own fonts, and the open font the PDF names when Bide does not carry it.
 await restoreFonts();const yours=ownFontFiles(style).map(f=>file(f.family,f)),web=WEB_FONTS&&!italic?await fontIndex():undefined;
 const fetched=async(families:NonNullable<typeof web>['families'])=>(await Promise.all(families.map(async f=>{const got=await webFontFile(web!,f,style);return got?[file(f.family,got)]:[];}))).flat();
 const name=!own&&web?sameFamily(region.fontName.replace(/_?\d+pt/i,''),web.families.map(f=>f.family)):undefined;
 const likely=[...await faces(near),...yours,...web?await fetched(web.families.filter(f=>f.family===name)):[]];
 const sure=await replacePdfText(source,index,region.id,text,likely,.1);if('data' in sure)return sure;
 // By shape: the open fonts whose letters look most like the PDF's.
 const shapes=(sure.shapes??[]).map(s=>({ch:s.ch,d:{cells:Uint8Array.from(s.cells),aspect:s.aspect}})),picks=web?shortlist(web,shapes,6,f=>f===name||names.includes(f),undefined):[];
 return replacePdfText(source,index,region.id,text,[...likely,...await faces([...familyWeights(baseFamily(first)).map(w=>w.family),...COMMON].filter(f=>!near.includes(f))),...await fetched(picks.map(p=>p.family))]);
}
export const addedNote=(added:{letters:string[];font:string})=>`Edited in the PDF's own font; only ${added.letters.map(ch=>`“${ch}”`).join(', ')}, which it does not have, ${added.letters.length>1?'are':'is'} added from ${added.font}. The line stays text. Undo restores the original.`;
