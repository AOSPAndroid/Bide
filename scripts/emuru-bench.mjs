// The in-browser AI letters model on the 24-word test set, in a real Chromium.
//   node scripts/emuru-bench.mjs <tests dir with eval/lines.json> <out dir> [auto|off]
// auto: the graphics card when there is one; off: the processor. CHROMIUM_PATH: a full Chromium
// (the headless shell has no WebGPU).
import {createServer} from 'vite';import {chromium} from 'playwright-core';import {readFile,writeFile,mkdir} from 'node:fs/promises';import {join} from 'node:path';
const [dir,out,gpu='auto']=process.argv.slice(2),cases=JSON.parse(await readFile(join(dir,'eval','lines.json'),'utf8'));await mkdir(out,{recursive:true});
const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1',hmr:false,watch:null}});await server.listen();
const browser=await chromium.launch({headless:false,args:['--headless=new','--enable-unsafe-webgpu','--ignore-gpu-blocklist'],executablePath:process.env.CHROMIUM_PATH||undefined}),records=[];
try{
 const page=await browser.newPage();page.on('console',m=>/error|warn/.test(m.type())&&console.error('console:',m.text().slice(0,400)));
 await page.goto(server.resolvedUrls.local[0]+'app/');await page.evaluate(g=>{globalThis.BIDE_AI_GPU=g;},gpu);
 console.log('isolated',await page.evaluate(()=>crossOriginIsolated),'adapter',await page.evaluate(async()=>{const a=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});return a?`${a.info.vendor} ${a.info.architecture} ${a.info.description}`:'none';}));
 for(const c of cases){
  const png=(await readFile(join(dir,'eval',c.doc+'.png'))).toString('base64');
  const r=await page.evaluate(async([png,c])=>{
   const {drawHere,emuruBackend}=await import('/src/browser/emuru.ts'),img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
   const [x0,y0,x1,y1]=c.box,h=y1-y0,pad=Math.round(h*.25),s=document.createElement('canvas');s.width=x1-x0+2*pad;s.height=h+2*pad;const g=s.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,s.width,s.height);g.drawImage(img,x0-pad,y0-pad,s.width,s.height,0,0,s.width,s.height);
   const t=performance.now();let made,error='';try{made=await drawHere(s,c.line,c.word);}catch(e){error=e.message;}
   const ms=performance.now()-t,backend=(await import('/src/browser/emuru.ts')).emuruBackend;let read='';
   if(made){const b=document.createElement('canvas');b.width=made.width+64;b.height=128;const q=b.getContext('2d');q.fillStyle='#fff';q.fillRect(0,0,b.width,128);q.drawImage(made,32,32);
    const {recognizeImage}=await import('/src/browser/ocr.ts');read=await recognizeImage(b,{grouping:'lines',deskew:false,flatten:false});const {askedPart}=await import('/src/ai-letters.ts');read=(askedPart(read,c.word)??read).map(r=>r.text).join(' ');}
   return {ms,backend,read,error,png:made?.toDataURL('image/png')};
  },[png,c]);
  records.push({...c,...r});console.log(r.read.replace(/\s/g,'')===c.word.replace(/\s/g,'')?'ok  ':'MISS',c.doc,JSON.stringify(c.word),'read',JSON.stringify(r.read),Math.round(r.ms)+' ms',r.backend,r.error);
 }
 const warm=records.slice(1).map(r=>r.ms).sort((a,b)=>a-b),ok=records.filter(r=>r.read.replace(/\s/g,'')===r.word.replace(/\s/g,'')).length;
 console.log(`${gpu}: ${ok}/${records.length} read back as asked; median ${Math.round(warm[warm.length>>1])} ms, slowest ${Math.round(warm.at(-1))} ms, first (with loading) ${Math.round(records[0].ms)} ms`);
 const sheet=await browser.newPage({viewport:{width:900,height:100}});await sheet.setContent(`<body style="margin:12px;font:14px sans-serif;background:#eee">${records.map(r=>`<div style="display:flex;gap:12px;align-items:center;margin:4px"><span style="width:240px">${r.doc} “${r.word}”</span>${r.png?`<img src="${r.png}">`:'none'}<span>${r.read}</span></div>`).join('')}`);await sheet.screenshot({path:join(out,`emuru-${gpu}.png`),fullPage:true});
 await writeFile(join(out,`emuru-${gpu}.json`),JSON.stringify(records.map(({png,...r})=>r),null,1));
}finally{await browser.close();await server.close();}
