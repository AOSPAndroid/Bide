// End-to-end: "AI letters", the optional server that redraws a letter a
// scanned line lacks. Off until a server is set; then a refused edit offers
// "Redraw with AI", naming the server, and nothing is uploaded before that
// click. The server here stands in for the model (tools/emuru-server): it draws
// the asked word in the line's own face at the line's size, as the model aims
// to, or garbage. The document is invented.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright-core';
import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';

const scan=`<body style="margin:0;background:#fff;font-family:'DejaVu Sans'"><div style="padding:40px 50px;font-size:40px;line-height:2;color:#1a1a1a">INVOICE 2870<br>PAID IN FULL</div><div style="padding:0 50px;font-size:15px;color:#1a1a1a">Workshop ref 1870 Lyon</div></body>`;

// The stand-in model: the asked text in DejaVu Sans, its cap height that of the
// style line's ink (caps and digits only here), on a line 64 pixels high.
const draw=(page,style,text,garbage)=>page.evaluate(async({style,text,garbage})=>{
 const img=new Image();img.src='data:image/png;base64,'+style;await img.decode();
 const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);
 const d=x.getImageData(0,0,c.width,c.height).data;let top=-1,bottom=-1;
 for(let y=0;y<c.height;y++)for(let i=0;i<c.width;i++)if(d[(y*c.width+i)*4]<128){if(top<0)top=y;bottom=y;break;}
 const size=(bottom-top+1)/.729,o=document.createElement('canvas'),ox=o.getContext('2d');ox.font=`${size}px "DejaVu Sans"`;
 o.width=Math.ceil(ox.measureText(text).width+size*.4);o.height=c.height;
 const g=o.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,o.width,o.height);g.fillStyle='#000';
 if(garbage)for(let i=0;i<o.width;i+=6)g.fillRect(i,top,3,bottom-top);
 else{g.font=`${size}px "DejaVu Sans"`;g.fillText(text,size*.2,bottom+1);}
 const out=document.createElement('canvas');out.height=64;out.width=Math.round(o.width*64/o.height);out.getContext('2d').drawImage(o,0,0,out.width,64);
 return out.toDataURL('image/png').split(',')[1];
},{style,text,garbage});

