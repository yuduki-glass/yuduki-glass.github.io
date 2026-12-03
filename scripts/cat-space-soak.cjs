const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=process.env.CAT_ROOT,log=process.env.CAT_LOG;
const set=process.env.CAT_CASE||'rain';
const ids=[[2,'LOT'],[7,'ALLEY']]; // Public 12/4 04:00 JST projection, replayed with current test timestamps.
const append=x=>fs.appendFileSync(log,JSON.stringify({utc:new Date().toISOString(),...x})+'\n');
const server=http.createServer((req,res)=>{
 const base=new URL(req.url,'http://local.test').pathname;
 const file=path.join(root,base.endsWith('/')?base+'index.html':base);
 if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}
 try{let b=fs.readFileSync(file),e=path.extname(file);
 if (file.endsWith('/cat/observation.js')) {
   b=b.toString()+'\n;globalThis.catTest = ()=>lastVisualCats.map(c=>({id:c.id,x:c.x,y:c.y,action:c.action,phase:c.lifePhase??c.rhythmPhase,concealed:c.concealed??false,airborne:c.airborne??false,perch:c.perchPhase,onWall:c.onWall??false}));';
 }
 if(e==='.html') b=b.toString().replace(/^---\n[\s\S]*?\n---\n/,'');
 res.writeHead(200,{'Content-Type':{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.webp':'image/webp'}[e]??'application/octet-stream'});res.end(b);
 }catch{res.writeHead(404).end();}
});
const poll=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true});
 let errs=0,feeds=0,weather=0;
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',e=>{errs++;append({type:'page-error',message:String(e)});});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Performance.enable');
 await page.route(/^https?:/,r=>r.abort());
 await page.route(/^http:\/\/127\.0\.0\.1:/,r=>r.continue());
 await page.route(/^https:\/\/script\.google\.com\//,async r=>{
  feeds++;
  const now=Date.now(),hour=Math.floor(now/3600000)*3600000;
  const cats=ids.map(([i,z])=>{return{id:String(i).padStart(2,'0'),zone:z,visible:true,layer:'street',action:'still',facing:-1,x:z==='LOT'?.45:.57,y:z==='LOT'?.665:.76};});
  await r.fulfill({json:{version:3,status:'available',stateAt:new Date(hour).toISOString(),readAt:new Date(now).toISOString(),validUntil:new Date(now+600000).toISOString(),positionPrecision:'zone-anchor',cats}});
 });
 await page.route(/open-meteo\.com/,async r=>{
  weather++;
  const utc=Date.now()+4*3600000,jst=utc+9*3600000,day=new Date(jst).toISOString().slice(0,10),tom=new Date(jst+86400000).toISOString().slice(0,10);
  const hourly={time:[day,tom].flatMap(d=>Array.from({length:24},(_,i)=>d+'T'+String(i).padStart(2,'0')+':00'))};
  for(const [k,v] of Object.entries({temperature_2m:14,relative_humidity_2m:65,precipitation_probability:80,rain:set==='rain'?1:0,showers:0,weather_code:set==='rain'?63:0,cloud_cover:85,wind_speed_10m:8,wind_direction_10m:120}))hourly[k]=Array(48).fill(v);
  await r.fulfill({json:{daily:{time:[day,tom],sunrise:[day+(set==='night'?'T11:55':'T01:00'),tom+(set==='night'?'T11:55':'T01:00')],sunset:[day+(set==='night'?'T12:00':'T23:00'),tom+(set==='night'?'T12:00':'T23:00')]},hourly}});
 });
 await page.goto('http://127.0.0.1:'+server.address().port+'/cat/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(n=>Number(document.querySelector('#cat-visibility')?.dataset.drawn)===n,ids.length,{timeout:30000});
 const start=Date.now(),duration=Number(process.env.CAT_SOAK_MINUTES??30)*60000;
 const stamp=async (type)=>{await cdp.send('HeapProfiler.collectGarbage');const p=await cdp.send('Performance.getMetrics');const only=['JSHeapUsedSize','Nodes','JSEventListeners','TaskDuration'];const metrics=Object.fromEntries(p.metrics.filter(m=>only.includes(m.name)).map(m=>[m.name,m.value]));const state=await page.evaluate(()=>({head:document.querySelector('#cat-status')?.textContent,dataset:{...document.querySelector('#cat-visibility').dataset},actors:globalThis.catTest()}));append({type,elapsedSeconds:(Date.now()-start)/1000,errs,feeds,weather,metrics,state});};
 await stamp('start');
 let last=0; const counts={}; const seenAt={};
 while(Date.now()-start<duration){await poll(240);const state=await page.evaluate(()=>globalThis.catTest());
 if(new Set(state.map(c=>c.id)).size!==ids.length || state.length!==ids.length)
   throw new Error('Unexpected or repeated rendered identity');
 const perched=state.find(x=>x.id==='07')?.perch;
 if(perched){counts[perched]=(counts[perched]??0)+1;seenAt[perched]??=(Date.now()-start)/1000;}
 
 if(Date.now()-start-last>=60000){last=Date.now()-start;await stamp('sample');}}
 await stamp('complete');
 console.log(JSON.stringify({elapsedSec:(Date.now()-start)/1000,counts,seenAt,errs,feeds,weather}));
 if(errs||feeds<9||feeds>11) throw new Error('Unexpected browser error or feed polling count');
 for(const phase of ['jump-up','wall','groom-on-wall','rest','jump-down'])if(!counts[phase])throw new Error('Did not observe '+phase);
 }catch(e){append({type:'failed',message:String(e)});process.exitCode=1;}
 finally{await Promise.race([browser.close(),poll(3000)]);server.close();}
})().catch(e=>{append({type:'failed',message:String(e)});process.exitCode=1;server.close();});
