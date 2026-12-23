// Letters a page lacks, put together from pieces of letters it has: an "é"
// from its "e" and the accent of an "à"-like neighbour with the same mark, a
// ":" from two full stops, an "e" from an "é" without its accent. Works on
// ink coverage only, so it can be tested without a browser. Whatever cannot
// be told apart (an accent run into its letter on a soft scan) gives nothing.

// Ink of one letter, 0-1 (a little over where it is darker than the line's ink), rows from the line's: `base` is the row of the baseline.
export type Ink={data:Float32Array;width:number;height:number;base:number};
type Part=Ink&{box:Box};type Box={x0:number;x1:number;y0:number;y1:number};

const ABOVE='̀́̂̃̈̊̌';
const LETTERS=[...'aceghijlnorstuyzACEGHIJLNORSTUYZ'].flatMap(b=>[...ABOVE].flatMap(m=>{const c=(b+m).normalize('NFC');return Array.from(c).length===1?[c]:[];}));
const marked=(ch:string)=>{const d=Array.from(ch.normalize('NFD'));return d.length===2&&ABOVE.includes(d[1])?{base:d[0],mark:d[1]}:undefined;};
const upper=(ch:string)=>ch!==ch.toLowerCase();
const withMark=(mark:string,like:string)=>LETTERS.filter(c=>marked(c)!.mark===mark&&upper(c)===upper(like));
const onBase=(base:string)=>LETTERS.filter(c=>marked(c)!.base===base);
// Two of the same sign side by side.
const DOUBLE:Record<string,string>={'”':'’','“':'‘','"':"'",'»':'›','«':'‹'};

// The characters `ch` could be built from (all of them, to look for on the page).
export function pieceLetters(ch:string):string[]{
 const m=marked(ch);
 if(m)return [...new Set([m.base,...onBase(m.base),...withMark(m.mark,ch)])].filter(c=>c!==ch);
 if(ch===':')return ['.',';'];if(ch===';')return ['.',',',':'];
 if(ch==='.')return [':','…','!','?'];if(ch===',')return [';','’'];if(ch==='…')return ['.'];if(ch==='’')return [',','”'];
 if(DOUBLE[ch])return [DOUBLE[ch]];
 return ch==='i'||ch==='j'?[]:onBase(ch);
}

// The separate blobs of ink, top to bottom, each with the soft pixels nearest to it. Specks are left out.
export function blobs(ink:Ink):Part[]{
 const {width:w,height:h,data}=ink,id=new Int16Array(w*h).fill(-1),mass:number[]=[],queue:number[]=[];
 for(let s=0;s<w*h;s++){
  if(id[s]>=0||data[s]<.35)continue;const n=mass.length;let m=0;const todo=[s];id[s]=n;
  while(todo.length){const i=todo.pop()!,x=i%w,y=(i-x)/w;m+=data[i];queue.push(i);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const u=x+dx,v=y+dy,j=v*w+u;if(u<0||v<0||u>=w||v>=h||id[j]>=0||data[j]<.35)continue;id[j]=n;todo.push(j);}}
  mass.push(m);
 }
 // Soft edges go to the blob they touch first.
 for(let q=0;q<queue.length;q++){const i=queue[q],x=i%w,y=(i-x)/w;for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const u=x+dx,v=y+dy,j=v*w+u;if(u<0||v<0||u>=w||v>=h||id[j]>=0||data[j]<=.02)continue;id[j]=id[i];queue.push(j);}}
 const total=mass.reduce((a,b)=>a+b,0);
 return mass.flatMap((m,n)=>{
  if(m<total*.03)return [];
  const out=new Float32Array(w*h),box={x0:w,x1:0,y0:h,y1:0};
  for(let i=0;i<w*h;i++)if(id[i]===n){out[i]=data[i];if(data[i]>=.35){const x=i%w,y=(i-x)/w;box.x0=Math.min(box.x0,x);box.x1=Math.max(box.x1,x+1);box.y0=Math.min(box.y0,y);box.y1=Math.max(box.y1,y+1);}}
  return [{data:out,width:w,height:h,base:ink.base,box}];
 }).sort((a,b)=>a.box.y0-b.box.y0);
}
const mid=(b:Box)=>(b.x0+b.x1)/2;
// Parts laid together, each moved by whole pixels (`dy` against the baseline).
function lay(parts:{part:Part;dx:number;dy:number}[]):Ink{
 const at=parts.map(({part,dx,dy})=>({part,dx:Math.round(dx),dy:Math.round(dy)}));
 const left=Math.min(...at.map(a=>a.dx)),right=Math.max(...at.map(a=>a.dx+a.part.width)),up=Math.max(...at.map(a=>a.part.base-a.dy)),down=Math.max(...at.map(a=>a.part.height-a.part.base+a.dy));
 const width=right-left,height=up+down,data=new Float32Array(width*height);
 for(const {part,dx,dy} of at)for(let y=0;y<part.height;y++)for(let x=0;x<part.width;x++){const v=part.data[y*part.width+x];if(!v)continue;const i=(y-part.base+dy+up)*width+x+dx-left;data[i]=Math.max(data[i],v);}
 return {data,width,height,base:up};
}
const alone=(p:Part)=>lay([{part:p,dx:0,dy:0}]);

