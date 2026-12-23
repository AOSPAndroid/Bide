// Runs the bundled ONNX models off the main thread. WebGPU (graphics card) is
// used when the browser offers one, otherwise multithreaded WebAssembly on the
// CPU; a model that fails on WebGPU is reloaded on the CPU.
import * as ort from 'onnxruntime-web';
import {modelBytes,type ModelProgress} from './ai-models';
type Feeds=Record<string,{data:Float32Array|BigInt64Array;dims:number[]}>;
type Loaded={session:ort.InferenceSession;backend:'webgpu'|'wasm'};
const sessions=new Map<string,Promise<Loaded>>();let base='',remote='',licence='',gpu:'auto'|'any'='auto',hardware:Promise<boolean>|undefined;
// Models kept on the CPU: on WebGPU, Segment Anything (int8) selected six
// times the object's area, LaMa does not load there and the server text
// detector (High accuracy) stops at its first MaxPool ("using ceil() in shape
// computation is not yet supported"), both falling back to the CPU after
// the wait. The others gave the CPU's results: the text detector
// and recognizer read the same text, upscaling, flattening and orientation
// matched to one level, background removal on all but 0.2% of edge pixels.
// The text recognizers too, as a precaution: every line comes with its own
// input width, the cost of that on a graphics card could not be measured
// here (no hardware GPU), and on the CPU a line takes milliseconds.
const CPU_ONLY=new Set(['sam-encoder','sam-decoder','lama','ppocr-det-server']),onCpu=(model:string)=>CPU_ONLY.has(model)||/^ppocr-.+-rec$/.test(model);
// WebGPU only on a graphics card. Where there is no usable one, a browser may
// offer a software adapter (SwiftShader): the same results, but the text
// detector took minutes per page on it instead of seconds on the CPU.
// `gpu` 'any' (tests) accepts it.
type Adapter={isFallbackAdapter?:boolean;info?:{isFallbackAdapter?:boolean;vendor?:string;architecture?:string;description?:string}};
const graphicsCard=()=>hardware??=(async()=>{
 const gpuApi=(navigator as Navigator&{gpu?:{requestAdapter:(options?:object)=>Promise<Adapter|null>}}).gpu;if(!gpuApi)return false;
 try{
  const adapter=await gpuApi.requestAdapter({powerPreference:'high-performance'});if(!adapter)return false;
  const info=adapter.info??{},software=!!(adapter.isFallbackAdapter||info.isFallbackAdapter)||/swiftshader|llvmpipe|lavapipe|software/i.test(`${info.vendor} ${info.architecture} ${info.description}`);
  if(software&&gpu!=='any')return false;
  (ort.env.webgpu as {adapter?:unknown}).adapter=adapter;return true;
 }catch{return false;}
})();
// ONNX retains a failed WASM initialization inside this worker. Clearing a
// model's session promise cannot make a later attempt initialize it again.
class RuntimeInitializationError extends Error{}

async function create(bytes:Uint8Array,backend:Loaded['backend'],onProgress?:(progress:ModelProgress)=>void):Promise<Loaded>{
 onProgress?.({stage:'prepare',loaded:bytes.byteLength,total:bytes.byteLength});
 return {session:await ort.InferenceSession.create(bytes,{executionProviders:[backend],graphOptimizationLevel:'all',logSeverityLevel:3}),backend};
}
// Models fetched while another one runs (type 'fetch'): reading a page needs
// the text detector, then the recognizer, which waited for its turn to download.
const fetching=new Map<string,Promise<Uint8Array>>();
function fetchEarly(model:string){
 if(fetching.has(model)||sessions.has(model))return;
 const bytes=modelBytes(model,base,undefined,remote?{remote,licence}:{});fetching.set(model,bytes);bytes.catch(()=>{});
}
function load(model:string,cpuOnly=false,onProgress?:(progress:ModelProgress)=>void){
 const key=cpuOnly?model+'#cpu':model;
 if(!sessions.has(key))sessions.set(key,(async()=>{
  const early=fetching.get(model);fetching.delete(model);
  const bytes=await early?.catch(()=>undefined)??await modelBytes(model,base,undefined,{onProgress,...(remote?{remote,licence}:{})});
  if(!cpuOnly&&!onCpu(model)&&await graphicsCard())try{return await create(bytes.slice(),'webgpu',onProgress);}catch{}
  try{return await create(bytes,'wasm',onProgress);}
  catch(e){throw new RuntimeInitializationError(e instanceof Error?e.message:String(e));}
 })().catch(e=>{sessions.delete(key);throw e;}));
 return sessions.get(key)!;
}
async function run(model:string,feeds:Feeds,cpuOnly=false,onProgress?:(progress:ModelProgress)=>void):Promise<{outputs:Feeds;backend:string}>{
 const {session,backend}=await load(model,cpuOnly,onProgress);
 try{
  const result=await session.run(Object.fromEntries(Object.entries(feeds).map(([k,v])=>[k,v.data instanceof BigInt64Array?new ort.Tensor('int64',v.data,v.dims):new ort.Tensor('float32',v.data,v.dims)])));
  return {backend,outputs:Object.fromEntries(Object.entries(result).map(([k,t])=>[k,{data:t.data as Float32Array,dims:[...t.dims]}]))};
 }catch(e){if(backend==='webgpu'&&!cpuOnly)return run(model,feeds,true,onProgress);throw e;}
}
async function handle(event:MessageEvent){
 const {id,type}=event.data;
 try{
  if(type==='init'){base=event.data.base;gpu=event.data.gpu==='any'?'any':'auto';remote=event.data.remote??'';licence=event.data.licence??'';ort.env.wasm.wasmPaths={mjs:new URL('ai/ort/ort-wasm-simd-threaded.jsep.mjs',base).href,wasm:new URL('ai/ort/ort-wasm-simd-threaded.jsep.wasm',base).href};ort.env.wasm.numThreads=self.crossOriginIsolated?Math.max(1,Math.min(4,navigator.hardwareConcurrency||1)):1;ort.env.logLevel='error';self.postMessage({id});return;}
  if('remote' in event.data){remote=event.data.remote??'';licence=event.data.licence??'';}
  const {outputs,backend}=await run(event.data.model,event.data.feeds,false,progress=>self.postMessage({id,progress}));
  self.postMessage({id,outputs,backend},{transfer:Object.values(outputs).map(o=>o.data.buffer as ArrayBuffer)});
 }catch(e){self.postMessage({id,error:e instanceof Error?e.message:String(e),restart:e instanceof RuntimeInitializationError});}
}
// ONNX's JSEP/WASM runtime shares session state across asynchronous calls.
// Recognition and automatic orientation can arrive together; await each whole
// operation before starting the next session creation or inference. A failed
// request reports to its own caller and cannot block later queued requests.
let operation=Promise.resolve();
self.onmessage=(event:MessageEvent)=>{
 if(event.data.type==='init'){void handle(event);return;}
 if(event.data.type==='fetch'){fetchEarly(event.data.model);return;}
 operation=operation.then(()=>handle(event),()=>handle(event));
};
