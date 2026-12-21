import {test} from 'node:test';import assert from 'node:assert/strict';
import {wordsToDraw,inked,readsAs} from '../tmp/ai-letters.mjs';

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
