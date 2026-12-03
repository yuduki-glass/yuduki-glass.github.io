import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWeatherReader, decodeConditions, formatForecastStatus } from '../site/cat/conditions.js';

const minute = 60_000;
const base = Date.parse('2026-12-03T05:10:00Z');
const target = base + 4*60*minute;
const saved = new Map();
const storage = () => ({ setItem:(k,v)=>saved.set(k,v), getItem:k=>saved.get(k) });
const payload = {
  daily:{time:['2026-12-03'], sunrise:['2026-12-03T06:30'], sunset:['2026-12-03T16:30']},
  hourly:{time:['2026-12-03T18:00','2026-12-03T19:00','2026-12-03T20:00','2026-12-03T21:00'],
    rain:[null,0,0,0], showers:[0,0,0,0], weather_code:[0,3,0,0],
    temperature_2m:[16, 22, 18, 12], relative_humidity_2m:[50, 62, 73, 65],
    precipitation_probability:[1,7,4,3]},
};
const ok = () => ({ok:true, json:async()=>structuredClone(payload)});
const down = () => ({ok:false, status:503});

test('fresh preserves target and actual fetch time; unavailable rain history is not fabricated', async ()=>{
  let t = base;
  const read = createWeatherReader({request:async()=>{t+=250;return ok();}, now:()=>t, storage:()=>null});
  const r = await read();
  assert.equal(r.status,'fresh');
  assert.equal(r.report.temperature,17);
  assert.equal(r.report.forecastAt,target);
  assert.equal(r.report.fetchedAt,base+250);
  assert.equal(r.report.source,'Open-Meteo');
  assert.ok(!r.report.roadHours.some(x=>x.end===target-10*minute));
  assert.match(formatForecastStatus(r), /17℃/);
});

test('validated saved data survives transient outage and reload without rewriting acquisition time', async ()=>{
  saved.clear();
  let t=base;
  await createWeatherReader({request:ok,now:()=>t,storage})();
  t+=10*minute;
  const r = await createWeatherReader({request:down,now:()=>t,storage})();
  assert.equal(r.status,'cached');
  assert.equal(r.failure,'http_503');
  assert.equal(r.report.forecastAt,target+10*minute);
  assert.equal(r.report.fetchedAt,base);
  assert.equal(r.report.temperature,18);
  assert.match(formatForecastStatus(r), /保存済み.*14:10取得.*Open-Meteo/);
});

test('an out-of-date or corrupt save is not passed off as weather', async()=>{
  saved.clear();
  await createWeatherReader({request:ok,now:()=>base,storage})();
  const readExpired=createWeatherReader({request:down,now:()=>base+121*minute,storage});
  const r=await readExpired();
  assert.equal(r.status,'unavailable');
  assert.equal(r.report,null);
  assert.match(formatForecastStatus(r), /取得できません/);
  let unavailable=await createWeatherReader({request:down,now:()=>base,storage:()=>({getItem:()=>'{junk'})})();
  assert.equal(unavailable.status,'unavailable');
});

test('rate limit honors Retry-After and returns to fresh on recovery', async()=>{
  let calls=0, t=base;
  const read = createWeatherReader({now:()=>t, storage:()=>null, request:async()=>{
    calls++;
    return calls===1 ? {ok:false,status:429,headers:{get:()=> '900'}} : ok();
  }});
  assert.equal((await read()).failure,'http_429');
  t+=10*minute;
  assert.equal((await read()).status,'unavailable');
  assert.equal(calls,1);
  t+=5*minute;
  assert.equal((await read()).status,'fresh');
  assert.equal(calls,2);
});

test('a broken HTTP body or non-consecutive target is distinguishable', async()=>{
  const malformed = await createWeatherReader({now:()=>base,storage:()=>null,request:async()=>({ok:true,json:async()=>{throw Error('broken')}})})();
  assert.equal(malformed.failure,'invalid_json');
  const gapped=structuredClone(payload);
  gapped.hourly.time.splice(1,1);
  assert.throws(()=>decodeConditions(gapped,{targetAt:target,fetchedAt:base}), /no_target_hour/);
});
