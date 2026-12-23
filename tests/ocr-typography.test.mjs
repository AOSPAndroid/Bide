import {test} from 'node:test';import assert from 'node:assert/strict';
import {typesetRegions,dashFor,curlyShape,measureLine,markShape,decimalShape} from '../tmp/ocr-typography.mjs';
import {lineCells,withUnread,planGlyphEdit,UNREAD} from '../tmp/glyph-edit.mjs';

// Synthetic lines on a white page: lowercase letters are boxes over rows
// 10-20 (x-height 10, baseline 20), capitals and digits rows 6-20, dashes
// 2-px bars at mid x-height, apostrophes over rows 6-12 (all `dy` lower).
// A full stop sits on the baseline, a comma hangs 3 rows below it.
// A part is [read, shape, width, probability]; '' reads nothing (ink the recognizer
// missed), a shape ending in '+' widens the previous cell over it, one
// ending in '<' the next cell, 'skip' is a gap that adds no space to the text.
const W=400,H=60,page=()=>({width:W,height:H,data:new Uint8ClampedArray(W*H*4).fill(255)});
const ink=(img,x0,y0,x1,y1)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*W+x)*4;img.data[i]=img.data[i+1]=img.data[i+2]=20;}};
function line(img,parts,{dy=0,...extra}={}){
 let x=10,text='',from;const glyphs=[],at=(x0,y0,x1,y1)=>ink(img,x0,y0+dy,x1,y1+dy);
 for(const [read,shape,w=7,p=.9] of parts){
  if(shape==='gap'||shape==='skip'){if(shape==='gap')text+=' ';x+=w;continue;}
  const kind=shape.replace(/[+<]/,''),width={dot:2,tick:2,curl:4,stop:2,comma:2}[kind]??w;
  if(kind==='x')at(x,10,x+w,20);else if(kind==='X')at(x,6,x+w,20);
  else if(kind==='bar')at(x,14,x+w,16);else if(kind==='dot')at(x,14,x+2,16);
  else if(kind==='tick')at(x,6,x+2,12);else if(kind==='stop')at(x,18,x+2,20);else if(kind==='comma')at(x,18,x+2,23);
  // A raised comma: a head, then a tail curling back left.
  else if(kind==='curl'){at(x+1,6,x+4,10);at(x+2,10,x+4,11);at(x,11,x+2,12);}
  else if(kind==='star')at(x,8,x+w,18);
  if(shape.endsWith('+'))glyphs.at(-1).x1=x+width+1;else if(shape.endsWith('<'))from=x-1;else if(read){glyphs.push({ch:read,x0:from??x-1,x1:x+width+1,p});text+=read;from=undefined;}
  x+=width+2;
 }
 return {id:'r'+dy,text,left:9,top:6+dy,width:x-9,height:14,background:'#ffffff',glyphs,...extra};
}
const read=parts=>{const img=page();return typesetRegions([line(img,parts)],img)[0];};
const word=s=>[...s].map(ch=>[ch,/[a-z]/.test(ch)?'x':'X']);

test('a dash is judged by its length against the x-height and its neighbours',()=>{
 assert.equal(dashFor(.95,' ','1'),'−','a long dash before a number is a minus');
 assert.equal(dashFor(.45,' ','1'),'-','a hyphen-length one stays a hyphen');
 assert.equal(dashFor(1,' ',' '),'–','alone between spaces: an en dash');
 assert.equal(dashFor(1.9,' ',undefined),'—','much longer: an em dash');
 assert.equal(dashFor(1,'0','1'),'–','between digits: a range');
 assert.equal(dashFor(.5,'a','b'),'-');assert.equal(dashFor(1,'a','b'),undefined,'between letters only an em dash is clear');
 assert.equal(dashFor(.62,' ','1'),undefined,'between a hyphen and a minus: unsure');
 // On a page whose own hyphens are long, so is its hyphen-minus.
 assert.equal(dashFor(.85,' ','1',.8),'-');assert.equal(dashFor(.95,' ','1',.8),undefined);assert.equal(dashFor(1.1,' ','1',.8),'−');
});