test('AI letters: off until set, named before any upload, its letters read again before use',{timeout:600000},async()=>{
 const server=await createServer({logLevel:'error',server:{port:0,host:'127.0.0.1'}});await server.listen();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const shot=await browser.newPage({viewport:{width:520,height:290}});await shot.setContent(scan);
  const image=join(await mkdtemp(join(tmpdir(),'bide-ai-letters-')),'invoice.png');await shot.screenshot({path:image});
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[],asked=[];let garbage=false;page.on('pageerror',e=>errors.push(e.message));
  const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type'};
  await page.route('http://ai.test/**',async route=>{
   const req=route.request();if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   const body=JSON.parse(req.postData());asked.push({...body,auth:req.headers().authorization});
   return route.fulfill({status:200,headers:{...cors,'Content-Type':'image/png'},body:Buffer.from(await draw(shot,body.style,body.text,garbage),'base64')});
  });
  // This copy of the app carries no model of its own (ai-letters-here.e2e.mjs covers that).
  await page.route('**/ai/emuru/**',route=>route.fulfill({status:404}));
  await page.goto(server.resolvedUrls.local[0]+'app/');await page.locator('input[type=file][accept*=".psd"]').setInputFiles(image);
  const field=page.locator('button[aria-label^="Edit detected text: INVOICE 2870"]').first();await field.waitFor({timeout:240000});
  const objects=()=>page.evaluate(async()=>{const {restoreLocal}=await import('/src/model.ts');return (await restoreLocal()).pages[0].canvas.objects;});
  const before=await objects();
  // No server set: the 5 the page lacks is drawn in the closest font, with no AI offer.
  await field.press('Enter');const input=page.getByLabel('New text');await input.fill('INVOICE 2875');
  await page.getByRole('button',{name:'Apply',exact:true}).click();await page.getByText('only “5” is drawn in the matched font',{exact:false}).waitFor({timeout:120000});
  assert.equal(await page.getByRole('button',{name:'Redraw with AI'}).count(),0,'off until a server is set');
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();await field.waitFor({timeout:60000});
  for(let i=0;i<50&&(await objects()).some(o=>o.editedText);i++)await page.waitForTimeout(200);
  // The server is set in OCR settings (with a token).
  await page.locator('summary',{hasText:'OCR settings'}).click();await page.locator('summary',{hasText:'AI letters server'}).click();
  await page.getByLabel('AI letters server address').fill('http://ai.test');await page.getByLabel('AI letters server token').fill('a-long-invented-token-for-the-test');await page.getByLabel('AI letters server token').blur();
  await page.locator('summary',{hasText:'AI letters server: ai.test'}).waitFor();
  await page.locator('summary',{hasText:'OCR settings'}).click();
  // A refusal now names the server; still nothing is sent.
  await field.press('Enter');await page.getByLabel('New text').fill('INVOICE 2875');
  await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').waitFor({timeout:60000});
  assert.match(await page.locator('.ai-letters-consent').innerText(),/uploads this line's image and its text to ai\.test/);
  assert.equal(asked.length,0,'nothing uploaded before the user chooses it');
  await page.getByRole('button',{name:'Redraw with AI'}).click();
  await page.getByText('redrawn in its lettering by AI letters (ai.test)',{exact:false}).waitFor({timeout:120000});
  assert.equal(asked.length,1);assert.equal(asked[0].text,'2875','only the word holding the missing letter');assert.equal(asked[0].style_text,'INVOICE 2870','the line as read is the style');
  assert.equal(asked[0].auth,'Bearer a-long-invented-token-for-the-test');
  let made;for(let i=0;i<100&&!made;i++){made=(await objects()).find(o=>o.editedText==='INVOICE 2875');if(!made)await page.waitForTimeout(200);}
  assert.ok(made,'one edited layer');assert.deepEqual(made.aiDrawn,['5']);
  assert.equal((await objects()).filter(o=>o.type?.toLowerCase()==='textbox').length,0,'no font text box');
  // A drawing that does not read as asked is not used: nothing changes.
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();await field.waitFor({timeout:60000});
  let undone;for(let i=0;i<50;i++){undone=await objects();if(!undone.some(o=>o.editedText))break;await page.waitForTimeout(200);}
  garbage=true;await field.press('Enter');await page.getByLabel('New text').fill('INVOICE 2875');
  await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').waitFor({timeout:60000});
  await page.getByRole('button',{name:'Redraw with AI'}).click();
  await page.locator('.lettering-refusal',{hasText:/asked for “2875”, but its drawing reads|did not draw “2875” legibly/}).waitFor({timeout:120000});
  assert.equal(asked.length,2);assert.deepEqual(await objects(),before,'the page is as it was');
  // An all-capitals line given lowercase letters: the model draws them at the line's
  // scale, smaller than its capitals; they are not refused for not having the
  // capitals' height (a line of capitals has no x-height of its own).
  await page.getByRole('button',{name:'Cancel'}).click();garbage=false;
  const caps=page.locator('button[aria-label^="Edit detected text: PAID IN FULL"]').first();
  await caps.press('Enter');await page.getByLabel('New text').fill('PAID IN FULL today');
  await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').waitFor({timeout:60000});
  await page.getByRole('button',{name:'Redraw with AI'}).click();
  await page.getByText('redrawn in its lettering by AI letters (ai.test)',{exact:false}).waitFor({timeout:120000});
  assert.equal(asked.at(-1).text,'today');
  // Small print (15 px letters, a line some 20 pixels high): its drawing is read on a copy
  // scaled up to the model's 64 pixels, and its letters still land in the line at its size.
  // (This stand-in draws sharp letters, which read at either scale; the model's softer ones
  // shrunk to 20 pixels are what the larger copy is for.)
  await page.getByRole('button',{name:'Undo (Ctrl Z)'}).click();
  const small=page.locator('button[aria-label^="Edit detected text: Workshop ref 1870"]').first();await small.waitFor({timeout:60000});
  await small.press('Enter');await page.getByLabel('New text').fill('Workshop ref 1875 Lyon');
  await page.getByRole('button',{name:'Apply',exact:true}).click();await page.locator('.lettering-refusal').waitFor({timeout:60000});
  await page.getByRole('button',{name:'Redraw with AI'}).click();
  await page.getByText('redrawn in its lettering by AI letters (ai.test)',{exact:false}).waitFor({timeout:120000});
  // (The note of the edit before may still be on screen: wait for this one's own request.)
  for(let i=0;i<300&&asked.at(-1).text!=='1875';i++)await page.waitForTimeout(100);
  assert.equal(asked.at(-1).text,'1875');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
