// What surrounds the AI letters network in the browser (src/emuru.ts); the same rules as tools/emuru-server/common.py.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {textIds,stepBudget,toDecoder,endOf,cropColumns,inkedPart,trimPale,dropStrays} from '../tmp/emuru.mjs';
const W=255;
// A white picture, 64 high, with dark blocks [x0,x1,y0,y1,value].
const picture=(width,...blocks)=>{const data=new Uint8Array(width*64).fill(W);for(const [x0,x1,y0,y1,v=0] of blocks)for(let y=y0;y<y1;y++)data.fill(v,y*width+x0,y*width+x1);return {data,width,height:64};};
test('text goes in as ByT5 bytes with an end mark',()=>{assert.deepEqual([...textIds('Aé')],[68n,198n,172n,1n]);});
test('the steps allowed follow the style line\'s width per character',()=>{assert.equal(stepBudget(400,'0123456789','55'),8+Math.ceil(2*40*1.5/8));assert.equal(stepBudget(10,'0123456789','5555'),24,'never fewer than four a character');});
test('latents go to the decoder through its matrix and offset',()=>{assert.deepEqual([...toDecoder(Float32Array.from([1,2,3,4]),{vae_to_t5_w:[[1,0],[0,1],[1,1]],vae_to_t5_b:[0,10,100]})],[1,12,103,3,14,107]);});
test('the drawing ends at the first ten padding steps in a row',()=>{
 const small={pad:[1,0],threshold:.9},steps=(...v)=>Float32Array.from(v.flat()),ink=[0,1],pad=[2,0];
 assert.equal(endOf(steps(ink,ink,...Array(9).fill(pad),ink,...Array(10).fill(pad)),small),12);assert.equal(endOf(steps(ink,...Array(9).fill(pad),ink),small),-1);
});
test('blank paper around the style line is left off, with a margin',()=>{assert.deepEqual(inkedPart(picture(400,[100,200,10,50])),[84,216]);assert.deepEqual(inkedPart(picture(50)),[0,50],'an empty line is kept whole');});
test('columns are cropped row by row',()=>{const c=cropColumns(picture(20,[5,6,0,64]),5,8);assert.equal(c.width,3);assert.equal(c.data[0],0);assert.equal(c.data[3],0);assert.equal(c.data[1],W);});
test('a pale mark after the word goes; a dark one stays',()=>{
 assert.equal(trimPale(picture(300,[10,100,10,50],[200,220,10,50,200])).width,108);
 assert.equal(trimPale(picture(300,[10,100,10,50],[200,220,10,50,40])).width,228);
});
test('slivers beside the word go, unless the text has punctuation there',()=>{
 const im=picture(300,[0,4,30,45],[20,60,10,50],[70,120,10,50],[200,206,40,50]);
 assert.equal(dropStrays(im,'55').width,128-16);assert.equal(dropStrays(im,'"55".').width,300);
});