test('a minus, an en dash and an em dash are read from the bars themselves',()=>{
 assert.equal(read([...word('ab'),[' ','gap',5],['-','bar',10],...word('12')]).text,'ab −12');
 assert.equal(read([...word('ab'),[' ','gap',5],['-','bar',4],...word('12')]).text,'ab -12','a short dash is a hyphen');
 assert.equal(read([...word('ab'),[' ','gap',5],['-','bar',10],[' ','gap',5],...word('cd')]).text,'ab – cd');
 assert.equal(read([...word('ab'),[' ','gap',5],['—','bar',8],[' ','gap',5],...word('cd')]).text,'ab – cd','read as — but en-dash long');
 assert.equal(read([...word('ab'),[' ','gap',5],['—','bar',12],[' ','gap',5],...word('cd')]).text,'ab — cd','a monospace em dash is no longer than that');
 assert.equal(read([...word('ab'),[' ','gap',5],['-','bar',19],[' ','gap',5],...word('cd')]).text,'ab — cd');
 assert.equal(read([...word('10'),['-','bar',10],...word('12')]).text,'10–12');
 assert.equal(read([...word('ab'),['-','bar',4],...word('cd')]).text,'ab-cd','hyphens in words stay');
});

test('an apostrophe is ’ when its tail curls, or when the page uses ’ in clear cases',()=>{
 const shape=kind=>{const img=page(),r=line(img,[...word('l'),["'",kind],...word('ab')]),m=measureLine(img,r),g=r.glyphs[1];return {s:markShape(m,m.runs(Math.round(g.x0),Math.round(g.x1))[0]),xh:m.xh};};
 const curl=shape('curl'),straight=shape('tick');
 assert.ok(curlyShape(curl.s,curl.xh),`curled: ${JSON.stringify(curl)}`);assert.ok(!curlyShape(straight.s,straight.xh),`straight: ${JSON.stringify(straight)}`);
 assert.equal(read([...word('l'),["'",'curl'],...word('ab')]).text,'l’ab');
 assert.equal(read([...word('l'),["'",'tick'],...word('ab')]).text,"l'ab",'a straight tick stays');
 // The page's convention: a mark too plain to tell follows a clear ’ elsewhere on the page.
 const img=page(),plain=line(img,[...word('l'),["'",'tick'],...word('ab')]),clear=line(img,[...word('d'),["'",'curl'],...word('cd')],{dy:25});
 assert.deepEqual(typesetRegions([plain,clear],img).map(r=>r.text),['l’ab','d’cd']);
 const other=page(),alone=line(other,[...word('l'),["'",'tick'],...word('ab')]),recognized={...line(other,[...word('d'),['’','tick'],...word('cd')],{dy:25})};
 assert.deepEqual(typesetRegions([alone,recognized],other).map(r=>r.text),['l’ab','d’cd'],'the recognizer read a ’ on this page');
 // ’ is never made straight, and a mark not after a letter is left alone.
 assert.equal(read([...word('l'),['’','tick'],...word('ab')]).text,'l’ab');
 assert.equal(read([["'",'curl'],...word('ab')]).text,"'ab");
});

