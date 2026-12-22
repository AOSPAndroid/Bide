// AI letters on this computer: the page's side of emuru.worker.ts.
import {LINE,inkedPart,type Grey} from '../emuru';
import {emuruPack,emuruKept} from './emuru-files';
export type EmuruProgress={loaded:number;total:number;stage:string};
type Waiting={resolve:(v:{backend?:string;drawn?:Grey})=>void;reject:(e:unknown)=>void;progress?:(p:EmuruProgress)=>void};
let worker:Worker|undefined,seq=0;const waiting=new Map<number,Waiting>();
export let emuruBackend='';
function stop(error:Error){worker?.terminate();worker=undefined;const all=[...waiting.values()];waiting.clear();for(const w of all)w.reject(error);}
function call(message:object,progress?:Waiting['progress']){
 const base=new URL('./',document.baseURI).href;
 if(!worker){
  worker=new Worker(new URL('./emuru.worker.ts',import.meta.url),{type:'module'});
  worker.onmessage=e=>{const w=waiting.get(e.data.id);if(!w)return;if(e.data.progress){w.progress?.(e.data.progress);return;}waiting.delete(e.data.id);if(e.data.error)w.reject(new Error(e.data.error));else w.resolve(e.data);};
  worker.onerror=e=>stop(new Error(e.message||'The AI letters model stopped.'));
  worker.postMessage({type:'init',id:0,base,gpu:(globalThis as {BIDE_AI_GPU?:string}).BIDE_AI_GPU});
 }
 const id=++seq;return new Promise<{backend?:string;drawn?:Grey}>((resolve,reject)=>{waiting.set(id,{resolve,reject,progress});worker!.postMessage({...message,id});});
}
let pack:ReturnType<typeof emuruPack>|undefined;
// Whether this copy of the app offers the model on this device, else undefined.
// Downloads nothing. `bytes`: the download; `slow`: no graphics card to use;
// `ready`: it is all here and has worked here, so an edit can use it unasked.
export type EmuruHere={bytes:number;slow:boolean;ready:boolean};
const WORKED='bide.aiLetters.worked',worked=(set?:boolean)=>{try{if(set===undefined)return localStorage.getItem(WORKED)==='1';if(set)localStorage.setItem(WORKED,'1');else localStorage.removeItem(WORKED);}catch{/* private mode: asked each time */}return false;};
async function graphicsCard(){
 try{const a=await(navigator as Navigator&{gpu?:{requestAdapter:(o?:object)=>Promise<{isFallbackAdapter?:boolean;info?:{isFallbackAdapter?:boolean;vendor?:string;architecture?:string;description?:string}}|null>}}).gpu?.requestAdapter({powerPreference:'high-performance'}),i=a?.info;
  return !!a&&!a.isFallbackAdapter&&!i?.isFallbackAdapter&&!/swiftshader|llvmpipe|lavapipe|software/i.test(`${i?.vendor} ${i?.architecture} ${i?.description}`);}catch{return false;}
}
export async function emuruHere():Promise<EmuruHere|undefined>{
 const base=new URL('./',document.baseURI).href,p=await(pack??=emuruPack(base));if(!p){pack=undefined;return undefined;}
 const slow=!await graphicsCard();
 // A phone or tablet without WebGPU has neither the speed nor the memory.
 if(slow&&matchMedia('(pointer:coarse) and (hover:none)').matches)return undefined;
 return {bytes:Object.values(p.files).reduce((s,f)=>s+f.bytes,0),slow,ready:!slow&&worked()&&await emuruKept(p,base)};
}
// `text` drawn like the line `style` (which says `styleText`), 64 px high, black on white; undefined: the model drew nothing.
export async function drawHere(style:HTMLCanvasElement,styleText:string,text:string,{signal,onProgress}:{signal?:AbortSignal;onProgress?:(p:EmuruProgress)=>void}={}):Promise<HTMLCanvasElement|undefined>{
 signal?.throwIfAborted();
 const grey=(c:HTMLCanvasElement):Grey=>{const px=c.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,c.width,c.height).data,data=new Uint8Array(c.width*c.height);for(let i=0;i<data.length;i++)data[i]=Math.round(px[4*i]*.299+px[4*i+1]*.587+px[4*i+2]*.114);return {data,width:c.width,height:c.height};};
 const [a,b]=inkedPart(grey(style)),line=document.createElement('canvas');line.width=Math.max(8,Math.floor((b-a)*LINE/style.height));line.height=LINE;
 const g=line.getContext('2d',{willReadFrequently:true})!;g.fillStyle='#fff';g.fillRect(0,0,line.width,LINE);g.imageSmoothingQuality='high';g.drawImage(style,a,0,b-a,style.height,0,0,line.width,LINE);
 // Stopping ends the worker; the files already downloaded are kept. (Not marked as working until it has: a device that runs out of memory is asked again.)
 const abort=()=>stop(new DOMException('Stopped','AbortError'));signal?.addEventListener('abort',abort,{once:true});worked(false);
 let reply;try{reply=await call({type:'draw',style:grey(line),styleText,text},onProgress);}finally{signal?.removeEventListener('abort',abort);}
 worked(true);emuruBackend=reply.backend??'';signal?.throwIfAborted();
 const d=reply.drawn;if(!d||!d.width)return undefined;
 const out=document.createElement('canvas');out.width=d.width;out.height=d.height;const image=new ImageData(d.width,d.height);for(let i=0;i<d.data.length;i++){image.data[4*i]=image.data[4*i+1]=image.data[4*i+2]=d.data[i];image.data[4*i+3]=255;}
 out.getContext('2d')!.putImageData(image,0,0);return out;
}
