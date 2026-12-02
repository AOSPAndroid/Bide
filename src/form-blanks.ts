// Blanks of a printed form: a run of leader dots or underscores where a
// value is written by hand ("NOM : ……………", "Prénom ________"). A word
// processor types them as ordinary text, so a click on one used to open the
// dialog that rewrites the line, dots and all. A blank gets a text box laid
// on it instead, in the size and colour of its label, and the dots stay.
import type {TextRegion} from './text-regions';

const LEADER=/[.…_·‥⋯]/u;
// At least four leader characters in a row (three dots end a sentence).
const RUN=/[.…_·‥⋯]{4,}(?:[  ]*[.…_·‥⋯]+)*/gu;

// `whole`: the line ends with its blank (only its label before it).
export type Blank={left:number;top:number;width:number;height:number;baseline:number;size:number;color:string;fontName:string;whole:boolean};

// The longest run of leaders in the line, in page units, or undefined.
export function blankOf(region:TextRegion,regions:readonly TextRegion[]=[]):Blank|undefined{
 const chars=Array.from(region.text);let best:{start:number;end:number}|undefined;
 for(const m of region.text.matchAll(RUN)){const start=Array.from(region.text.slice(0,m.index)).length,end=start+Array.from(m[0]).length;if(!best||end-start>best.end-best.start)best={start,end};}
 if(!best)return undefined;
 // Whole: the line ends with its blank (a label, then dots); a click on it
 // fills it. Text after the dots (a table of contents' page number) is not.
 const whole=chars.slice(best.end).every(ch=>/\s/u.test(ch));
 let x0=region.left,x1=region.left+region.width;
 if(region.kind==='pdf'&&region.quads&&region.quads.length===chars.length){
  const span=region.quads.slice(best.start,best.end).flatMap(q=>[q[0],q[2],q[4],q[6]]);if(span.length){x0=Math.min(...span);x1=Math.max(...span);}
 }else if(region.kind==='ocr'&&region.glyphs){
  // Glyphs are the line's characters without its spaces.
  const ink=(n:number)=>chars.slice(0,n).filter(ch=>!/\s/u.test(ch)).length,inRun=region.glyphs.slice(ink(best.start),ink(best.end));
  if(inRun.length===ink(best.end)-ink(best.start)&&inRun.every(g=>LEADER.test(g.ch))){x0=Math.min(...inRun.map(g=>g.x0));x1=Math.max(...inRun.map(g=>g.x1));}
  else if(!whole)return undefined;
 }else if(!whole)return undefined;
 // The label: the line's own text before the run, else the nearest text to
 // its left on the same line (Word sets "NOM :" in bold, the dots apart).
 const middle=region.top+region.height/2,label=best.start>0&&chars.slice(0,best.start).some(ch=>!/\s/u.test(ch)&&!LEADER.test(ch))?region:regions.filter(r=>r!==region&&!blankOf(r)&&r.left+r.width<=x0+1&&Math.abs(r.top+r.height/2-middle)<Math.max(r.height,region.height)*.6).sort((a,b)=>b.left+b.width-(a.left+a.width))[0];
 const size=label?.size??region.size,baseline=region.baseline??region.top+region.height*.8;
 return {left:x0,top:baseline-size,width:Math.max(x1-x0,size*2),height:size*1.25,baseline,size,color:label?.color??region.color,fontName:(label??region).fontName,whole};
}
