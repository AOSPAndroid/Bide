import {test} from 'node:test';import assert from 'node:assert/strict';
import {wordsToDraw,inked,readsAs,askedPart,contrastFor,crispness} from '../tmp/ai-letters.mjs';

test('only the words holding a missing letter are asked for, and never a long text',()=>{
 assert.equal(wordsToDraw('Total TTC 1 285,70 €',['5']),'285,70');
 assert.equal(wordsToDraw('Réglé le 3 août',['û','R']),'Réglé août');
 assert.equal(wordsToDraw('Total 120',['Q']),undefined,'nothing holds it');
 assert.equal(wordsToDraw('Antidisestablishmentarianisms forever',['z','A']),undefined,'over 24 characters drifts: not asked');
});
test('a black-on-white drawing takes the line\'s ink and paper in proportion to its darkness',()=>{
 const px=new Uint8ClampedArray([0,0,0,255, 255,255,255,255, 128,128,128,255]);
 inked(px,[20,40,160],[250,245,230]);
 assert.deepEqual([...px.slice(0,4)],[20,40,160,255]);assert.deepEqual([...px.slice(4,8)],[250,245,230,255]);
 assert.ok(px[8]>20&&px[8]<250&&px[10]>160&&px[10]<230,'grey lands between ink and paper');
});
test('what the model drew is used only if it reads as asked (spacing aside)',()=>{
 assert.ok(readsAs('285,70','285,70'));assert.ok(readsAs('Réglé  août','Réglé août'));assert.ok(readsAs('285, 70','285,70'));
 assert.ok(!readsAs('Regle aout','Réglé août'),'accents count');assert.ok(!readsAs('286,70','285,70'));
});
const region=(text,cell=10)=>{let x=0;const glyphs=[];for(const ch of text){if(ch!==' ')glyphs.push({ch,x0:x,x1:x+cell});x+=cell;}return {text,left:0,width:x,glyphs};};
test('a drawing with something more around the word is cut to the word; anything unclear is not used',()=>{
 const [part]=askedPart([region('0 76009 7')],'76009');
 assert.equal(part.text,'76009');assert.deepEqual(part.glyphs.map(g=>g.ch).join(''),'76009');assert.equal(part.left,20);assert.equal(part.width,50);
 assert.equal(askedPart([region('DUJARDIN DUJA')],'DUJARDIN')[0].text,'DUJARDIN');
 assert.equal(askedPart([region('xx le 3 août')],'le 3 août')[0].glyphs.length,7,'words asked for together are kept together');
 assert.equal(askedPart([region('176009')],'76009'),undefined,'never a piece of a longer word');
 assert.equal(askedPart([region('76009 76009')],'76009'),undefined,'drawn twice: which one is not known');
 assert.equal(askedPart([region('76008 7')],'76009'),undefined);
 const whole=[region('285,'),region('70')];assert.equal(askedPart(whole,'285,70'),whole,'the word in two boxes is taken as before');
});
test('a drawing softer than the line is given the line\'s crispness, and never made softer',()=>{
 const crisp=[0,0,1,1,1,1,0,0],soft=[0,.3,.55,.75,.75,.55,.3,0];
 const gain=contrastFor(crisp,soft);assert.ok(gain>1.5&&gain<=3,String(gain));
 assert.equal(contrastFor(soft,crisp),1);assert.equal(contrastFor(soft,soft),1);assert.equal(crispness([0,0,0]),0,'blank paper');
});
