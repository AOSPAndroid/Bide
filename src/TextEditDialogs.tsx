import {useEffect,useRef,useState} from 'react';
import type {Doubt} from './spelling';
import {applySuggestion} from './spelling';
import {doubtfulLetters} from './ocr-regions';
import {ModalShell} from './ui-kit';
import type {EmuruHere} from './browser/emuru';
import type {TextRegion} from './text-regions';

// Edit one detected line: the new text is drawn with the image's own letters
// when they are available. Unavailable lettering leaves the original unchanged.
// A digital PDF's line is written again in its own font; `asTextbox` opens it
// as a text layer instead.
// `refusal`: why the last Apply could not keep the original letters; `useFont`
// then offers this one line in a font, as an explicit choice; `useAi` offers
// to have the missing letters redrawn by AI: on this computer (`host` not
// given; `size` the model's, loaded on first use), or on the server the user
// set, named before the line is uploaded to it.
export function EditTextDialog({region,initial,pending=false,loading=false,close,apply,asTextbox,refusal,useFont,useAi}:{region:TextRegion;initial?:string;pending?:boolean;loading?:boolean;close:()=>void;apply:(text:string)=>void;asTextbox?:(text:string)=>void;refusal?:string;useFont?:(text:string)=>void;useAi?:{host?:string;here?:EmuruHere;run:(text:string)=>void}}){
 const [value,setValue]=useState(initial??region.text),doubts=useDoubts(value,value===region.text?doubtfulLetters(region):[]),pdf=region.kind==='pdf',unavailable=pending||loading;
 return <ModalShell title={pdf?'Edit PDF text':'Edit image text'} close={close}>
  <p className="muted">{pdf?'Written in the PDF\'s own font.':"Made from this page's own letters, so it matches the original."} If that is not possible, nothing changes and you can choose a font instead.</p>
  <label className="stacked-label">Text<input aria-label="New text" value={value} onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if(!unavailable&&e.key==='Enter'&&value!==region.text)apply(value);}}/></label>
  {loading&&<p className="notice" role="status">The page is opening. Your text is kept; apply it when the page is ready.</p>}
  <DoubtList doubts={doubts} onPick={(d,s)=>setValue(v=>applySuggestion(v,d,s))}/>
  {refusal&&<p className="notice lettering-refusal" role="alert">Cannot keep the original lettering: {refusal} Nothing was changed.</p>}
  {refusal&&useAi&&<p className="muted ai-letters-consent">{useAi.host?<>Redraw with AI uploads this line's image and its text to {useAi.host} to draw the missing letters in the same lettering. Nothing else leaves this device.</>:<>Redraw with AI draws the missing letters in the same lettering, on this device. Nothing is uploaded.{useAi.here?.ready===false?` The first use loads the model (${Math.round(useAi.here.bytes/1e6)} MB).`:''}{useAi.here?.slow?' Without a graphics card, each word takes several seconds.':''}</>}</p>}
  <div className="dialog-actions text-edit-actions"><button className="secondary" disabled={pending} onClick={close}>Cancel</button>{asTextbox&&<button className="secondary" disabled={unavailable} onClick={()=>asTextbox(value)}>New font text box</button>}{refusal&&useFont&&<button className="secondary" disabled={unavailable||!value.trim()} onClick={()=>useFont(value)}>Use a font for this edit</button>}{refusal&&useAi&&<button className="secondary" disabled={unavailable||!value.trim()} onClick={()=>useAi.run(value)}>Redraw with AI</button>}<button className="primary" disabled={unavailable||!value.trim()||value===region.text} onClick={()=>apply(value)}>{pending?'Applying…':'Apply'}</button></div>
 </ModalShell>;
}

export const findMatches=(regions:TextRegion[],find:string,matchCase:boolean)=>find?regions.filter(r=>r.kind==='ocr'&&(matchCase?r.text:r.text.toLowerCase()).includes(matchCase?find:find.toLowerCase())):[];
export function replaceText(text:string,find:string,replacement:string,matchCase:boolean){
 if(!find)return text;
 return text.replace(new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),matchCase?'g':'gi'),()=>replacement);
}

// Replace a word or phrase everywhere it was detected on the page, in one step.
export function FindReplaceDialog({regions,close,apply}:{regions:TextRegion[];close:()=>void;apply:(find:string,replacement:string,matchCase:boolean)=>void}){
 const [find,setFind]=useState(''),[replacement,setReplacement]=useState(''),[matchCase,setMatchCase]=useState(true);
 const matches=findMatches(regions,find,matchCase);
 return <ModalShell title="Find and replace in image text" close={close}>
  <label className="stacked-label">Find<input aria-label="Find text" value={find} onChange={e=>setFind(e.target.value)}/></label>
  <label className="stacked-label">Replace with<input aria-label="Replace with" value={replacement} onChange={e=>setReplacement(e.target.value)}/></label>
  <label className="check-label"><input type="checkbox" checked={matchCase} onChange={e=>setMatchCase(e.target.checked)}/>Match case</label>
  <p className="muted" aria-live="polite">{find?`${matches.length} detected ${matches.length===1?'line contains':'lines contain'} "${find}".`:'Type the text to find in the detected lines.'}{matches.length?' Letters are reused from the image where possible; Undo restores everything.':''}</p>
  <div className="dialog-actions"><button className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={!matches.length||find===replacement} onClick={()=>apply(find,replacement,matchCase)}>Replace all</button></div>
 </ModalShell>;
}

