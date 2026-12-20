import test from 'node:test';
import assert from 'node:assert/strict';
import {rainDrift,rainOpticalIntensity,wetReflection,bakedBlue,createRainScene} from '../site/cat/rain-scene.mjs';
import {sceneLighting} from '../site/cat/lighting.js';
test('wind moves drops downwind and absent wind does not invent drift',()=>{
  assert.ok(rainDrift(20,90)<0);
  assert.ok(rainDrift(20,270)>0);
  assert.equal(rainDrift(null,90),0);
  assert.equal(rainDrift(20,0),-0);
});
test('known optical intensity separates rain amounts without using probability',()=>{
  const amount=(rain,precipitationProbability)=>rainOpticalIntensity(1,{rain,showers:0,precipitationProbability});
  assert.ok(amount(.15,99)<amount(.7,99));
  assert.ok(amount(.7,99)<amount(6,1));
  assert.equal(amount(0,0),amount(0,100));
  assert.ok(rainOpticalIntensity(.3,{rain:null,showers:null})<.3);
});
test('reflection follows day and cloud and targets only strongly blue highlights',()=>{
  const now=Date.parse('2026-12-21T12:16:00+09:00');
  const day=sceneLighting(now,{code:61,cloudCover:100});
  const night=sceneLighting(now+11*3600000,{code:61,cloudCover:100});
  const clear=sceneLighting(now,{code:0,cloudCover:0});
  const saturation=c=>Math.max(...c)-Math.min(...c);
  assert.ok(saturation(wetReflection(day))<saturation(wetReflection(clear)));
  assert.ok(wetReflection(night)[0]<wetReflection(day)[0]);
  assert.ok(bakedBlue(70,145,220)>.9);
  assert.equal(bakedBlue(107,105,101),0);
  assert.equal(bakedBlue(228,170,120),0);
});
test('render uses bounded depth batches; optical strength changes density',()=>{
  let strokes=0,segments=0;
  const ctx={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){segments++},stroke(){strokes++}};
  const p=createRainScene(),light=sceneLighting(Date.parse('2026-12-21T12:16:00+09:00'),{code:61,cloudCover:100});
  p(ctx,2,1,0,{rain:.15,showers:0},light,1672,941);
  const lightSegments=segments;
  assert.equal(strokes,3);segments=0;strokes=0;
  p(ctx,2,1,0,{rain:6,showers:0},light,1672,941);
  assert.equal(strokes,3); assert.ok(segments>lightSegments && segments<=236);
  segments=0;strokes=0;
  p(ctx,2,0,0,{rain:6,showers:0},light,1672,941);
  assert.equal(strokes,0);
});
