import {ocrScripts,scriptLabels,type OcrScript} from './ai-image';
import {bundledFonts,systemFonts} from './font-catalog';
import type {OcrGrouping} from './ocr-segmentation';
import type {ReplacementBackground} from './detected-text';
import type {TextRegion} from './text-regions';
import {useEffect,useRef,useState} from 'react';
import {bundledOcrLanguages,defaultOcrLanguages,languageLabel,type OcrLanguage} from './ocr-languages';
import {letterSheets,lettersKept,keepLetters} from './letter-store';
import {aiLettersServer,setAiLettersServer,serverHost} from './ai-letters';
import {HOSTED_BUILD} from './build-flags';

export type OcrSettings={font:string;style:string;grouping:OcrGrouping;background:ReplacementBackground;color:string;padding:number;thorough:boolean;languages:string[];matchBlur:boolean;engine:'tesseract'|'paddle';aiSharpen:boolean;script:OcrScript|'auto';accurate:boolean;editMode:'letters'|'font'};
export const defaultOcrSettings:OcrSettings={font:'Liberation Sans',style:'auto',grouping:'smart',background:'sampled',color:'#ffffff',padding:-1,thorough:false,languages:defaultOcrLanguages,matchBlur:true,engine:'paddle',aiSharpen:false,script:'auto',accurate:false,editMode:'letters'};

type Props={yourFonts?:string[];webFonts?:string[];onAddFont?:()=>void;ai:boolean;status:string;regions:TextRegion[];show:boolean;onShow:(show:boolean)=>void;settings:OcrSettings;onChange:(patch:Partial<OcrSettings>)=>void;scanning:boolean;onRescan:()=>void;onConvertAll:()=>void;onFindReplace:()=>void;onProofread:()=>void;tilt?:string;onStraighten?:()=>void};

