// The AI letters model's files: listed with their sizes and SHA-256 in
// ai/emuru/pack.json beside the app (made by `npm run assets:emuru`), checked
// on every load, and kept in this browser so the 498 MB come down once.
import {digest} from './crypto';
export type EmuruPack={version:string;base?:string;files:Record<string,{bytes:number;sha256:string}>};
const CACHE='bide-emuru-v1';
export async function emuruPack(base:string):Promise<EmuruPack|undefined>{
 try{const r=await fetch(new URL('ai/emuru/pack.json',base),{cache:'no-cache'});if(!r.ok||!/json/.test(r.headers.get('content-type')??''))return undefined;const pack=await r.json();return pack?.files?.['small.json']?pack:undefined;}catch{return undefined;}
}
const good=async(bytes:Uint8Array,want:{bytes:number;sha256:string})=>bytes.length===want.bytes&&Array.from(await digest(bytes),n=>n.toString(16).padStart(2,'0')).join('')===want.sha256;
export async function emuruFile(pack:EmuruPack,name:string,base:string,progress:(bytes:number)=>void=()=>{}):Promise<Uint8Array>{
 const want=pack.files[name],url=new URL(name,new URL(pack.base??'ai/emuru/',base)).href,key=`${url}?sha256=${want.sha256}`;
 let cache:Cache|undefined;try{cache=await caches.open(CACHE);}catch{/* storage refused: downloaded each visit */}
 try{const saved=await cache?.match(key);if(saved){const bytes=new Uint8Array(await saved.arrayBuffer());if(await good(bytes,want))return bytes;await cache!.delete(key);}}catch{/* a damaged copy is fetched again */}
 // A dropped connection goes on from where it stopped: one file is 220 MB.
 const bytes=new Uint8Array(want.bytes);let at=0;
 for(let failures=0;at<bytes.length;){
  const from=at;
  try{
   const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',...at?{headers:{Range:`bytes=${at}-`}}:{}});
   if(!r.ok||!r.body)throw new Error('The AI letters model could not be downloaded.');
   if(at&&r.status!==206)at=0;
   const reader=r.body.getReader();
   for(;;){const {value,done}=await reader.read();if(done)break;if(at+value.length>bytes.length){void reader.cancel();throw new RangeError('An AI letters model file has the wrong size.');}bytes.set(value,at);at+=value.length;progress(at);}
   if(at<bytes.length)throw new Error('The download of the AI letters model stopped early.');
  }catch(e){if(e instanceof RangeError)throw e;failures=at>from?1:failures+1;if(failures>3)throw e;await new Promise(r=>setTimeout(r,500*2**failures));}
 }
 if(at!==want.bytes||!await good(bytes,want))throw new Error('An AI letters model file failed its integrity check.');
 try{await cache?.put(key,new Response(bytes));}catch{/* storage full: it still works this time */}
 return bytes;
}

// Every file is already in this browser: a redraw downloads nothing.
export async function emuruKept(pack:EmuruPack,base:string):Promise<boolean>{
 try{const cache=await caches.open(CACHE);for(const [name,want] of Object.entries(pack.files))if(!await cache.match(`${new URL(name,new URL(pack.base??'ai/emuru/',base)).href}?sha256=${want.sha256}`))return false;return true;}catch{return false;}
}
