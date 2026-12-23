// Letters kept from documents edited earlier, to lend to a later document in
// the very same lettering (the next invoice of a series, scanned the same
// way). Kept in this browser only, never sent anywhere. A sheet holds each
// character at most twice, in alphabetical order: nothing of what the
// document said. Borrowing from one is verified like from another line of the
// page (letter-match.ts). Off, or forgotten, from the OCR settings.
export type LetterSheet={id:string;at:number;glyphs:{ch:string;x0:number;x1:number}[];height:number;baseline:number;tall:number;color:string;background:string;png:Blob};
const DB='bide-letters',STORE='sheets',KEEP=40,OFF='bide-letters-off';
let db:Promise<IDBDatabase>|undefined;
const open=()=>db??=new Promise<IDBDatabase>((resolve,reject)=>{
 if(typeof indexedDB==='undefined'){reject(new Error('No storage'));return;}
 const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE,{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('Storage is busy'));
}).catch(e=>{db=undefined;throw e;});
const run=async<T,>(mode:IDBTransactionMode,ask:(s:IDBObjectStore)=>IDBRequest<T>)=>{const d=await open();return new Promise<T>((resolve,reject)=>{const t=d.transaction(STORE,mode),r=ask(t.objectStore(STORE));t.oncomplete=()=>resolve(r.result);t.onerror=t.onabort=()=>reject(t.error);});};
export const lettersKept=()=>{try{return localStorage.getItem(OFF)!=='1';}catch{return false;}};
export async function keepLetters(on:boolean){try{if(on)localStorage.removeItem(OFF);else localStorage.setItem(OFF,'1');}catch{}if(!on)await forgetLetters();}
export const forgetLetters=()=>run('readwrite',s=>s.clear()).catch(()=>undefined);
// Newest first; none when storage is not available (a private window).
export async function letterSheets():Promise<LetterSheet[]>{if(!lettersKept())return [];try{return (await run('readonly',s=>s.getAll() as IDBRequest<LetterSheet[]>)).sort((a,b)=>b.at-a.at);}catch{return [];}}
// `instead`: sheets whose letters the new one now holds.
export async function saveSheet(sheet:LetterSheet,instead:string[]=[]){
 if(!lettersKept())return;
 try{await run('readwrite',s=>s.put(sheet));const old=(await letterSheets()).slice(KEEP).map(s=>s.id);for(const id of new Set([...instead,...old]))if(id!==sheet.id)await run('readwrite',s=>s.delete(id));}catch{}
}