export default function TextDetectionBar({yourFonts=[],webFonts=[],onAddFont,ai,status,regions,show,onShow,settings,onChange,scanning,onRescan,onConvertAll,onFindReplace,onProofread,tilt,onStraighten}:Props){
 const [available,setAvailable]=useState<OcrLanguage[]>([]);
 useEffect(()=>{let live=true;void bundledOcrLanguages().then(list=>{if(live)setAvailable(list);});return()=>{live=false;};},[]);
 const ocr=regions.some(r=>r.kind==='ocr'),menu=useRef<HTMLDetailsElement>(null),[more,setMore]=useState(false);
 // The settings dropdown closes on a click or Escape outside it, like a menu.
 useEffect(()=>{const close=(e:Event)=>{const d=menu.current;if(d?.open&&(e instanceof KeyboardEvent?e.key==='Escape':!d.contains(e.target as Node)))d.open=false;};document.addEventListener('pointerdown',close);document.addEventListener('keydown',close);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close);};},[]);
 const toggle=(code:string,on:boolean)=>{const next=available.map(l=>l.code).filter(c=>c===code?on:settings.languages.includes(c));if(next.length)onChange({languages:next});};
 return <div className={`text-detection-bar${more?' more':''}`}>
  <label><input type="checkbox" checked={show} onChange={e=>onShow(e.target.checked)}/>Edit detected text</label>
  <span title={status}>{status||'Open a page to detect its text'}</span>
  {/* Phones: the actions fold behind More and wrap below when shown (mobile-chrome.css). */}
  <button className="ocr-more" aria-expanded={more} onClick={()=>setMore(v=>!v)}>{more?'Less':'More'}</button>
  {tilt&&onStraighten&&<button className="straighten-hint" disabled={scanning} title={`The page looks ${tilt}. Straightening it first helps text recognition; Undo restores it.`} onClick={onStraighten}>Straighten ({tilt})</button>}
  {ocr&&<>
   <button disabled={scanning} title="List words the dictionary does not know or letters the recognizer was unsure of, with one-click fixes." onClick={onProofread}>Proofread</button>
   <button disabled={scanning} title="Replace a word or phrase everywhere it was detected, in one step." onClick={onFindReplace}>Find & replace</button>
   <button disabled={scanning} title="Replace every detected line with new font text. Choose New font in OCR settings first; this can change the original lettering." onClick={onConvertAll}>Convert all to font text</button>
  </>}
  <details ref={menu} className="ocr-settings"><summary title="OCR font, weight, engine, languages and background cleanup">OCR settings</summary><div className="ocr-settings-panel"><button className="ocr-settings-done" onClick={()=>{if(menu.current)menu.current.open=false;}}>Done</button>
  {ocr&&<>
   <label title="Images contain no font metadata. Choose the closest appearance before editing; use Font family afterward.">OCR font<select aria-label="OCR replacement font" value={settings.font} onChange={e=>onChange({font:e.target.value})}>
    {yourFonts.length>0&&<optgroup label="Your fonts">{yourFonts.map(f=><option key={f} value={f}>{f}</option>)}</optgroup>}{webFonts.length>0&&<optgroup label="Open fonts">{webFonts.map(f=><option key={f} value={f}>{f}</option>)}</optgroup>}<optgroup label="Bundled · available offline">{bundledFonts.map(f=><option key={f.family} value={f.family}>{f.family}</option>)}</optgroup>
    <optgroup label="Workplace / system · must be installed">{systemFonts.map(f=><option key={f} value={f}>{f}</option>)}</optgroup>
   </select></label>
   {onAddFont&&<button title="Add your own font file (TTF, OTF, WOFF). It stays in this browser and is tried first when matching scanned text." onClick={onAddFont}>Add your font…</button>}
   <label title="Choose the original lettering style before clicking detected text; sizing uses this font face.">OCR weight<select aria-label="OCR replacement weight" value={settings.style} onChange={e=>onChange({style:e.target.value})}>
    <option value="auto">Auto (match strokes)</option><option value="regular">Regular</option><option value="bold">Bold</option><option value="italic">Italic</option><option value="bold-italic">Bold italic</option>
   </select></label>
   <label title="Soften each replacement to match the blur measured on the original letters, so it blends in. Convert all always makes crisp text."><input type="checkbox" aria-label="Match original blur" checked={settings.matchBlur} onChange={e=>onChange({matchBlur:e.target.checked})}/>Match blur</label>

  </>}
   <label title="Original lettering keeps the scan pixels or exact embedded PDF font. New font explicitly allows a replacement typeface.">Edit with<select aria-label="Edit image text with" value={settings.editMode} onChange={e=>onChange({editMode:e.target.value as OcrSettings['editMode']})}>
    <option value="letters">{ocr?'Original letters':'Original PDF font'}</option><option value="font">New font</option>
   </select></label>
  {ocr&&<KeptLetters/>}
  {ocr&&!HOSTED_BUILD&&<AiLettersSetting/>}
  <label title="Smart splits large gaps such as avatar initials beside a message. Words lets you edit each word separately.">OCR selection<select aria-label="OCR selection grouping" value={settings.grouping} onChange={e=>onChange({grouping:e.target.value as OcrGrouping})}>
   <option value="smart">Smart groups</option><option value="words">Individual words</option><option value="lines">Whole lines</option>
  </select></label>
  {ai&&<label title="AI OCR (PaddleOCR) reads blurry screenshots and photos better, covers all Latin-script languages at once, and also reads Cyrillic, Greek, Arabic, Korean, Chinese and Japanese. Models run on your device. Standard uses Tesseract with the languages chosen below.">OCR engine<select aria-label="OCR engine" value={settings.engine} onChange={e=>onChange({engine:e.target.value as OcrSettings['engine']})}>
   <option value="tesseract">Standard</option><option value="paddle">AI (PaddleOCR)</option>
  </select></label>}
  {ai&&settings.engine==='paddle'&&<label title="Auto reads Latin text and switches to another alphabet when the Latin model is unsure. Choosing the alphabet is faster and avoids mix-ups between look-alike letters.">Alphabet<select aria-label="OCR alphabet" value={settings.script} onChange={e=>onChange({script:e.target.value as OcrSettings['script']})}>
   <option value="auto">Auto</option>{ocrScripts.map(s=><option key={s} value={s}>{scriptLabels[s]}</option>)}
  </select></label>}
  {ai&&settings.engine==='paddle'&&<label title="Find text with the larger PaddleOCR server detector: better for text over pictures, maps and photos (on the benchmark, words found on a map rose from 91% to 96%). No gain on plain documents, and about 5x slower."><input type="checkbox" aria-label="High accuracy OCR" checked={settings.accurate} onChange={e=>onChange({accurate:e.target.checked})}/>High accuracy</label>}
  {ai&&<label title="Before reading small or soft text, enlarge and sharpen the image with AI (Real-ESRGAN). Slower; skipped for large pages."><input type="checkbox" aria-label="AI sharpen before OCR" checked={settings.aiSharpen} onChange={e=>onChange({aiSharpen:e.target.checked})}/>AI sharpen</label>}
  {(!ai||settings.engine==='tesseract')&&available.length>1&&<details className="ocr-languages"><summary aria-label="OCR languages" title="Languages on the page. Fewer languages scan faster and misread less.">OCR languages: {languageLabel(settings.languages,available)}</summary><div>{available.map(l=><label key={l.code}><input type="checkbox" aria-label={`OCR language ${l.name}`} checked={settings.languages.includes(l.code)} disabled={settings.languages.length===1&&settings.languages.includes(l.code)} onChange={e=>toggle(l.code,e.target.checked)}/>{l.name}</label>)}</div></details>}
  {(!ai||settings.engine==='tesseract')&&<label title="Thorough adds a second, sparse-text pass that can find isolated labels such as buttons and badges. Takes about twice as long.">OCR scan<select aria-label="OCR scan depth" value={settings.thorough?'thorough':'standard'} onChange={e=>onChange({thorough:e.target.value==='thorough'})}>
   <option value="standard">Standard</option><option value="thorough">Thorough (slower)</option>
  </select></label>}
  <label title="Applies to the next detected image text. Smooth repair follows nearby gradients; use Clone or Healing for detailed textures.">Replacement background<select aria-label="Text replacement background" value={settings.background} onChange={e=>onChange({background:e.target.value as ReplacementBackground})}>
   <option value="repair">Repair smooth background</option>{ai&&<option value="ai">AI fill (textures, photos)</option>}<option value="sampled">Sampled color</option><option value="solid">Solid color</option><option value="transparent">Clear to transparent</option>
  </select></label>
  <label title="Leave blank for the automatic 0.8.6 cleanup margin, or set a custom pixel margin">Cleanup padding<input aria-label="Text cleanup padding" type="number" min="0" max="20" step="1" placeholder="Auto" value={settings.padding<0?'':settings.padding} onChange={e=>onChange({padding:e.target.value===''?-1:Math.max(0,Math.min(20,Number(e.target.value)||0))})}/></label>
  {settings.background==='solid'&&<input type="color" aria-label="Replacement background color" value={settings.color} onChange={e=>onChange({color:e.target.value})}/>}
  </div></details>
  <button disabled={scanning} onClick={onRescan}>Rescan</button>
 </div>;
}

