// One weight of a variable TrueType font, as a small static font holding only
// the characters asked for. Open fonts mostly come as one file with every
// weight in it, and MuPDF draws such a file at its default weight only (Thin
// for Raleway and Montserrat). fontkit moves the outlines to the weight; the
// tables a renderer needs are written here.
import fontkit from '@pdf-lib/fontkit';

type Command={command:string;args:number[]};
type FkGlyph={id:number;advanceWidth:number;path:{commands:Command[]}};
type FkFont={unitsPerEm:number;ascent:number;descent:number;variationAxes?:Record<string,{min:number;max:number;default:number}>;getVariation:(axes:Record<string,number>)=>FkFont;hasGlyphForCodePoint:(cp:number)=>boolean;glyphForCodePoint:(cp:number)=>FkGlyph;layout:(s:string)=>{positions:{xAdvance:number}[];glyphs:{advanceWidth:number}[]}};
type Point={x:number;y:number;on:boolean};

function contours(commands:Command[]):Point[][]|undefined{
 const out:Point[][]=[];
 for(const {command,args} of commands){
  const at=(i:number,on:boolean)=>({x:Math.round(args[i]),y:Math.round(args[i+1]),on}),last=out[out.length-1];
  if(command==='moveTo')out.push([at(0,true)]);else if(command==='lineTo')last?.push(at(0,true));else if(command==='quadraticCurveTo')last?.push(at(0,false),at(2,true));else if(command!=='closePath')return undefined;
 }
 // A closed contour comes back to its first point, which is written once.
 for(const c of out){const a=c[0],b=c[c.length-1];if(c.length>1&&b.on&&a.x===b.x&&a.y===b.y)c.pop();}
 return out.filter(c=>c.length>1);
}
class Bytes{
 v:number[]=[];
 u8(...n:number[]){for(const x of n)this.v.push(x&255);return this;}
 u16(...n:number[]){for(const x of n)this.v.push(x>>8&255,x&255);return this;}
 u32(...n:number[]){for(const x of n)this.v.push(x>>>24&255,x>>>16&255,x>>>8&255,x&255);return this;}
}
const boxOf=(p:Point[])=>[Math.min(...p.map(q=>q.x)),Math.min(...p.map(q=>q.y)),Math.max(...p.map(q=>q.x)),Math.max(...p.map(q=>q.y))];

// Undefined: not a variable font with a weight axis, or outlines of another kind.
export function weightInstance(bytes:Uint8Array,weight:number,chars:string[]):{bytes:Uint8Array;shaper:FkFont}|undefined{
 const source=fontkit.create(bytes) as unknown as FkFont,axis=source.variationAxes?.wght;if(!axis)return undefined;
 const font=source.getVariation({wght:Math.min(axis.max,Math.max(axis.min,weight))});
 const points=[...new Set(chars.map(ch=>ch.codePointAt(0)!))].filter(cp=>cp<0x10000&&source.hasGlyphForCodePoint(cp)).sort((a,b)=>a-b);if(!points.length)return undefined;
 const glyf=new Bytes(),loca:number[]=[0,0],widths:number[]=[Math.round(font.unitsPerEm/2)],lefts:number[]=[0],all:number[][]=[];let most=0,parts=0;
 for(const cp of points){
  const glyph=font.glyphForCodePoint(cp),shape=contours(glyph.path.commands);if(!shape)return undefined;
  const flat=shape.flat();widths.push(Math.max(0,Math.round(glyph.advanceWidth)));
  if(flat.length){
   const box=boxOf(flat);all.push(box);lefts.push(box[0]);most=Math.max(most,flat.length);parts=Math.max(parts,shape.length);
   glyf.u16(shape.length,...box);let end=-1;for(const c of shape)glyf.u16(end+=c.length);glyf.u16(0).u8(...flat.map(p=>+p.on));
   for(const k of ['x','y'] as const){let prev=0;for(const p of flat){glyf.u16(p[k]-prev);prev=p[k];}}
   while(glyf.v.length%4)glyf.u8(0);
  }else lefts.push(0);
  loca.push(glyf.v.length);
 }
 const n=points.length+1,box=all.length?[Math.min(...all.map(b=>b[0])),Math.min(...all.map(b=>b[1])),Math.max(...all.map(b=>b[2])),Math.max(...all.map(b=>b[3]))]:[0,0,0,0],up=Math.round(font.ascent),down=Math.round(font.descent);
 // One segment a character, then the closing one (cmap format 4).
 const segs=n,power=Math.floor(Math.log2(segs)),range=2*2**power,cmap=new Bytes().u16(0,1,3,1).u32(12).u16(4,16+8*segs,0,2*segs,range,power,2*segs-range,...points,0xffff,0,...points,0xffff,...points.map((cp,i)=>i+1-cp),1,...Array<number>(segs).fill(0));
 const tables:[string,Bytes][]=[
  ['cmap',cmap],['glyf',glyf],
  ['head',new Bytes().u32(0x10000,0x10000,0,0x5f0f3cf5).u16(3,font.unitsPerEm).u32(0,0,0,0).u16(...box,0,8,2,1,0)],
  ['hhea',new Bytes().u32(0x10000).u16(up,down,0,Math.max(...widths),box[0],0,box[2],1,0,0,0,0,0,0,0,n)],
  ['hmtx',new Bytes().u16(...widths.flatMap((w,i)=>[w,lefts[i]]))],['loca',new Bytes().u32(...loca)],
  ['maxp',new Bytes().u32(0x10000).u16(n,most,parts,0,0,1,0,0,0,0,0,0,0,0)],['post',new Bytes().u32(0x30000,0,0,0,0,0,0,0)]];
 const dir=new Bytes(),top=Math.floor(Math.log2(tables.length)),search=16*2**top,sum=(v:number[])=>{let s=0;for(let i=0;i<v.length;i+=4)s=(s+((v[i]<<24|(v[i+1]??0)<<16|(v[i+2]??0)<<8|(v[i+3]??0))>>>0))>>>0;return s;};
 dir.u32(0x10000).u16(tables.length,search,top,16*tables.length-search);let at=12+16*tables.length;
 for(const [tag,b] of tables){dir.u8(...Array.from(tag,c=>c.charCodeAt(0))).u32(sum(b.v),at,b.v.length);at+=b.v.length+3&~3;}
 const out=new Uint8Array(at);out.set(dir.v);let pos=dir.v.length;for(const [,b] of tables){out.set(b.v,pos);pos+=b.v.length+3&~3;}
 return {bytes:out,shaper:font};
}
