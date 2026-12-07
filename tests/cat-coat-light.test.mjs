import assert from 'node:assert/strict';
import test from 'node:test';
import {catLighting,rigCoatGrade,sceneLighting} from '../site/cat/lighting.js';

const wx={sun:{code:0,cloudCover:8},cloud:{code:3,cloudCover:82},rain:{code:61,cloudCover:100,rain:1.2}};
function tint(clock,weather,x=874,y=862,underCar=false){
  const L=sceneLighting(Date.parse(`2026-12-07T${clock}:00+09:00`),wx[weather]);
  const f=catLighting(x,y,L,wx[weather]);
  if(underCar){f.exposure*=.56;f.skyFill*=.38;}
  const before={brightness:f.exposure/(1.12+(.83-1.12)*L.day),
    saturation:f.saturation+L.day*.08,contrast:f.contrast};
  const after=rigCoatGrade(f,L.day,L.visual,underCar);
  return {before,after,L,f,lift:after.brightness-before.brightness};
}
test('clear sun and deep-night coat rendering keep the old grade',()=>{
 for(const [time,weather] of [['13:00','sun'],['16:25','sun'],['17:05','cloud'],['20:00','cloud'],['20:00','rain']]){
  const {before,after}=tint(time,weather);assert.deepEqual(after,before);
 }
});
test('cloudy sunset keeps calico color without flattening contrast or becoming bright daylight',()=>{
 const a=tint('16:25','cloud'),sun=tint('13:00','sun'),cloud=tint('13:00','cloud');
 assert.ok(a.lift>.13&&a.lift<.20);
 assert.ok(a.after.brightness<cloud.after.brightness&&cloud.after.brightness<sun.after.brightness);
 assert.ok(a.after.saturation>a.before.saturation+.1);
 assert.equal(a.after.contrast,a.before.contrast);
 assert.ok(tint('16:25','rain').after.brightness<a.after.brightness);
});
test('wall shade and occluded carport remain distinct from open sky',()=>{
 const a=tint('16:25','cloud'), wall=tint('16:25','cloud',1490,723),car=tint('16:25','cloud',628,588,true);
 assert.ok(car.lift<wall.lift&&wall.lift<a.lift);
 assert.ok(car.after.brightness<wall.after.brightness&&wall.after.brightness<a.after.brightness);
});
test('cloudy daylight gain fades without abrupt sunset steps',()=>{
 let prev=Infinity;
 for(let m=16*60;m<=17*60+10;m++){
  const t=[Math.floor(m/60),m%60].map(v=>String(v).padStart(2,'0')).join(':');
  const a=tint(t,'cloud');
  assert.ok(a.after.brightness<=prev+1e-6, t);
  if(Number.isFinite(prev))assert.ok(prev-a.after.brightness<.025,t);
  prev=a.after.brightness;
 }
});