// `ch` built from the letters `get` can give (undefined for one the page does
// not have standing clear). `xHeight`: of the line's lowercase letters, in
// rows, where they show it (the upper dot of a colon reaches it).
export function composeLetter(ch:string,get:(c:string)=>Ink|undefined,xHeight?:number):Ink|undefined{
 const cut=(c:string,n:number)=>{const ink=get(c);if(!ink)return undefined;const b=blobs(ink);return b.length===n?b:undefined;};
 const first=<T,>(list:string[],f:(c:string)=>T|undefined)=>{for(const c of list){const v=f(c);if(v)return v;}return undefined;};
 const dots=(c:string)=>c==='i'||c==='j'?1:0;
 // An accented letter in two: its mark, and the letter under it.
 const split=(c:string)=>{const two=marked(c)!.mark==='̈'?3:2,b=cut(c,two);if(!b)return undefined;const body=b[b.length-1],marks=b.slice(0,-1);return marks.every(m=>m.box.y1<=body.box.y0)?{body,marks}:undefined;};
 // The letter alone (an i without its dot, to carry another mark).
 const body=(c:string)=>{const b=cut(c,1+dots(c));return b?b[b.length-1]:first(onBase(c),a=>split(a)?.body);};
 const m=marked(ch);
 if(m){
  const under=body(m.base);if(!under)return undefined;
  const from=first(withMark(m.mark,ch).filter(c=>c!==ch),split);if(!from)return undefined;
  const dx=mid(under.box)-mid(from.body.box),dy=(under.box.y0-under.base)-(from.body.box.y0-from.body.base);
  return lay([{part:under,dx:0,dy:0},...from.marks.map(part=>({part,dx,dy}))]);
 }
 const dot=()=>cut('.',1)?.[0]??cut(':',2)?.[1]??cut('…',3)?.[0]??cut('!',2)?.[1]??cut('?',2)?.[1];
 const comma=()=>cut(',',1)?.[0]??cut(';',2)?.[1];
 if(ch===':'||ch===';'){
  const low=ch===':'?dot():comma(),top=cut(ch===':'?';':':',2)?.[0];if(!low)return undefined;
  // The upper dot of the page's own ":" or ";", else a full stop raised to the x-height.
  if(top){const other=cut(ch===':'?';':':',2)![1];return lay([{part:low,dx:0,dy:0},{part:top,dx:mid(low.box)-mid(other.box),dy:0}]);}
  const d=dot();if(!d||xHeight===undefined)return undefined;
  return lay([{part:low,dx:0,dy:0},{part:d,dx:ch===':'?0:low.box.x1-d.box.x1,dy:-(xHeight-(d.base-d.box.y0))}]);
 }
 if(ch==='.'){const d=dot();return d&&alone(d);}
 if(ch===','){const d=comma();return d&&alone(d);}
 if(ch==='…'){const d=dot();if(!d)return undefined;const step=(d.box.x1-d.box.x0)*2.4;return lay([0,1,2].map(n=>({part:d,dx:n*step,dy:0})));}
 if(ch==='’'){const q=cut('”',2)?.sort((a,b)=>a.box.x0-b.box.x0)[0];return q&&alone(q);}
 if(DOUBLE[ch]){const q=cut(DOUBLE[ch],1)?.[0];return q&&lay([{part:q,dx:0,dy:0},{part:q,dx:(q.box.x1-q.box.x0)*(/[»«]/.test(ch)?1:1.45),dy:0}]);}
 if(ch==='i'||ch==='j')return undefined;
 const bare=first(onBase(ch),c=>split(c)?.body);return bare&&alone(bare);
}

// The letters most like `ch` in build, closest first: a font is judged for an
// N by how it draws the page's H and M, not by its g.
const BUILDS=['HINMEFTLKU','OCGQDS0','AVWXYKZMN','BPRDES','JULI1','nmhurij','bdpqoce','aces','vwxyzk','iltfj1','gyjpq','0689','3582','1472','agqd','$S5','€CGO','%0oO','&8B'];
export function likeness(ch:string,other:string){
 const kind=(c:string)=>/\p{Lu}/u.test(c)?'u':/\p{Ll}/u.test(c)?'l':/\p{N}/u.test(c)?'n':'s',b=(c:string)=>marked(c)?.base??c,x=b(ch),y=b(other);
 return (x===y?4:0)+2*BUILDS.filter(s=>s.includes(x)&&s.includes(y)).length+(kind(x)===kind(y)?1:0)+(/[un]/.test(kind(x))&&/[un]/.test(kind(y))?.5:0);
}
export const mostLike=(ch:string,available:readonly string[],most=6)=>[...new Set(available)].filter(c=>c!==ch).map(c=>({c,v:likeness(ch,c)})).sort((a,b)=>b.v-a.v).slice(0,most).map(o=>o.c);