test('ink no cell covers becomes a dash or a placeholder cell that a letter edit keeps',()=>{
 // An en dash the recognizer dropped, swallowed by the 0's cell.
 const range=read([...word('10'),['','bar+',10],...word('12')]);
 assert.equal(range.text,'10–12');assert.deepEqual(range.glyphs.map(g=>g.ch),['1','0','–','1','2']);
 assert.ok(range.glyphs[1].x1<=range.glyphs[2].x0+1e-9,'the 0 gives its cell up to the dash');
 // One dropped between two words, in no cell at all: spaced like its gaps.
 assert.equal(read([...word('ab'),[' ','gap',5],['','bar',10],['','skip',5],...word('cd')]).text,'ab – cd');
 // A ★ (no character for it) inside the · cell after a space: a placeholder.
 const star=read([...word('E'),[' ','gap',5],['·','dot'],['','skip',4],['','star+',9],[' ','gap',5],...word('4')]);
 assert.equal(star.text,'E · 4','the text holds only what was read');
 assert.deepEqual(star.glyphs.map(g=>g.ch),['E','·',UNREAD,'4']);
 const dot=star.glyphs[1],cell=star.glyphs[2];assert.ok(dot.x1<=cell.x0&&cell.x1-cell.x0>=9,'the dot keeps only its own ink');
 const cells=lineCells(star.text,star.glyphs);assert.equal(cells.map(c=>c.ch).join(''),`E · ${UNREAD}4`);
 // An edit after it keeps it in place; so does one of the digit beside it.
 assert.equal(withUnread(star.text,cells,'E · 44'),`E · ${UNREAD}44`);assert.equal(withUnread(star.text,cells,'E · 5'),`E · ${UNREAD}5`);
 assert.equal(withUnread(star.text,cells,'E ·'),'E ·'+UNREAD,'a partial text deletion does not silently erase unread ink');
 assert.equal(withUnread(star.text,cells,''),'','an intentional whole-field deletion also removes unread ink');
 const plan=planGlyphEdit(cells.map(c=>c.ch).join(''),cells,withUnread(star.text,cells,'4 · 4'));
 assert.ok(plan.pieces.some(p=>p.x0===cells[4].x0&&p.x1===cells[4].x1),'the edit redraws the ★ from its own cell');
 // One before a word, in its first letter's cell: the letter keeps its own run.
 const lead=read([...word('E'),[' ','gap',5],['','star<',9],['','skip',5],...word('48')]);
 assert.equal(lead.text,'E 48');assert.deepEqual(lead.glyphs.map(g=>g.ch),['E',UNREAD,'4','8']);assert.ok(lead.glyphs[2].x0>=lead.glyphs[1].x1);
 // Specks and accents stay with their letter.
 assert.deepEqual(read([...word('a'),['','skip',3],['','dot+'],...word('b')]).glyphs.map(g=>g.ch),['a','b']);
});

test('a decimal mark the recognizer was unsure of is what its ink shows on large print',()=>{
 // Digits 30 rows high around a 4-column mark: a full stop sits on the baseline, a comma hangs 7 rows below it.
 const big=page(),digit=x=>ink(big,x,10,x+16,40),glyph=(ch,x,w,p)=>({ch,x0:x-1,x1:x+w+1,p});
 const number=(x,read,p,comma)=>{digit(x);ink(big,x+20,36,x+24,comma?47:40);digit(x+28);return {id:'n'+x,text:'4'+read+'8',left:x-1,top:10,width:46,height:38,background:'#ffffff',glyphs:[glyph('4',x,16,1),glyph(read,x+20,4,p),glyph('8',x+28,16,1)]};};
 const rows=[number(10,',',.7,false),number(70,'.',.7,true),number(130,',',.95,false),number(190,'.',.7,false),number(250,',',.7,true)];
 const m=measureLine(big,rows[0]),n=measureLine(big,rows[1]);
 assert.equal(decimalShape(m,m.runs(29,35)[0]),'.');assert.equal(decimalShape(n,n.runs(89,95)[0]),',');
 assert.deepEqual(typesetRegions(rows,big).map(r=>r.text),['4.8','4,8','4,8','4.8','4,8'],'unsure marks follow their ink, the sure one is kept');
 // Small print (an x-height of 10): a comma and a full stop are the same blot, the reading stays.
 const small=page(),tiny=line(small,[...word('4'),['.','comma',2,.7],...word('8')],{height:18}),t=measureLine(small,tiny);
 assert.equal(decimalShape(t,t.runs(Math.round(tiny.glyphs[1].x0),Math.round(tiny.glyphs[1].x1))[0]),undefined);
 assert.equal(typesetRegions([tiny],small)[0].text,'4.8');
 // Only between two digits.
 const end=page(),last=line(end,[...word('ab'),[',','stop',2,.7]],{height:18});assert.equal(typesetRegions([last],end)[0].text,'ab,');
});

