import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const root=fileURLToPath(new URL('../site/cat/',import.meta.url));
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.webp':'image/webp'};
const tap=`window.__catPoseTest = () => ({atlas:directionalAtlas?.naturalHeight, weather:report?.code, count:positions.cats.length, direction:lastVisualCats.map(c=>[c.id,c.bodyDirection]), flags:[...document.querySelectorAll('[data-confirmed]')].map(n=>[n.dataset.confirmed,n.dataset.drawn,n.dataset.hidden])});`;
const server=createServer(async(req,res)=>{
 try{
  const route=new URL(req.url,'http://localhost').pathname;
  if(!/^\/cat\/(?:[a-z-]+\.(?:m?js|html|css)|art\/[a-z0-9-]+\.webp)?$/.test(route))return res.writeHead(404).end();
  const p=route.slice(5)||'index.html';
  let data=await readFile(join(root,p));
  if(p==='index.html')data=data.toString().replace(/^---\n[\s\S]*?\n---\n/,'').replace('<head>','<head><link rel="icon" href="data:,">');
  if(p==='observation.js')data=data.toString()+'\n'+tap;
  res.writeHead(200,{'content-type':types[extname(p)],'cache-control':'no-store'}).end(data);
 }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
const hours=3600000, iso=t=>new Date(t).toISOString();
const wx=(t,code)=>{
 const time=Array.from({length:72},(_,i)=>iso(t+(i-24)*hours+9*hours).slice(0,16));
 const day=[...new Set(time.map(s=>s.slice(0,10)))];
 const rows={time}; for(const [k,v] of Object.entries({rain:code===61?1.1:0,showers:0,weather_code:code,
  precipitation_probability:code===61?90:0,temperature_2m:15,relative_humidity_2m:73,
  cloud_cover:code===61?98:10,wind_speed_10m:8,wind_direction_10m:30}))rows[k]=time.map(()=>v);
 return {hourly:rows,daily:{time:day,sunrise:day.map(d=>d+'T06:34'),sunset:day.map(d=>d+'T16:47')}};
};
const caz=(id,zone)=>({id,zone,visible:true,x:zone==='LOT'?.45:.57,y:zone==='LOT'?.665:.76,layer:'street',action:'still',facing:-1,positionPrecision:'zone-anchor'});
const sizes=[{width:1280,height:850},{width:390,height:844,isMobile:true}];
const presets=[['day','11:00',0,[caz('01','ALLEY')]],
 ['night','19:00',0,[caz('03','ALLEY'),caz('04','LOT'),caz('07','LOT')]],
 ['rain','11:00',61,[caz('01','ALLEY'),caz('02','LOT'),caz('03','ALLEY'),caz('07','LOT'),caz('10','ALLEY')]]];
const b=await chromium.launch({headless:true,...(process.env.CAT_CHROMIUM_PATH?{executablePath:process.env.CAT_CHROMIUM_PATH}:{})});
const screenshots=process.env.CAT_FACING_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
try{
 for(const cfg of sizes)for(const [label,clock,code,cats] of presets){
  const {isMobile,...viewport}=cfg;
  const ctx=await b.newContext({viewport,isMobile,hasTouch:!!isMobile,timezoneId:'Asia/Tokyo'});
  try{
   const page=await ctx.newPage(),err=[];
   const t=Date.parse('2026-12-04T'+clock+':00+09:00');
   const fixture={version:3,status:'available',positionPrecision:'zone-anchor',stateAt:iso(t),
      readAt:iso(t),validUntil:iso(t+600000),visibilityRule:'OBS52_ZONE_SNAPSHOT_VISIBILITY_RELEASE_1',cats};
   page.on('pageerror',error=>err.push(String(error)));
   await page.clock.setFixedTime(new Date(t));
   await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.host==='script.google.com')return r.fulfill({json:fixture,headers:{'access-control-allow-origin':'*'}});
    if(u.host==='api.open-meteo.com')return r.fulfill({json:wx(t,code),headers:{'access-control-allow-origin':'*'}});
    if(u.origin===url)return r.continue();
    err.push('unexpected host '+u.host);return r.abort();
   });
   await page.goto(url+'/cat/');
   await page.waitForFunction(({code,count})=>{
      const a=window.__catPoseTest?.();
      return a?.atlas===8000&&a.weather===code&&a.direction.length===count&&a.flags[0]?.[1]===String(count);
    },{code,count:cats.length},{timeout:15000});
   const a=await page.evaluate(()=>window.__catPoseTest());
   assert.equal(a.count,cats.length);assert.equal(a.direction.length,cats.length);
   assert.ok(a.direction.every(v=>v[1]),'missing visual orientation');
   if(cats.length>=3)assert.ok(new Set(a.direction.map(v=>v[1])).size>=2,'cats all facing one direction');
   assert.equal(err.length,0,err.join('; '));
   if(screenshots)await page.locator('#scene').screenshot({path:join(screenshots,label+'-'+cfg.width+'.png')});
   console.log(JSON.stringify({label,width:cfg.width,confirmed:a.count,directions:a.direction,flags:a.flags,errors:err.length}));
  }finally{await ctx.close();}
 }
}finally{try{await b.close();}finally{server.close();}}
