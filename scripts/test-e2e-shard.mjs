// One part of the browser tests in `npm run test:e2e`, for running them side
// by side:   node scripts/test-e2e-shard.mjs <part> <parts>
import {readFile} from 'node:fs/promises';import {spawnSync} from 'node:child_process';
const [part,parts]=process.argv.slice(2).map(Number);if(!(part>=1&&part<=parts)){console.error('Give the part and the number of parts, for example 1 4.');process.exit(1);}
const files=JSON.parse(await readFile('package.json','utf8')).scripts['test:e2e'].match(/tests\/e2e\/\S+\.e2e\.mjs/g).filter((_,i)=>i%parts===part-1);
process.exitCode=spawnSync(process.execPath,['--test','--test-concurrency=1',...files],{stdio:'inherit'}).status??1;