test('a 0 or O becomes what its look-alikes on the page are read as',()=>{
 // Rings 14 x 20: an O is hollow, this face's zero has a dot in it.
 const P=()=>({width:W,height:120,data:new Uint8ClampedArray(W*120*4).fill(255)});
 const ring=(img,x,y,dot,w=14,h=20)=>{for(let j=0;j<h;j++)for(let i=0;i<w;i++)if(i<2||i>=w-2||j<2||j>=h-2||dot&&Math.abs(i-w/2+.5)<2&&Math.abs(j-h/2+.5)<3){const k=((y+j)*W+x+i)*4;img.data[k]=img.data[k+1]=img.data[k+2]=20;}};
 const glyphs=(img,specs,opts={})=>specs.map(([read,dot],i)=>{const x=10+i*24,y=opts.y??10,w=opts.w??14,h=opts.h??20;ring(img,x,y,dot,w,h);return {id:'g'+i+y,text:read,left:x-1,top:y,width:w+2,height:h,background:'#ffffff',glyphs:[{ch:read,x0:x-1,x1:x+w+1,p:.9}]};});
 const reads=(specs,opts)=>{const img=P();return typesetRegions(glyphs(img,specs,opts),img).map(r=>r.text).join('');};
 assert.equal(reads([['0',true],['0',true],['0',true],['O',false],['O',false],['O',false],['0',false],['O',true]]),'000OOOO0','a hollow ring read 0 is an O, a dotted one read O a zero');
 assert.equal(reads([['0',false],['0',false],['0',false],['O',false],['O',false]]),'000OO','one shape for both: nothing to go by');
 assert.equal(reads([['0',true],['O',false],['O',false],['O',false],['0',false]]),'0OOO0','no two zeros that look different');
 assert.equal(reads([['0',true],['0',true],['0',true],['O',false],['0',false]]),'000O0','one look-alike is not enough');
 assert.equal(reads([['0',true],['0',true],['0',true],['O',false],['O',false],['O',false],['0',false]],{w:10,h:14}),'000OOO0','too small to tell');
 // A letter that touches its neighbour, or comes in pieces, has no shape of
 // its own: wide rings read O and one read 0, narrow zeros, all joined to a
 // bar on their right, or all cut through the middle.
 const paint=(img,x0,x1,y,v)=>{for(let j=y;j<y+20;j++)for(let x=x0;x<x1;x++){const k=(j*W+x)*4;img.data[k]=img.data[k+1]=img.data[k+2]=v;}};
 const both=(change)=>{const img=P(),all=[...glyphs(img,[['O',false],['O',false],['O',false],['0',false]]),...glyphs(img,[['0',false],['0',false],['0',false]],{y:50,w:9})];all.forEach((r,i)=>change(img,r,r.left+1,i<4?14:9,i<4?10:50));return typesetRegions(all,img).map(r=>r.text).join('');};
 assert.equal(both(()=>{}),'OOOO000','whole and apart, the wide ring read 0 is an O');
 assert.equal(both((img,r,x,w,y)=>{paint(img,x+w,x+w+4,y,20);r.width+=6;}),'OOO0000');
 assert.equal(both((img,r,x,w,y)=>paint(img,x+(w>>1)-1,x+(w>>1)+(w&1?0:1),y,255)),'OOO0000');
 // A narrow zero and a round O differ by their width alone.
 const img=P(),wide=glyphs(img,[['O',false],['O',false],['O',false],['0',false]]),narrow=glyphs(img,[['0',false],['0',false],['0',false],['O',false]],{y:50,w:9});
 assert.equal(typesetRegions([...wide,...narrow],img).map(r=>r.text).join(''),'OOOO0000');
});

test('words follow the new text, and a line shared by fields stays in step',()=>{
 const img=page(),words=[{text:'ab',inkMass:5,width:14},{text:'cd',inkMass:6,width:14},{text:'ef',inkMass:7,width:14}];
 const a=line(img,[...word('ab'),[' ','gap',5],['','bar',10],['','skip',5],...word('cd')],{words:words.slice(0,2).map(w=>({...w})),line:{words,start:0,count:2}});
 const b={...line(img,word('ef'),{dy:25}),line:{words,start:2,count:1}};
 const [r,s]=typesetRegions([a,b],img);
 assert.equal(r.text,'ab – cd');assert.deepEqual(r.words.map(w=>w.text),['ab','–','cd']);assert.equal(r.words[2].inkMass,6,'measurements stay with their word');
 assert.deepEqual(r.line.words.slice(r.line.start,r.line.start+r.line.count).map(w=>w.text),['ab','–','cd']);
 assert.deepEqual(s.line.words.slice(s.line.start,s.line.start+s.line.count).map(w=>w.text),['ef'],'the next field of the line moves along');
 assert.equal(s.line.words,r.line.words);
});

