import {test} from 'node:test';import assert from 'node:assert/strict';
import {composeLetter,blobs,pieceLetters,mostLike} from '../tmp/letter-compose.mjs';
// Letters as rows of a small drawing, the last row of `up` rows on the baseline.
const ink=(rows,below=0)=>({width:rows[0].length,height:rows.length,base:rows.length-below,data:Float32Array.from(rows.join(''),c=>c==='#'?1:c==='+'?.2:0)});
const show=i=>Array.from({length:i.height},(_,y)=>Array.from(i.data.slice(y*i.width,(y+1)*i.width),v=>v>=.35?'#':'.').join('')).filter(r=>r.includes('#')).map(r=>r.replace(/\.+$/,''));
const e=ink(['.......','.......','.......','.#####.','.#...#.','.#####.','.#.....','.#####.']);
const o=ink(['..##...','.##....','.......','.#####.','.#...#.','.#...#.','.#...#.','.#####.']);
const page=m=>c=>m[c];
test('an é is the page\'s e under the accent of its ó, at the same height',()=>{
 const made=composeLetter('é',page({e,'ó':o}));assert.ok(made);assert.equal(made.base,8);
 assert.deepEqual(show(made),['..##','.##','.#####','.#...#','.#####','.#','.#####']);
});
test('an accent run into its letter gives nothing, nor does a capital take a small letter\'s accent',()=>{
 const joined=ink(['..##...','.##....','..#....','.#####.','.#...#.','.#...#.','.#...#.','.#####.']);
 assert.equal(composeLetter('é',page({e,'ó':joined})),undefined);assert.equal(composeLetter('É',page({E:e,'ó':o})),undefined);
});
test('an o is the page\'s ó without its accent; an i is never made from its accented forms',()=>{
 assert.deepEqual(show(composeLetter('o',page({'ó':o}))),['.#####','.#...#','.#...#','.#...#','.#####']);assert.equal(composeLetter('i',page({'í':o})),undefined);
});
test('a colon is two full stops, the upper one reaching the x-height; without an x-height it is not guessed',()=>{
 const dot=ink(['...','...','...','...','.#.']),made=composeLetter(':',page({'.':dot}),5);
 assert.deepEqual(blobs(made).map(b=>[b.box.y0-made.base,b.box.y1-made.base]),[[-5,-4],[-1,0]]);assert.equal(composeLetter(':',page({'.':dot})),undefined);
});
test('soft edges stay with the blob they touch',()=>{
 const [a,b]=blobs(ink(['.#+..','.....','.+##.']));assert.equal(a.data.filter(v=>v>0).length,2);assert.equal(b.data.filter(v=>v>0).length,3);
});
test('what to look for, and which letters judge a font for a missing one',()=>{
 assert.ok(pieceLetters('é').includes('e')&&pieceLetters('é').includes('á'));assert.ok(!pieceLetters('é').includes('É'));
 assert.deepEqual(mostLike('N',[...'gHaMo'],2).sort(),['H','M']);
});