// Letters kept on this device for later documents in the same lettering (letter-store.ts).
function KeptLetters(){
 const [on,setOn]=useState(lettersKept()),[count,setCount]=useState(0);
 useEffect(()=>{let live=true;void letterSheets().then(l=>{if(live)setCount(l.length);});return()=>{live=false;};},[on]);
 return <label title="Letters of the scans you edit are kept in this browser, to lend one to a later document in the very same lettering. Single letters only, never the text, and nothing is uploaded. Turning this off deletes them."><input type="checkbox" checked={on} onChange={e=>{const next=e.target.checked;setOn(next);void keepLetters(next);}}/>Remember letters on this device{on&&count?` (${count} lettering${count===1?'':'s'})`:''}</label>;
}
// The optional AI letters server (tools/emuru-server). Empty: off. Set: a refused
// edit offers "Redraw with AI", which names the server before the line is uploaded.
function AiLettersSetting(){
 const saved=aiLettersServer(),[url,setUrl]=useState(saved?.url??''),[token,setToken]=useState(saved?.token??'');
 const save=(u:string,t:string)=>{const v=u.trim();setAiLettersServer(/^https?:\/\/\S+$/.test(v)?{url:v,...t.trim()?{token:t.trim()}:{}}:undefined);};
 return <details className="ai-letters-setting"><summary title="Optional. When a scanned line lacks a letter, it can be redrawn in the same lettering by an AI model on a server, after you agree to upload that line.">AI letters server{saved?`: ${serverHost(saved)}`:' (off)'}</summary>
  <label>Address<input aria-label="AI letters server address" placeholder="https://… (empty: off)" value={url} onChange={e=>setUrl(e.target.value)} onBlur={()=>save(url,token)}/></label>
  <label>Token<input aria-label="AI letters server token" type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)} onBlur={()=>save(url,token)}/></label>
 </details>;
}