test('unread symbols survive substitutions of adjacent characters, including both neighbours',()=>{
 const leading=[{ch:UNREAD,x0:0,x1:10},{ch:'4',x0:10,x1:20},{ch:'5',x0:30,x1:40},{ch:'8',x0:40,x1:50}];
 const trailing=[{ch:'5',x0:0,x1:10},{ch:'8',x0:10,x1:20},{ch:'4',x0:30,x1:40},{ch:UNREAD,x0:40,x1:50}];
 const middle=[{ch:'A',x0:0,x1:10},{ch:UNREAD,x0:10,x1:20},{ch:'B',x0:20,x1:30},{ch:'C',x0:40,x1:50},{ch:'D',x0:50,x1:60}];
 for(const [text,glyphs,next,wanted] of [['4 58',leading,'5 58',UNREAD+'5 58'],['58 4',trailing,'58 5','58 5'+UNREAD],['AB CD',middle,'CD CD','C'+UNREAD+'D CD']]){
  const cells=lineCells(text,glyphs),read=cells.map(c=>c.ch).join('');
  assert.equal(withUnread(text,cells,next),wanted,'the unread mark remains at the same end of the line');
  const plan=planGlyphEdit(read,cells,wanted),symbol=cells.find(c=>c.ch===UNREAD);
  if(plan.startX>symbol.x0)assert.ok(plan.startX>=symbol.x1,'an untouched leading symbol stays outside the patch');
  else assert.ok(plan.pieces.some(p=>p.x0===symbol.x0&&p.x1===symbol.x1),'the patch copies the original symbol cell');
  assert.equal(withUnread(text,cells,''),'','deleting the whole field also removes its unread marks');
  assert.deepEqual(planGlyphEdit(read,cells,'').pieces,[]);
 }
});

test('a dash that touches the digits beside it is still read, and a letter\'s own bar is not one',()=>{
 // [read, x0, x1 of the cell, boxes of ink]; x-height 10, baseline 20.
 const touching=cells=>{const img=page(),glyphs=[];let text='';for(const [ch,x0,x1,...boxes] of cells){for(const b of boxes)ink(img,...b);if(ch){glyphs.push({ch,x0,x1,p:.9});text+=ch;}}return typesetRegions([{id:'t',text,left:9,top:6,width:80,height:14,background:'#ffffff',glyphs}],img)[0];};
 const X=(x,w=7)=>[x,6,x+w,20],x=(at,w=7)=>[at,10,at+w,20];
 const tail=[['1',47,55,X(48)],['a',55,63,x(56)],['c',63,71,x(64)]];
 // The bar runs from the 0 to the 1 without a blank column, all of it in the 0's cell.
 const inOne=touching([['1',10,19,X(11)],['0',19,38,X(20),[27,14,38,16]],['1',38,46,X(38)],...tail]);
 assert.equal(inOne.text,'10–11ac');const at=inOne.glyphs.findIndex(g=>g.ch==='–');assert.ok(inOne.glyphs[at].x0>=26&&inOne.glyphs[at].x1<=39,JSON.stringify(inOne.glyphs[at]));assert.ok(inOne.glyphs[at-1].x1<=28,'the 0 keeps only its own ink');
 // The same bar, cut in two by the border between the cells.
 assert.equal(touching([['1',10,19,X(11)],['0',19,32,X(20),[27,14,38,16]],['1',32,46,X(38)],...tail]).text,'10–11ac');
 // An H: two stems and a bar.
 assert.equal(touching([['1',10,19,X(11)],['H',19,43,[20,6,23,20],[23,12,34,14],[34,6,37,20]],...tail]).text,'1H1ac');
});
