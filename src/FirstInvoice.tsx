import {useId,useState,type ReactNode} from 'react';
import {ArrowLeft,ArrowRight,CircleCheck,Download,Plus,Trash2} from 'lucide-react';
import {checkInvoice,totals,validSiren,frenchVatId,frenchMentions,units,type Invoice,type InvoiceLine,type Issue,type Party} from './einvoice';
import type {StoredInvoice} from './invoice-store';

// A first Factur-X invoice in three short steps, in French: your business,
// your client, what you sold. It fills the same draft as the full editor
// (legal mentions, number and dates are already in it) and runs the same
// checks, said in French and only for the step at hand.
const steps=['Votre entreprise','Votre client','Votre prestation'] as const;
const stepOf=(field:string)=>field.startsWith('seller.')||field==='exemptionReason'?0:field.startsWith('buyer.')?1:2;
const money=(v:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(v);
const parse=(s:string)=>s.trim()===''?NaN:Number(s.replace(/\s/g,'').replace(',','.'));

// The checks of einvoice.ts in French, by the field they are about.
function french(i:Issue){
 const own=i.field.startsWith('seller.'),whose=own?'de votre entreprise':'du client',key=i.field.replace(/^(seller|buyer)\.|^lines\.\d+\./,''),line=/^lines\.(\d+)/.exec(i.field);
 const at=line&&+line[1]>0?` (ligne ${+line[1]+1})`:'';
 return ({name:line?`Décrivez ce que vous facturez${at}.`:`Indiquez le nom ${whose}.`,address:`Complétez l’adresse ${whose} : rue, code postal et ville.`,'address.country':'Indiquez le pays par son code à 2 lettres, par exemple FR.',
  siren:i.message.includes('not valid')?`Le SIREN ${whose} n’est pas valide (9 chiffres).`:`Indiquez le SIREN ${whose} (9 chiffres).`,vatId:own&&i.rule==='BR-E-02'?'Indiquez votre numéro de TVA ou un autre numéro fiscal. En franchise de TVA, votre service des impôts (SIE) peut vous en attribuer un.':`Vérifiez le numéro de TVA ${whose}.`,
  quantity:`Indiquez une quantité${at}.`,unitPrice:`Indiquez un prix${at}.`,vatRate:`Choisissez un taux de TVA${at}.`,'payment.iban':i.message.includes('not valid')?'Cet IBAN n’est pas valide.':'Indiquez votre IBAN pour être payé par virement.',
  number:'Indiquez un numéro de facture.',issueDate:'Indiquez la date de la facture.',dueDate:'Vérifiez la date d’échéance.'} as Record<string,string>)[key]??i.message;
}

type FieldProps={label:string;field:string;value:string;onChange:(v:string)=>void;error?:string;hint?:string;wide?:boolean;type?:string;inputMode?:'numeric'|'decimal';autoComplete?:string;placeholder?:string};
function Field({label,field,value,onChange,error,hint,wide,type='text',inputMode,autoComplete='off',placeholder}:FieldProps){
 const id=useId(),said=error||hint;
 return <div className={`invoice-field${wide?' wide':''}`}><label htmlFor={id}>{label}</label><input id={id} data-field={field} type={type} value={value} inputMode={inputMode} autoComplete={autoComplete} placeholder={placeholder} aria-invalid={!!error} aria-describedby={said?id+'-note':undefined} onChange={e=>onChange(e.target.value)}/>{said&&<small id={id+'-note'} className={error?'first-invoice-error':undefined}>{said}</small>}</div>;
}
// Keeps what was typed ("12," on the way to "12,50") while the invoice holds the number.
function Price({value,onChange,...rest}:Omit<FieldProps,'value'|'onChange'>&{value:number;onChange:(v:number)=>void}){
 const [text,setText]=useState(value?String(value).replace('.',','):'');
 return <Field {...rest} inputMode="decimal" value={text} onChange={v=>{setText(v);onChange(parse(v));}}/>;
}

export default function FirstInvoice({stored,onChange,onIssue,onDownload,onFull,onClose}:{stored:StoredInvoice;onChange:(i:Invoice)=>void;onIssue:()=>Promise<void>;onDownload:()=>void;onFull:()=>void;onClose:()=>void}){
 const inv=stored.invoice,[step,setStep]=useState(0),[tried,setTried]=useState(-1),[busy,setBusy]=useState(false);
 const set=(patch:Partial<Invoice>)=>onChange({...inv,...patch}),franchise=inv.lines[0]?.vatCategory==='E',t=totals(inv);
 const errors=checkInvoice(inv).filter(i=>i.severity==='error');
 // A free line (0 €) passes the rules, but on a first invoice it is a price forgotten.
 inv.lines.forEach((l,i)=>{if(l.unitPrice===0)errors.push({rule:'PRICE',severity:'error',field:`lines.${i}.unitPrice`,message:''});});
 // (The VAT number follows from the SIREN: while that is missing, only the SIREN is asked for.)
 const noSiren=errors.some(i=>i.field==='seller.siren');
 const mine=errors.filter(i=>stepOf(i.field)===step&&!(noSiren&&!franchise&&i.rule==='BR-S-02')),error=(field:string)=>tried>=step?mine.filter(i=>i.field===field).map(french)[0]:undefined;
 const go=(to:number)=>{setStep(to);document.querySelector('.documents-workspace')?.scrollTo({top:0});};
 const next=async()=>{
  setTried(Math.max(tried,step));
  if(mine.length){const f=mine[0].field,el=document.querySelector<HTMLElement>(`[data-field="${f}"]`)??document.querySelector<HTMLElement>(`[data-field^="${f}"]`);el?.focus();return;}
  if(step<2){go(step+1);return;}
  const earlier=errors[0]&&stepOf(errors[0].field);if(earlier!==undefined){go(earlier);return;}
  setBusy(true);try{await onIssue();}finally{setBusy(false);}
 };
 const party=(who:'seller'|'buyer')=>{
  const p=inv[who],put=(patch:Partial<Party>)=>set({[who]:{...p,...patch}}),address=(patch:Partial<Party['address']>)=>put({address:{...p.address,...patch}}),f=(n:string)=>`${who}.${n}`,own=who==='seller',fill=(token:string)=>own?token:'off';
  // Your VAT number follows from the SIREN; a number typed by hand is kept.
  const siren=(v:string)=>{const s=v.replace(/\D/g,'').slice(0,9),auto=!p.vatId||p.vatId===(p.siren?frenchVatId(p.siren):'');put({siren:s||undefined,...(own&&!franchise&&auto?{vatId:validSiren(s)?frenchVatId(s):undefined}:{})});};
  return <div className="invoice-grid">
   <Field wide label={own?'Nom ou raison sociale':'Nom du client'} field={f('name')} value={p.name} onChange={name=>put({name})} error={error(f('name'))} autoComplete={fill('organization')}/>
   <Field label={own?'SIREN':'SIREN (client professionnel)'} field={f('siren')} value={p.siren??''} onChange={siren} error={error(f('siren'))} inputMode="numeric" placeholder="9 chiffres"/>
   <Field wide label="Adresse" field={f('address')} value={p.address.line1} onChange={line1=>address({line1})} error={error(f('address'))} autoComplete={fill('address-line1')}/>
   <Field label="Code postal" field={f('address.postcode')} value={p.address.postcode} onChange={postcode=>address({postcode})} autoComplete={fill('postal-code')}/>
   <Field label="Ville" field={f('address.city')} value={p.address.city} onChange={city=>address({city})} autoComplete={fill('address-level2')}/>
   {!own&&<Field label="Pays" field={f('address.country')} value={p.address.country} onChange={country=>address({country:country.toUpperCase().slice(0,2)})} error={error(f('address.country'))}/>}
  </div>;
 };
 const line=(l:InvoiceLine,i:number)=>{
  const put=(patch:Partial<InvoiceLine>)=>set({lines:inv.lines.map((x,k)=>k===i?{...x,...patch}:x)}),f=(n:string)=>`lines.${i}.${n}`;
  return <div key={l.id} className="first-invoice-line" role="group" aria-label={`Ligne ${i+1}`}><div className="invoice-grid">
   <Field wide label="Description" field={f('name')} value={l.name} onChange={name=>put({name})} error={error(f('name'))} placeholder="Ex. Création d’un site web"/>
   <Price label="Prix unitaire HT (€)" field={f('unitPrice')} value={l.unitPrice} onChange={unitPrice=>put({unitPrice})} error={error(f('unitPrice'))}/>
   <Price label="Quantité" field={f('quantity')} value={l.quantity} onChange={quantity=>put({quantity})} error={error(f('quantity'))}/>
   <label className="invoice-field"><span>Unité</span><select value={l.unit} onChange={e=>put({unit:e.target.value})}>{units.map(u=><option key={u.code} value={u.code}>{u.fr}</option>)}</select></label>
   {!franchise&&<label className="invoice-field"><span>TVA</span><select data-field={f('vatRate')} value={l.vatRate} onChange={e=>put({vatRate:+e.target.value})}>{[20,10,5.5,2.1].map(r=><option key={r} value={r}>{String(r).replace('.',',')} %</option>)}</select></label>}
  </div>{inv.lines.length>1&&<button className="icon-button" aria-label={`Supprimer la ligne ${i+1}`} title="Supprimer" onClick={()=>set({lines:inv.lines.filter((_,k)=>k!==i)})}><Trash2 size={15}/></button>}</div>;
 };
 const exempt=(on:boolean)=>set({exemptionReason:on?frenchMentions.franchise:undefined,seller:{...inv.seller,vatId:!on&&validSiren(inv.seller.siren??'')?inv.seller.vatId??frenchVatId(inv.seller.siren!):on?undefined:inv.seller.vatId},lines:inv.lines.map(l=>({...l,vatCategory:on?'E':'S',vatRate:on?0:l.vatRate||20}))});
 const wrap=(children:ReactNode)=><div className="first-invoice" lang="fr">{children}</div>;

 if(stored.status==='issued')return wrap(<section className="invoice-card first-invoice-done"><CircleCheck size={34}/><h1>Votre facture {inv.number} est prête</h1>
  <p>Le PDF Factur-X vient d’être téléchargé. Il se lit comme un PDF ordinaire et contient les données de la facture pour le logiciel de votre client.</p>
  <p className="muted">Pour la transmettre dans le cadre de la facturation électronique, déposez-la sur votre plateforme agréée. Conservez le fichier : une facture se garde 10 ans.</p>
  <div className="invoice-row"><button className="primary" onClick={onDownload}><Download size={16}/>Télécharger à nouveau</button><button className="secondary" onClick={onClose}>Voir mes factures</button></div></section>);
 return wrap(<>
  <div className="invoice-topline"><button className="secondary" onClick={onClose}><ArrowLeft size={15}/>Mes factures</button><button className="text-button" onClick={onFull} title="Remises, avoirs, mentions, autres moyens de paiement (en anglais)">Éditeur complet</button></div>
  <h1>Votre première facture Factur-X</h1>
  <ol className="first-invoice-steps" aria-label="Étapes">{steps.map((s,i)=><li key={s} aria-current={i===step?'step':undefined} className={i<step?'done':''}><button disabled={i>=step} onClick={()=>go(i)}><b>{i+1}</b>{s}</button></li>)}</ol>
  <form className="invoice-card" aria-label={steps[step]} noValidate onSubmit={e=>{e.preventDefault();void next();}}>
   {step===0&&<>{party('seller')}
    <label className="invoice-field check"><input type="checkbox" checked={franchise} onChange={e=>exempt(e.target.checked)}/><span>Je ne facture pas la TVA (franchise en base, art. 293 B du CGI)</span></label>
    <div className="invoice-grid">{franchise
     ?<Field wide label="Numéro de TVA ou autre numéro fiscal" field="seller.vatId" value={inv.seller.vatId??inv.seller.taxRegistration??''} onChange={v=>{const n=v.toUpperCase().replace(/\s/g,'');set({seller:{...inv.seller,...(/^[A-Z]{2}/.test(n)?{vatId:n,taxRegistration:undefined}:{vatId:undefined,taxRegistration:n||undefined})}});}} error={error('seller.vatId')} hint="Demandé par la norme européenne, même en franchise de TVA."/>
     :<Field label="Numéro de TVA" field="seller.vatId" value={inv.seller.vatId??''} onChange={v=>set({seller:{...inv.seller,vatId:v.toUpperCase().replace(/\s/g,'')||undefined}})} error={error('seller.vatId')} hint="Calculé à partir du SIREN."/>}</div></>}
   {step===1&&party('buyer')}
   {step===2&&<>{inv.lines.map(line)}
    <button type="button" className="secondary small" onClick={()=>{const last=inv.lines.at(-1)!;set({lines:[...inv.lines,{id:String(Date.now()),name:'',quantity:1,unit:last.unit,unitPrice:0,vatCategory:last.vatCategory,vatRate:last.vatRate}]});}}><Plus size={14}/>Ajouter une ligne</button>
    <div className="invoice-grid first-invoice-pay">
     <label className="invoice-field"><span>Vous vendez</span><select value={inv.operation} onChange={e=>set({operation:e.target.value as Invoice['operation']})}><option value="services">Des services</option><option value="goods">Des biens</option><option value="mixed">Les deux</option></select></label>
     <Field label="Date de la facture" type="date" field="issueDate" value={inv.issueDate} onChange={issueDate=>set({issueDate})} error={error('issueDate')}/>
     <Field label="À payer avant le" type="date" field="dueDate" value={inv.dueDate??''} onChange={v=>set({dueDate:v||undefined})} error={error('dueDate')}/>
     <Field wide label="Votre IBAN" field="payment.iban" value={inv.payment.iban??''} onChange={v=>set({payment:{...inv.payment,iban:v||undefined}})} error={error('payment.iban')}/>
     <Field label="Numéro de facture" field="number" value={inv.number} onChange={number=>set({number})} error={error('number')}/>
    </div>
    {Number.isFinite(t.grandTotal)&&<div className="invoice-totals"><div><span>Total HT</span><b>{money(t.taxBasis)}</b></div><div><span>{franchise?'TVA non applicable':'TVA'}</span><b>{money(t.taxTotal)}</b></div><div className="grand"><span>Total à payer</span><b aria-label="Total à payer">{money(t.due)}</b></div></div>}
   </>}
   {tried>=step&&mine.length>0&&<p className="first-invoice-error summary" role="alert">{mine.length===1?french(mine[0]):`${mine.length} informations à compléter.`}</p>}
   <div className="first-invoice-next">{step>0&&<button type="button" className="secondary" onClick={()=>go(step-1)}>Retour</button>}
    <button type="submit" className="primary" disabled={busy}>{step<2?<>Continuer<ArrowRight size={16}/></>:<><Download size={16}/>{busy?'Création…':'Créer la facture Factur-X'}</>}</button></div>
  </form>
  <p className="fine-print">Vos données restent dans ce navigateur : rien n’est envoyé. {step===2&&'Une facture créée n’est plus modifiable ; une erreur se corrige par un avoir.'}</p>
 </>);
}
