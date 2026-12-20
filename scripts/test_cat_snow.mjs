import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeConditions,formatWeather} from '../site/cat/conditions.js';
import {precipPhase,snowScene,paintSnowflakes} from '../site/cat/snow-scene.mjs';
import {paintSnowSurfaces} from '../site/cat/snow-surfaces.mjs';

const hour=3600000, target=Date.parse('2026-12-20T15:00:00+09:00');
const payload = {
 daily:{time:['2026-12-20'],sunrise:['2026-12-20T06:44'],sunset:['2026-12-20T16:30']},
 hourly_units:{snowfall:'cm',snow_depth:'m',rain:'mm'},
 hourly:{time:['2026-12-20T14:00','2026-12-20T15:00','2026-12-20T16:00'],
 weather_code:[71,73,75],temperature_2m:[0,1,2],rain:[0,0,0],showers:[0,2,0],
 snowfall:[.5,1.2,8],snow_depth:[.012,.022,.08],precipitation_probability:[0,87,100]}
};
const read=(p,at=target)=>decodeConditions(p,{targetAt:at,fetchedAt:target-4*hour});

test('snow: use same selected weather slot, explicit units, target depth (m→cm)',()=>{
 const r=read(payload);
 assert.equal(r.code,73); assert.ok(Math.abs(r.snowDepthCm-2.2)<1e-10);
 assert.equal(r.snowfallCm,1.2);
 assert.ok(r.snowDepthHistory.every(d=>d.at<=target));
 assert.ok(r.roadHours.every(d=>d.amount===0)); // no showery snow rendered as liquid
 assert.equal(r.precipitationProbability,87); assert.match(formatWeather(r),/^雪/);
 const between=read(payload,target+hour/4);
 assert.ok(Math.abs(between.snowDepthCm-3.65)<.0001);
 assert.equal(between.snowfallCm,1.2);
});

test('missing snow data never rejects legacy or becomes zero',()=>{
 const p=structuredClone(payload); delete p.hourly.snowfall; p.hourly.snow_depth[1]=null;
 let r=read(p); assert.equal(r.snowDepthCm,null);assert.equal(r.snowfallCm,null);
 assert.equal(snowScene(r).phase,'snow'); assert.equal(snowScene(r).melt,0);
 p.hourly.snow_depth[1]=0; r=read(p);assert.equal(r.snowDepthCm,0);
 p.hourly_units.snow_depth='cm';assert.equal(read(p).snowDepthCm,null);
});

test('phase and intensity: light/regular/heavy, explicit DWD sleet, no hail/freezing rain',()=>{
 assert.ok(precipPhase(71).level<precipPhase(73).level && precipPhase(73).level<precipPhase(75).level);
 assert.equal(precipPhase(73,1,.1).phase,'sleet');
 assert.equal(precipPhase(61,.4,.1).phase,'sleet');
 assert.equal(precipPhase(61,.4,null).phase,'none');
 assert.equal(precipPhase(68,null,null,'dwd').phase,'sleet');
 assert.equal(precipPhase(68).phase,'none');
 for(const code of [0,3,61,66,67,95,96,99]) assert.equal(precipPhase(code).phase,'none');
});

test('depth can outlast flakes; only warm and verified declining depth feeds melt',()=>{
 const row={code:3,forecastAt:target,temperature:3,snowDepthCm:1,
  snowDepthHistory:[{at:target-hour,depthCm:2,temperature:1},{at:target,depthCm:1,temperature:3}]};
 assert.equal(snowScene(row).phase,'none'); assert.equal(snowScene(row).depthCm,1);assert.ok(snowScene(row).melt>.1);
 const p=structuredClone(row);p.snowDepthHistory[1].temperature=-.2;assert.equal(snowScene(p).melt,0);
 p.snowDepthCm=null;assert.equal(snowScene(p).melt,0);
 p.snowDepthCm=0;p.snowDepthHistory[1].temperature=3;p.snowDepthHistory[1].depthCm=0;assert.ok(snowScene(p).melt>.2);
 p.snowDepthHistory[0].at-=hour;assert.equal(snowScene(p).melt,0);
});

function recorder() {
 const calls=[]; const ctx=new Proxy({}, {get:(_,k)=>(...a)=>calls.push([k,...a])}); return {ctx,calls};
}

test('paint safety: dry/rain with no snow are no-ops; wind and layers change deterministic flakes',()=>{
 for(const code of [0,3,61]) {
  const r=recorder(),s=snowScene({code}); paintSnowflakes(r.ctx,s,{},0);paintSnowSurfaces(r.ctx,s,{});
  assert.equal(r.calls.length,0);
 }
 const draw=(code,speed,direction,night=0,compact=false)=>{
  const r=recorder(),s=snowScene({code,windSpeed:speed,windDirection:direction});
  for(const foreground of [true,false]) paintSnowflakes(r.ctx,s,{night},2,1672,941,{compact,foreground});
  assert.equal(r.calls.filter(x=>x[0]==='save').length,r.calls.filter(x=>x[0]==='restore').length);
  return r.calls.filter(x=>x[0]==='ellipse');
 };
 assert.ok(draw(75,10,90).length>draw(71,10,90).length);
 assert.ok(draw(75,10,90).length>draw(75,10,90,1,true).length);
 assert.notDeepEqual(draw(73,10,90),draw(73,10,270));
 assert.deepEqual(draw(75,10,90),draw(75,10,90));
});
