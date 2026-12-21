// Emuru on this computer (WebGPU, else WebAssembly): one line in, one word out.
// Its own worker: the decoder runs once per 8 px drawn and its cache (tens of
// MB) must stay where it is computed, on the graphics card, between steps.
import * as ort from 'onnxruntime-web';
import {LINE,textIds,stepBudget,toDecoder,endOf,trimPale,dropStrays,type EmuruSmall,type Grey} from '../emuru';
import {emuruFile,emuruPack,type EmuruPack} from './emuru-files';
type Part='vae_encoder'|'text_encoder'|'cross_kv'|'decoder_step'|'vae_decoder';
type Engine={small:EmuruSmall;backend:'webgpu'|'wasm';sessions:Record<Part,ort.InferenceSession>};
let engine:Promise<Engine>|undefined,base='',gpu='auto';
const PARTS:Part[]=['vae_encoder','text_encoder','cross_kv','decoder_step','vae_decoder'];

async function graphicsCard(){
 const api=(navigator as Navigator&{gpu?:{requestAdapter:(o?:object)=>Promise<{isFallbackAdapter?:boolean;info?:{isFallbackAdapter?:boolean;vendor?:string;architecture?:string;description?:string}}|null>}}).gpu;if(!api||gpu==='off')return false;
 try{const a=await api.requestAdapter({powerPreference:'high-performance'});if(!a)return false;const i=a.info??{};
  if(a.isFallbackAdapter||i.isFallbackAdapter||/swiftshader|llvmpipe|lavapipe|software/i.test(`${i.vendor} ${i.architecture} ${i.description}`))return false;
  (ort.env.webgpu as {adapter?:unknown}).adapter=a;return true;}catch{return false;}
}
async function start(pack:EmuruPack,progress:(loaded:number,total:number,stage:string)=>void):Promise<Engine>{
 const total=Object.values(pack.files).reduce((s,f)=>s+f.bytes,0);let before=0;
 const get=async(name:string)=>{const at=before,bytes=await emuruFile(pack,name,base,n=>progress(at+n,total,'download'));before=at+pack.files[name].bytes;progress(before,total,'download');return bytes;};
 const small=JSON.parse(new TextDecoder().decode(await get('small.json'))) as EmuruSmall;
 const build=async(backend:Engine['backend'])=>{
  const sessions={} as Engine['sessions'];
  try{
   for(const part of PARTS){
    const kept=part==='cross_kv'||part==='decoder_step',model=await get(`${part}.onnx`),data=await get(`${part}.onnx.data`);
    const names=kept?Array.from({length:small.layers},(_,i)=>['k','v'].map(j=>`${part==='cross_kv'?'cross':'present'}_${j}_${i}`)).flat():[];
    sessions[part]=await ort.InferenceSession.create(model,{executionProviders:[backend],graphOptimizationLevel:'all',logSeverityLevel:3,externalData:[{path:`${part}.onnx.data`,data}],
     ...backend==='webgpu'&&kept?{preferredOutputLocation:Object.fromEntries(names.map(n=>[n,'gpu-buffer' as const]))}:{}});
   }
   return {small,backend,sessions};
  }catch(e){for(const s of Object.values(sessions))await s.release().catch(()=>{});before=pack.files['small.json'].bytes;throw e;}
 };
 if(await graphicsCard())try{return await build('webgpu');}catch(e){console.warn('Emuru on the graphics card failed, using the processor',e);}
 return build('wasm');
}
// `style`: the line, already cropped to its ink and 64 px high.
async function draw({small,sessions}:Engine,style:Grey,styleText:string,text:string):Promise<Grey|undefined>{
 const W=style.width,x=new Float32Array(3*LINE*W),{heads:H,d_kv:K,layers:L}=small,f32=(d:Float32Array,dims:number[])=>new ort.Tensor('float32',d,dims);
 for(let c=0;c<3;c++)for(let i=0;i<LINE*W;i++)x[c*LINE*W+i]=style.data[i]/127.5-1;
 const ids=textIds(styleText+' '+text),hidden=(await sessions.text_encoder.run({input_ids:new ort.Tensor('int64',ids,[1,ids.length])})).hidden;
 const cross=await sessions.cross_kv.run({hidden}),seen=(await sessions.vae_encoder.run({image:f32(x,[1,3,LINE,W])})).latents.data as Float32Array;
 const start=toDecoder(seen,small),d=small.sos.length,first=new Float32Array(d+start.length);first.set(small.sos);first.set(start,d);
 let embeds=first,past:Record<string,ort.Tensor>={},latents=Float32Array.from(seen),stop=-1;
 for(let i=0;i<L;i++)for(const j of ['k','v'])past[`self_${j}_${i}`]=f32(new Float32Array(0),[1,H,0,K]);
 try{
  for(let step=stepBudget(W,styleText,text);step>0;step--){
   const out=await sessions.decoder_step.run({embeds:f32(embeds,[1,embeds.length/d,d]),hidden,...past,...cross});
   for(const t of Object.values(past))t.dispose();past={};
   for(let i=0;i<L;i++)for(const j of ['k','v'])past[`self_${j}_${i}`]=out[`present_${j}_${i}`];
   const one=out.latent.data as Float32Array,next=new Float32Array(latents.length+one.length);next.set(latents);next.set(one,latents.length);latents=next;
   stop=endOf(latents,small);if(stop>=0)break;embeds=toDecoder(one,small);
  }
 }finally{for(const t of [...Object.values(past),...Object.values(cross)])t.dispose();}
 const n=latents.length/small.pad.length,image=(await sessions.vae_decoder.run({latents:f32(latents,[1,n,small.pad.length])})).image,full=image.dims[3],px=image.data as Float32Array,end=stop>=0?stop*8:full,w=end-W;
 if(w<2)return undefined;
 // (The picture has one channel, grey.)
 const out=new Uint8Array(w*LINE);for(let y=0;y<LINE;y++)for(let i=0;i<w;i++){const v=px[y*full+W+i];out[y*w+i]=Math.max(0,Math.min(255,Math.round((v+1)*127.5)));}
 return dropStrays(trimPale({data:out,width:w,height:LINE}),text);
}
let queue=Promise.resolve();
self.onmessage=(event:MessageEvent)=>{queue=queue.then(async()=>{
 const m=event.data;
 try{
  if(m.type==='init'){
   base=m.base;gpu=m.gpu??'auto';
   ort.env.wasm.wasmPaths={mjs:new URL('ai/ort/ort-wasm-simd-threaded.jsep.mjs',base).href,wasm:new URL('ai/ort/ort-wasm-simd-threaded.jsep.wasm',base).href};
   ort.env.wasm.numThreads=self.crossOriginIsolated?Math.max(1,Math.min(8,(navigator.hardwareConcurrency||2)>>1)):1;ort.env.logLevel='error';
   self.postMessage({id:m.id});return;
  }
  engine??=(async()=>{const pack=await emuruPack(base);if(!pack)throw new Error('The AI letters model is not available here.');return start(pack,(loaded,total,stage)=>self.postMessage({id:m.id,progress:{loaded,total,stage}}));})().catch(e=>{engine=undefined;throw e;});
  const ready=await engine;if(m.type==='load'){self.postMessage({id:m.id,backend:ready.backend});return;}
  const drawn=await draw(ready,m.style,m.styleText,m.text);self.postMessage({id:m.id,backend:ready.backend,drawn});
 }catch(e){self.postMessage({id:m.id,error:e instanceof Error?e.message:String(e)});}
});};
