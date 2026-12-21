import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,FilePlus2,FileText,FormInput,Inbox,ReceiptText,ShieldCheck,Trash2,Users} from 'lucide-react';
import InvoiceEditor from './InvoiceEditor';
import FirstInvoice from './FirstInvoice';
import {opensFirstInvoice} from './discovery';
import {totals,checkInvoice,type Party} from './einvoice';
import {loadDocuments,saveDocuments,emptyDocuments,newInvoice,creditNoteFor,newId,type DocumentsData,type StoredInvoice} from './invoice-store';
import {download} from './model';

const money=(v:number,currency:string)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency}).format(v);
const kind={'380':'Invoice','381':'Credit note','386':'Prepayment'} as const;
const reinsert=<T extends {id:string}>(list:T[],item:T,at:number)=>list.some(x=>x.id===item.id)?list:[...list.slice(0,at),item,...list.slice(at)];
// An Undo reaches the workspace even if it was left and opened again meanwhile.
let restoreInto:((change:(d:DocumentsData)=>DocumentsData)=>void)|null=null;

// Business documents: e-invoices (Factur-X, UBL, CII) made here, and PDF
// forms, which open in the editor's form panel.
export default function Documents({onFillForm,notify,ocrEngine}:{onFillForm:()=>void;notify:(message:string,action?:{label:string;run:()=>void})=>void;ocrEngine:'tesseract'|'paddle'}){
 const [data,setData]=useState<DocumentsData|null>(null),[open,setOpen]=useState<string|null>(null),[guided,setGuided]=useState<string|null>(null),welcomed=useRef(false),openGuide=useRef<()=>void>(()=>{});
 const latest=useRef<DocumentsData|null>(null),newest=useRef<DocumentsData|null>(null),picker=useRef<HTMLInputElement>(null),[reading,setReading]=useState(''),busy=useRef(false);
 useEffect(()=>{let live=true;loadDocuments().then(d=>{if(live){latest.current=d;setData(d);}},()=>{if(live){notify('Saved invoices could not be read in this browser.');setData(emptyDocuments());}});return()=>{live=false;};},[]);
 // Saved a moment after the last change, like the editor's autosave, and at once when the page is hidden or the workspace closes.
 const flush=()=>{const d=newest.current;if(!d||d===latest.current)return;latest.current=d;saveDocuments(d).catch(()=>notify('Invoices could not be saved in this browser. Download them to keep a copy.'));};
 useEffect(()=>{newest.current=data;if(!data||data===latest.current)return;const timer=setTimeout(flush,400);return()=>clearTimeout(timer);},[data]);
 useEffect(()=>{
  restoreInto=change=>setData(d=>d&&change(d));
  // An open invoice is a history entry, so a phone's Back returns to the list. One left over from a reload or another workspace is the list again.
  if(history.state?.invoice){const {invoice:_,...rest}=history.state;history.replaceState(rest,'');}
  const pop=(e:PopStateEvent)=>setOpen(e.state?.invoice??null),hidden=()=>{if(document.visibilityState==='hidden')flush();};
  addEventListener('popstate',pop);addEventListener('pagehide',flush);document.addEventListener('visibilitychange',hidden);
  // Leaving the workspace closes the invoice, so its entry goes too and Back leaves bide as it does from the list.
  return()=>{restoreInto=null;flush();if(history.state?.invoice)history.back();removeEventListener('popstate',pop);removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',hidden);};
 },[]);
 // Coming from the French invoice page: straight to the guide, unless invoices were already made here.
 useEffect(()=>{if(!data||welcomed.current)return;welcomed.current=true;if(opensFirstInvoice(location.search)&&!data.invoices.some(s=>s.status==='issued'))openGuide.current();},[data]);
 if(!data)return <main className="documents-workspace" aria-label="Documents workspace"><p className="muted">Loading…</p></main>;
 const update=(change:(d:DocumentsData)=>DocumentsData)=>setData(d=>d&&change(d));
 const put=(s:StoredInvoice)=>update(d=>({...d,invoices:d.invoices.some(x=>x.id===s.id)?d.invoices.map(x=>x.id===s.id?s:x):[s,...d.invoices]}));
 const show=(id:string)=>{const state={...history.state,invoice:id};if(history.state?.invoice)history.replaceState(state,'');else history.pushState(state,'');setOpen(id);};
 const close=()=>{if(history.state?.invoice)history.back();setOpen(null);};
 const start=(s:StoredInvoice)=>{put(s);show(s.id);};
 // Deleting offers an Undo for a few seconds rather than asking first.
 const undoable=(text:string,restore:(d:DocumentsData)=>DocumentsData)=>notify(text,{label:'Undo',run:()=>{if(restoreInto)restoreInto(restore);else loadDocuments().then(d=>saveDocuments(restore(d))).catch(()=>notify('The deletion could not be undone.'));}});
 const current=data.invoices.find(s=>s.id===open);
 // The guide goes on with a draft it left unfinished rather than numbering a second one.
 const guide=()=>{const draft=data.invoices.find(s=>s.status==='draft'&&s.invoice.type==='380'&&!s.source)??newInvoice(data);setGuided(draft.id);start(draft);};
 openGuide.current=guide;

 async function issue(s:StoredInvoice,french=false){
  const inv=s.invoice;
  if(checkInvoice(inv).some(i=>i.severity==='error'))return;
  if(data!.invoices.some(x=>x.id!==s.id&&x.status==='issued'&&x.invoice.type===inv.type&&x.invoice.number===inv.number)){notify(french?`Le numéro ${inv.number} est déjà utilisé.`:`Number ${inv.number} is already used by an issued document.`);return;}
  try{
   const {invoiceFile}=await import('./browser/invoice-files'),file=await invoiceFile(inv,'facturx',french?'fr':data!.language);
   download(file.blob,file.name);
   const issued:StoredInvoice={...s,status:'issued',issued:new Date().toISOString(),updated:new Date().toISOString()};
   // Your details and payment settings are remembered for the next invoice.
   update(d=>({...d,seller:inv.seller,payment:{...inv.payment,terms:inv.payment.terms},exemptionReason:inv.exemptionReason??d.exemptionReason,invoices:d.invoices.map(x=>x.id===s.id?issued:x)}));
   if(!french)notify(`${kind[inv.type]} ${inv.number} issued and downloaded as Factur-X.`);
  }catch(e){notify(`${french?'La facture n’a pas pu être créée':'The invoice could not be created'}: ${e instanceof Error?e.message:e}`);}
 }
 async function save(s:StoredInvoice,format:'facturx'|'ubl'|'cii'){
  try{const {invoiceFile}=await import('./browser/invoice-files'),file=await invoiceFile(s.invoice,format,data!.language);download(file.blob,file.name);}
  catch(e){notify(`The file could not be created: ${e instanceof Error?e.message:e}`);}
 }
 // A received e-invoice is kept read only with its original file; a scan becomes a draft to check.
 async function openInvoice(file:File){
  // One file at a time: a second tap while reading would make a duplicate draft.
  if(busy.current)return;busy.current=true;setReading(`Opening ${file.name}…`);
  try{
   const {importInvoiceFile}=await import('./browser/invoice-import'),got=await importInvoiceFile(file,{engine:ocrEngine,onStatus:setReading}),now=new Date().toISOString();
   if(got.kind==='einvoice'){
    const format=/\.xml$/i.test(file.name)?got.read.format:'facturx';
    start({id:newId(),status:'received',invoice:got.read.invoice,updated:now,source:{name:file.name,format,warnings:got.read.warnings,original:file}});
   }else{
    const {invoice,missing,notes}=got.scan,draft=newInvoice(data!);
    start({...draft,invoice:{...invoice,number:invoice.number||draft.invoice.number,payment:{...draft.invoice.payment,...Object.fromEntries(Object.entries(invoice.payment).filter(([,v])=>v))}},
     source:{name:file.name,format:'scan',warnings:[...notes,...(missing.length?[`Not found: ${missing.join(', ')}.`]:[])]}});
   }
  }catch(e){notify(e instanceof Error?e.message:String(e));}finally{busy.current=false;setReading('');}
 }
 const saveClient=(p:Party)=>{update(d=>{const same=d.clients.find(c=>c.name===p.name);return {...d,clients:same?d.clients.map(c=>c===same?{...p,id:c.id}:c):[...d.clients,{...p,id:newId()}]};});notify(`${p.name} saved as a client.`);};

 if(current&&current.id===guided)return <main className="documents-workspace editing" aria-label="Documents workspace">
  <FirstInvoice stored={current} onChange={invoice=>put({...current,invoice,updated:new Date().toISOString()})} onIssue={()=>issue(current,true)} onDownload={()=>void save(current,'facturx')} onFull={()=>setGuided(null)} onClose={close}/>
 </main>;
 if(current)return <main className="documents-workspace editing" aria-label="Documents workspace">
  <InvoiceEditor stored={current} clients={data.clients} language={data.language} setLanguage={language=>update(d=>({...d,language}))}
   onChange={invoice=>put({...current,invoice,updated:new Date().toISOString()})} onBack={close}
   onIssue={()=>void issue(current)} onDownload={f=>void save(current,f)} onSaveClient={saveClient}
   onCreditNote={()=>start(creditNoteFor(data,current))}
   onDuplicate={()=>{const copy=newInvoice(data,current.invoice.type==='381'?'380':current.invoice.type);start({...copy,invoice:{...current.invoice,type:copy.invoice.type,number:copy.invoice.number,issueDate:copy.invoice.issueDate,dueDate:copy.invoice.dueDate,precedingInvoice:undefined}});}}
   onDownloadOriginal={()=>{const o=current.source?.original;if(o)download(o,current.source!.name);}}
   onDelete={()=>{const gone=current,at=data.invoices.indexOf(gone),n=gone.invoice.number;update(d=>({...d,invoices:d.invoices.filter(x=>x.id!==gone.id)}));close();
    undoable(`${gone.status==='received'?'Received invoice':'Draft'}${n?` ${n}`:''} deleted.`,d=>({...d,invoices:reinsert(d.invoices,gone,at)}));}}/>
 </main>;

 const issued=data.invoices.filter(s=>s.status==='issued'),drafts=data.invoices.filter(s=>s.status==='draft'),received=data.invoices.filter(s=>s.status==='received');
 const row=(s:StoredInvoice)=>{const inv=s.invoice,t=totals(inv);return <tr key={s.id} onClick={()=>show(s.id)}>
  <td><button className="invoice-link" onClick={e=>{e.stopPropagation();show(s.id);}}>{inv.number||'(no number)'}</button></td><td>{kind[inv.type]}</td><td>{(s.status==='received'?inv.seller.name:inv.buyer.name)||'—'}</td><td>{inv.issueDate}</td><td className="amount">{money(inv.type==='381'?-t.grandTotal:t.grandTotal,inv.currency)}</td>
  <td><span className={`invoice-status ${s.status}`}>{s.status==='issued'?'Issued':s.status==='received'?'Received':'Draft'}</span></td></tr>;};
 return <main className="documents-workspace" aria-label="Documents workspace"><div className="pdf-home-content">
  <header className="pdf-home-heading"><div><span className="workspace-eyebrow">DOCUMENTS</span><h1>Invoices and forms</h1><p>Create e-invoices in Factur-X, the format of the French 2026 reform, or fill in PDF forms. Everything stays on your device.</p>
   <div className="pdf-start-actions"><button className="primary" onClick={()=>start(newInvoice(data))}><FilePlus2 size={18}/>New invoice</button><button className="secondary" disabled={!!reading} onClick={()=>picker.current?.click()}><Inbox size={16}/>Open an invoice</button><button className="secondary" onClick={onFillForm}><FormInput size={16}/>Fill a PDF form</button></div></div></header>
  <input ref={picker} type="file" hidden aria-label="Open an invoice file" accept=".pdf,.xml,.png,.jpg,.jpeg,.webp,.tif,.tiff,application/pdf,application/xml,text/xml,image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void openInvoice(f);}}/>
  {reading&&<p className="invoice-reading" role="status"><span className="spinner"/>{reading}</p>}
  <section className="pdf-tool-section" aria-label="Start"><div className="pdf-tools-grid">
   {!issued.length&&<button className="pdf-tool-card" lang="fr" onClick={guide}><span className="pdf-tool-icon"><ReceiptText size={22} strokeWidth={1.7}/></span><strong>Ma première facture</strong><p>Le guide en français : votre entreprise, votre client, votre prestation. Trois étapes.</p><ArrowUpRight className="pdf-tool-arrow" size={17}/></button>}
   <button className="pdf-tool-card" onClick={()=>start(newInvoice(data))}><span className="pdf-tool-icon"><ReceiptText size={22} strokeWidth={1.7}/></span><strong>New invoice</strong><p>Factur-X PDF with UBL and CII exports, checked against EN 16931 and the French rules.</p><ArrowUpRight className="pdf-tool-arrow" size={17}/></button>
   <button className="pdf-tool-card" onClick={()=>start(newInvoice(data,'386'))}><span className="pdf-tool-icon"><FileText size={22} strokeWidth={1.7}/></span><strong>Prepayment invoice</strong><p>Invoice a deposit before the work; deduct it from the final invoice as already paid.</p><ArrowUpRight className="pdf-tool-arrow" size={17}/></button>
   <button className="pdf-tool-card" onClick={onFillForm}><span className="pdf-tool-icon"><FormInput size={22} strokeWidth={1.7}/></span><strong>Fill a PDF form</strong><p>Open a PDF and fill its fields, or add text boxes, checkboxes and dropdowns to any page.</p><ArrowUpRight className="pdf-tool-arrow" size={17}/></button>
   <button className="pdf-tool-card" disabled={!!reading} aria-busy={!!reading} onClick={()=>picker.current?.click()}><span className="pdf-tool-icon"><Inbox size={22} strokeWidth={1.7}/></span><strong>Open an invoice</strong><p>Read a Factur-X, UBL or CII invoice you received and check it, or turn a photo or scan of an invoice into a draft.</p><ArrowUpRight className="pdf-tool-arrow" size={17}/></button>
   <div className="pdf-tool-card static"><span className="pdf-tool-icon"><Users size={22} strokeWidth={1.7}/></span><strong>{data.clients.length} saved {data.clients.length===1?'client':'clients'}</strong><p>{data.clients.length?data.clients.map(c=>c.name).slice(0,3).join(', ')+(data.clients.length>3?'…':''):'Save a client from an invoice to reuse their details.'}</p></div>
  </div></section>
  {[['Drafts',drafts],['Issued',issued],['Received',received]].map(([label,list])=>(list as StoredInvoice[]).length>0&&<section key={label as string} className="pdf-tool-section" aria-label={label as string}><div className="pdf-section-heading"><h2>{label as string}</h2></div>
   <table className="invoice-table"><thead><tr><th>Number</th><th>Type</th><th>{label==='Received'?'From':'Client'}</th><th>Date</th><th className="amount">Total</th><th>Status</th></tr></thead><tbody>{(list as StoredInvoice[]).map(row)}</tbody></table></section>)}
  {data.clients.length>0&&<section className="pdf-tool-section" aria-label="Clients"><div className="pdf-section-heading"><h2>Clients</h2></div><ul className="client-list">{data.clients.map(c=><li key={c.id}><span><b>{c.name}</b> {c.address.city}{c.siren?` · SIREN ${c.siren}`:''}</span><button className="icon-button" aria-label={`Forget ${c.name}`} title="Forget this client" onClick={()=>{const at=data.clients.indexOf(c);update(d=>({...d,clients:d.clients.filter(x=>x.id!==c.id)}));undoable(`${c.name} forgotten.`,d=>({...d,clients:reinsert(d.clients,c,at)}));}}><Trash2 size={14}/></button></li>)}</ul></section>}
  <div className="pdf-home-note"><ShieldCheck size={15}/><span>Invoices are kept in this browser. Keep the downloaded files: French law asks you to store invoices for 10 years.</span></div>
 </div></main>;
}