// Proofread `text` in the background (spelling worker), again after typing pauses.
export function useDoubts(text:string,unsure:number[]){
 const [doubts,setDoubts]=useState<Doubt[]>([]),key=unsure.join(',');
 useEffect(()=>{let live=true;const t=setTimeout(()=>{void import('./browser/spelling').then(m=>m.proofread(text,unsure)).then(d=>{if(live)setDoubts(d);}).catch(()=>{if(live)setDoubts([]);});},250);return()=>{live=false;clearTimeout(t);};},[text,key]);
 return doubts;
}

export function DoubtList({doubts,onPick}:{doubts:Doubt[];onPick:(d:Doubt,replacement:string)=>void}){
 if(!doubts.length)return null;
 return <div className="doubts" aria-label="Check spelling"><span className="muted">Check spelling</span>
  {doubts.map(d=><div key={d.start+d.word} className="doubt"><strong className={d.unsure?'unsure':''} title={d.unsure?'The recognizer was unsure of some letters':'Not in the dictionary'}>{d.word}</strong>
   {d.suggestions.length?d.suggestions.map(s=><button key={s} onClick={()=>onPick(d,s)} aria-label={`Use ${s}`}>{s}</button>):<span className="muted">no suggestion</span>}</div>)}
 </div>;
}

// Every doubtful word on the page, with one-click fixes rebuilt from the image's own letters.
export function ProofreadDialog({regions,close,apply,edit}:{regions:TextRegion[];close:()=>void;apply:(region:TextRegion,text:string)=>Promise<boolean|void>|boolean|void;edit?:(region:TextRegion)=>void}){
 const ocr=regions.filter(r=>r.kind==='ocr'),[items,setItems]=useState<{region:TextRegion;doubts:Doubt[]}[]|null>(null);
 // Fields flagged at scan time (a format that cannot be right, a low confidence) are listed too, first.
 const flagged=ocr.filter(r=>r.doubt&&!/letters were hard/.test(r.doubt));
 useEffect(()=>{let live=true;void import('./browser/spelling').then(async m=>{const out=[];for(const region of ocr){const doubts=await m.proofread(region.text,doubtfulLetters(region));if(doubts.length||flagged.includes(region))out.push({region,doubts});}out.sort((a,b)=>+flagged.includes(b.region)-+flagged.includes(a.region));if(live)setItems(out);}).catch(()=>{if(live)setItems([]);});return()=>{live=false;};},[]);
 return <ModalShell title="Proofread image text" close={close}>
  <p className="muted">Words the dictionary does not know, or with letters the recognizer was unsure of. A fix rebuilds the word from the image's own letters; Undo restores it.</p>
  {items===null?<p className="muted" aria-live="polite">Checking {ocr.length} lines…</p>:items.length?<div className="proofread-list">{items.map(({region,doubts})=><div key={region.id} className="proofread-line"><span className="line-text">{region.text}</span>{flagged.includes(region)&&<p className="proofread-reason">{region.doubt}{edit&&<button className="secondary small" onClick={()=>edit(region)}>Edit</button>}</p>}<DoubtList doubts={doubts} onPick={(d,s)=>{void Promise.resolve(apply(region,applySuggestion(region.text,d,s))).then(success=>{if(success!==false)setItems(list=>list&&list.filter(i=>i.region!==region));});}}/></div>)}</div>:<p className="muted" aria-live="polite">Nothing to check: every word is in the dictionary.</p>}
  <div className="dialog-actions"><button className="secondary" onClick={close}>Close</button></div>
 </ModalShell>;
}

// A line edited where it stands: a field over the line, in its size and
// colour, with the caret where it was clicked. Enter (or a click elsewhere)
// applies the text as the dialog would; Escape leaves the line as it was.
export function InlineTextEdit({region,zoom,family,caret,pending,apply,cancel}:{region:TextRegion;zoom:number;family:string;caret:number;pending:boolean;apply:(text:string)=>void;cancel:()=>void}){
 const [value,setValue]=useState(region.text),input=useRef<HTMLInputElement>(null),done=useRef(false);
 useEffect(()=>{const el=input.current;if(!el)return;el.focus();el.setSelectionRange(caret,caret);},[]);
 const finish=(apply_:boolean)=>{if(done.current)return;done.current=true;if(apply_&&value.trim()&&value!==region.text)apply(value);else cancel();};
 const size=region.size*zoom;
 return <input ref={input} className="inline-text-edit" aria-label="Edit this line" value={value} disabled={pending} spellCheck={false}
  style={{left:region.left*zoom-2,top:region.top*zoom-(size*1.3-region.height*zoom)/2,width:Math.max(region.width*zoom+size*4,size*6),height:size*1.3,fontSize:size,fontFamily:`"${family}", sans-serif`,fontWeight:region.bold?700:400,fontStyle:region.italic?'italic':'normal',color:region.color,background:region.background||'#ffffff'}}
  onChange={e=>setValue(e.target.value)} onBlur={()=>finish(true)}
  onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();finish(true);}else if(e.key==='Escape'){e.preventDefault();finish(false);}}}/>;
}
