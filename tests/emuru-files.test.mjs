// The AI letters model's download (src/browser/emuru-files.ts): resumed, checked, kept.
import {test} from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {readFile} from 'node:fs/promises';
import {emuruFile,emuruKept} from '../tmp/emuru-files.mjs';
const data=new Uint8Array(1000).map((_,i)=>i%251),pack={version:'t',base:'https://models.test/pin/',files:{'a.onnx':{bytes:1000,sha256:createHash('sha256').update(data).digest('hex')}}};
function network(t,{cutAt,ranges=true,serve=data}={}){
 const asked=[],kept=new Map(),was=[globalThis.fetch,globalThis.caches];t.after(()=>{[globalThis.fetch,globalThis.caches]=was;});
 globalThis.caches={open:async()=>({match:async k=>kept.get(k)?.clone(),put:async(k,v)=>{kept.set(k,v);},delete:async k=>kept.delete(k)})};
 globalThis.fetch=async(url,init)=>{
  const range=init?.headers?.Range,from=range&&ranges?Number(range.match(/\d+/)[0]):0;asked.push([url,range]);const cut=asked.length===1&&cutAt;let sent=false;
  return new Response(new ReadableStream({pull(c){if(!sent){sent=true;c.enqueue(serve.slice(from,cut||undefined));}else if(cut)c.error(new TypeError('network'));else c.close();}}),{status:range&&ranges?206:200});
 };
 return {asked,kept};
}
test('a dropped download goes on from where it stopped, and is then kept',async t=>{
 const {asked}=network(t,{cutAt:400});assert.equal(await emuruKept(pack,'https://bide.test/'),false);
 assert.deepEqual(await emuruFile(pack,'a.onnx','https://bide.test/'),data);
 assert.deepEqual(asked,[['https://models.test/pin/a.onnx',undefined],['https://models.test/pin/a.onnx','bytes=400-']]);
 assert.equal(await emuruKept(pack,'https://bide.test/'),true);await emuruFile(pack,'a.onnx','https://bide.test/');assert.equal(asked.length,2,'read from this browser');
});
test('a host that ignores the range starts the file again',async t=>{network(t,{cutAt:400,ranges:false});assert.deepEqual(await emuruFile(pack,'a.onnx','https://bide.test/'),data);});
test('altered bytes are refused and not kept',async t=>{const {kept}=network(t,{serve:data.map(v=>v^1)});await assert.rejects(emuruFile(pack,'a.onnx','https://bide.test/'),/integrity/);assert.equal(kept.size,0);});
test('the hosted list matches the prepared model\'s parts',async()=>{const {files}=JSON.parse(await readFile('scripts/emuru-pack.json','utf8'));assert.equal(Object.keys(files).length,11);assert.ok(Object.values(files).every(f=>f.bytes>0&&/^[0-9a-f]{64}$/.test(f.sha256)));});
