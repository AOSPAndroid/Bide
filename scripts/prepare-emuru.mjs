// The AI letters model beside the app: copies an export made by
// tools/emuru-server/browser (4-bit weights) to public/ai/emuru and lists its
// files with their sizes and SHA-256.   npm run assets:emuru -- <folder>
import {createHash} from 'node:crypto';import {createReadStream} from 'node:fs';import {mkdir,copyFile,stat,writeFile} from 'node:fs/promises';import {join} from 'node:path';
const from=process.argv[2];if(!from){console.error('Give the folder with the exported model (see tools/emuru-server/browser/README.md).');process.exit(1);}
const names=['small.json',...['vae_encoder','text_encoder','cross_kv','decoder_step','vae_decoder'].flatMap(n=>[`${n}.onnx`,`${n}.onnx.data`])],to='public/ai/emuru',files={};
await mkdir(to,{recursive:true});
for(const name of names){await copyFile(join(from,name),join(to,name));const hash=createHash('sha256');for await(const chunk of createReadStream(join(to,name)))hash.update(chunk);files[name]={bytes:(await stat(join(to,name))).size,sha256:hash.digest('hex')};}
const listed=JSON.stringify({version:'q4-1',files},null,1)+'\n';await writeFile(join(to,'pack.json'),listed);
// The hosted site has only this list, with the address in emuru-host.json (vite.config.ts).
await writeFile('scripts/emuru-pack.json',listed);
console.log(`AI letters model ready: ${Math.round(Object.values(files).reduce((s,f)=>s+f.bytes,0)/1e6)} MB in ${to}`);
