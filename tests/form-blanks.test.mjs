import {test} from 'node:test';import assert from 'node:assert/strict';
import {blankOf,caretAt} from '../tmp/form-blanks.mjs';

// One quad per character, 6 units wide, on a line at y 100-112 (invented form).
const pdf=(text,left=100,extra={})=>({id:'t',text,left,top:100,width:Array.from(text).length*6,height:12,size:11,baseline:110,fontName:'ABCDEE+Trebuchet MS',bold:false,italic:false,color:'#111111',kind:'pdf',quads:Array.from(text).map((_,i)=>{const x=left+i*6;return [x,100,x+6,100,x,112,x+6,112];}),...extra});

test('a line of leader dots is a whole blank, sized from the label to its left',()=>{
 const label=pdf('NOM :',40,{id:'l',size:10,color:'#000000',fontName:'ABCDEE+Trebuchet MS,Bold'}),dots=pdf('…………………………',80);
 const b=blankOf(dots,[label,dots]);
 assert.ok(b.whole);assert.equal(b.left,80);assert.equal(b.width,60);assert.equal(b.size,10);assert.equal(b.color,'#000000');assert.equal(b.baseline,110);
});
test('label and dots in one line: the blank is the dots alone, the label stays',()=>{
 const b=blankOf(pdf('Prénom : ................',40));
 assert.ok(b);assert.equal(b.left,40+9*6);assert.equal(b.width,16*6);assert.ok(b.whole,'only a label before the dots');
 const u=blankOf(pdf('Signature ________'));assert.ok(u);assert.equal(u.width,8*6);
});
test('text after the dots is not a whole blank (a table of contents line)',()=>{
 const b=blankOf(pdf('Chapitre 1 ........ 12'));assert.ok(b);assert.equal(b.whole,false);
});
test('ordinary text has no blank: an ellipsis, a sentence, a web address',()=>{
 for(const t of ['Et ensuite...','Voir le site www.paris.fr','1. METIER ET CARRIERE','Fait à … le …'])assert.equal(blankOf(pdf(t)),undefined,t);
});
test('a scanned line uses its letters\' positions',()=>{
 const text='Date : ......',glyphs=Array.from(text.replace(/\s/g,'')).map((ch,i)=>({ch,x0:200+i*5,x1:204+i*5}));
 const b=blankOf({...pdf(text,200),kind:'ocr',quads:undefined,glyphs});
 assert.ok(b);assert.equal(b.left,200+5*5);assert.equal(b.width,6*5-1);
});
test('a line with several blanks: the one under the click is filled',()=>{
 const line=pdf('Fait à ........, le ........',40),first=blankOf(line,[],40+10*6),second=blankOf(line,[],40+24*6);
 assert.ok(first.hit&&second.hit);assert.equal(first.left,40+7*6);assert.equal(second.left,40+20*6);
 assert.equal(blankOf(line).whole,false,'without a click it is not filled as one blank');
 assert.equal(blankOf(line,[],40+2*6).hit,false,'a click on the words is not on a blank');
});
test('the caret goes where the line was clicked',()=>{
 const line=pdf('Bonjour',100);
 assert.equal(caretAt(line,100+2*6+1),2);assert.equal(caretAt(line,100+2*6+4),3);assert.equal(caretAt(line),7);assert.equal(caretAt(line,999),7);
});
