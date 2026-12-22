import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import {discoveryPlugin} from './scripts/discovery-plugin.mjs';
import {splitLargeFiles, stageDemoLama} from './scripts/stage-ai-models.mjs';
import {cp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
// AI letters on the hosted site: visitors download the model (499 MB) from the
// address in scripts/emuru-host.json, or VITE_EMURU_URL. The site itself holds
// only the list of its files, with their SHA-256. No address: not offered.
async function hostEmuru(dir:string,address=''){
  const base=address||JSON.parse(await readFile('scripts/emuru-host.json','utf8')).base;
  await rm(`${dir}/ai/emuru`,{recursive:true,force:true});
  if(!base){console.warn('AI letters: no model address (scripts/emuru-host.json), so this build does not offer them.');return;}
  if(!/^(https:\/\/|http:\/\/127\.0\.0\.1:).+\/$/.test(base))throw new Error('The AI letters model address must be HTTPS and end with a slash.');
  await mkdir(`${dir}/ai/emuru`,{recursive:true});
  await writeFile(`${dir}/ai/emuru/pack.json`,JSON.stringify({...JSON.parse(await readFile('scripts/emuru-pack.json','utf8')),base}));
}
// The iOS/Android app bundle keeps the models every scan needs; the others
// (object removal, background removal, high-accuracy OCR, page flattening,
// other alphabets) are fetched from the bide server on first use.
export const appModels = ['ppocr-det','ppocr-latin-rec','doc-ori','sam-encoder','sam-decoder','realesr-general-x4v3'];
async function trimForApp(dir:string) {
  for (const name of await readdir(`${dir}/ai/models`).catch(() => [] as string[])) if (name.endsWith('.onnx') && !appModels.includes(name.slice(0, -5))) await rm(`${dir}/ai/models/${name}`);
  await rm(`${dir}/ai/emuru`, {recursive:true, force:true});
  // Office conversion needs cross-origin isolation, which app WebViews do not offer.
  await rm(`${dir}/office`, {recursive:true, force:true});
}
// Add to Home Screen: the manifest and its icons, linked from index.html.
const homeScreen = ['manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png','icon-maskable-512.png'];
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default defineConfig(({mode,command}) => {
  const env=loadEnv(mode,process.cwd(),'VITE_');
  const publicSite=mode==='demo'||mode==='saas'||(command==='serve'&&mode!=='app');
  // The subscription build (npm run build:saas) must carry the licence server's public key.
  if ((mode === 'saas' || mode === 'app') && !env.VITE_LICENCE_PUBLIC_KEY) throw new Error('Set VITE_LICENCE_PUBLIC_KEY (from node cloud/keys.mjs) to build the subscription version.');
  if(mode==='app'&&!/^https:\/\//.test(env.VITE_LICENCE_API??''))throw new Error('Set VITE_LICENCE_API to the HTTPS licence server for the app build.');
  return {
  base: publicSite ? '/' : './', publicDir: command === 'serve' ? 'public' : mode === 'demo' || mode === 'saas' ? false : 'public',
  // Use our explicitly located runtime, avoiding a second emitted WASM copy.
  resolve:{conditions:['onnxruntime-web-use-extern-wasm','module','browser','development|production']},
  plugins: [react(), ...(mode === 'app' ? [{name:'bide-app-assets', async closeBundle() { await trimForApp('dist-app'); }}] : []), ...(mode === 'saas' ? [{name:'bide-saas-assets', async closeBundle() {
    // Keep the complete on-origin paid engines, but omit unsupported Office files.
    // A local edition's assets may also exist in public; never copy those blindly.
    for (const name of ['licenses','favicon.svg','brand-logo.svg',...homeScreen,'_headers','ocr','ai','fonts']) await cp(`public/${name}`, `dist-saas/${name}`, {recursive:true});
    await hostEmuru('dist-saas',env.VITE_EMURU_URL);
    await splitLargeFiles('dist-saas/ai/models');
  }}] : []), ...(mode === 'demo' ? [{name:'bide-demo-assets', async closeBundle() {
    // LaMa's verified prepared output stays on-origin to avoid a large upstream
    // first-use download. Other models still use the pinned on-demand sources.
    await mkdir('out', {recursive:true});
    // `fonts`: the index of open fonts fetched on demand (web-fonts.ts).
    for (const name of ['licenses','favicon.svg','brand-logo.svg',...homeScreen,'_headers','fonts']) await cp(`public/${name}`, `out/${name}`, {recursive:true});
    // OCR always requests OEM 1: these two scripts embed their WASM and cover
    // SIMD and non-SIMD browsers. Legacy cores and separate binaries are unused.
    await cp('public/ocr','out/ocr',{recursive:true,filter:path=>!path.replaceAll('\\','/').includes('/ocr/core/')||/tesseract-core(?:-simd)?-lstm\.wasm\.js$/.test(path)});
    await cp('public/ai/ort','out/ai/ort',{recursive:true});
    await mkdir('out/ai/models',{recursive:true});
    for(const script of ['latin','cyrillic','greek','arabic','korean','cjk'])await cp(`public/ai/models/ppocr-${script}-dict.json`,`out/ai/models/ppocr-${script}-dict.json`);
    if(command==='build'){await stageDemoLama('public/ai','out/ai');await hostEmuru('out',env.VITE_EMURU_URL);}
  }}] : []), ...(publicSite ? [discoveryPlugin(mode,env)] : [])],
  build: {target:'esnext',outDir:mode === 'demo' ? 'out' : mode === 'saas' ? 'dist-saas' : mode === 'app' ? 'dist-app' : 'dist'},
  // Lazily imported deps are listed so the dev server doesn't reload the page mid-session on first use.
  optimizeDeps: {exclude:['mupdf'], include:['docx','fflate','onnxruntime-web','nspell','pdf-lib','@pdf-lib/fontkit','pdfkit','svg-to-pdfkit','@capacitor/core','@capacitor/filesystem','@capacitor/share'], esbuildOptions:{target:'esnext'}},
  worker: {format:'es'}, server:{headers,allowedHosts:['terminal.local']}, preview:{headers},
};});
