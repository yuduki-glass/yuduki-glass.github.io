import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpatialShelter,stageTwoShelterPath } from '../site/cat/spatial-shelter.mjs';
const cat=Object.freeze({id:'02',sprite:1,zone:'LOT',x:.45,y:.665,layer:'street',
  sourceAction:'still',action:'look',gaitPhase:.25,bob:.1,facing:-1});
const other=Object.freeze({...cat,id:'01',sprite:0,x:.57,y:.76,zone:'ALLEY'});
const dist=(a,b)=>Math.hypot((a.x-b.x)*1672,(a.y-b.y)*941);
const on=(p, a,b)=>Math.abs(dist(a,p)+dist(p,b)-dist(a,b))<1e-6;
const take=()=>createSpatialShelter({mayStart:()=>true});

test('sparse shelter pose only conceals the deepest stationary portion, exact reverse and return',()=>{
  const motion=take(), feed=Object.freeze([other,cat]);
  const drawn=motion.sample(feed,1000);
  assert.strictEqual(drawn[0],other);
  assert.equal(drawn[1].x,cat.x);
  assert.equal(drawn[1].y,cat.y);
  assert.equal(drawn[1].action,cat.action);
  assert.equal(drawn[1].gaitPhase,cat.gaitPhase);
  let last=drawn[1], hiddenFrames=0, sawIn=false,sawOut=false,complete=false;
  for(let t=1020;t<=13000;t+=20){
    const [unrelated,p]=motion.sample(feed,t);
    assert.strictEqual(unrelated,other);
    assert.ok(stageTwoShelterPath.slice(0,-1).some((a,i)=>on(p,a,stageTwoShelterPath[i+1])));
    assert.equal(p.zone,'LOT');
    assert.ok(dist(p,last)<1);
    if(p.shelterPhase==='ingress')sawIn=true;
    if(p.shelterPhase==='egress')sawOut=true;
    if(p.concealed){
      assert.equal(p.occlusion,'under-car');
      assert.equal(p.shelterPhase,'shelter');
      assert.equal(p.action,'crawl');
      assert.equal(p.pace,0);
      assert.equal(dist(p,stageTwoShelterPath.at(-1)),0);
      hiddenFrames++;
    }
    if(p.shelterCompleted){
      assert.equal(dist(p,cat),0);
      assert.equal(p.concealed,false);
      assert.equal(motion.isActive(cat.id),false);
      assert.strictEqual(motion.sample(feed,t+20)[1],cat);
      complete=true;break;
    }
    last=p;
  }
  assert.ok(sawIn&&sawOut&&complete);
  assert.ok(hiddenFrames*20>=3000&&hiddenFrames*20<=7000);
  assert.equal(cat.action,'look');
});
test('same actor holds its clock across confirmed refresh and will not immediately repeat',()=>{
  const m=take();
  m.sample([cat],1);
  const old=m.sample([cat],220)[0];
  const now=m.sample([{...cat,stateAt:'new boundary'}],220)[0];
  assert.deepEqual([old.x,old.y,old.action,old.gaitPhase],[now.x,now.y,now.action,now.gaitPhase]);
  assert.ok(m.sample([cat],12001)[0].shelterCompleted);
  assert.strictEqual(m.sample([cat],12002)[0],cat);
  assert.strictEqual(m.sample([cat],101900)[0],cat);
  assert.ok(m.sample([cat],102001)[0].sheltering);
});
test('default cadence favors rain without mutating cat or changing supported state',()=>{
  const dry=createSpatialShelter(), wet=createSpatialShelter();
  assert.strictEqual(dry.sample([cat],0)[0],cat);
  assert.strictEqual(wet.sample([cat],0,{rain:1})[0],cat);
  assert.strictEqual(dry.sample([cat],55000)[0],cat);
  assert.ok(wet.sample([cat],55000,{rain:1})[0].sheltering);
  assert.ok(dry.sample([cat],150000)[0].sheltering);
});
test('reduced motion, other act, non-canonical positions, and crowd avoid fake shelter',()=>{
  for(const input of [
    [other],[{...cat,x:.466}],[{...cat,zone:'HIDEOUT'}],[{...cat,layer:'wall'}],
    [cat,{...cat,id:'03'}],[{...cat,sourceAction:'walk'}],[{...cat,traveling:true}],
    [{...cat,perching:true}],[{...cat,lockPosition:true}],
  ])assert.strictEqual(take().sample(input,0),input);
  const m=take();
  const arr=[cat];
  assert.strictEqual(m.sample(arr,0,{blockedIds:new Set(['02'])}),arr);
  assert.strictEqual(m.sample(arr,0,{reducedMotion:true}),arr);
});
test('disappearance, crowd or blocked update clears an in-flight episode immediately',()=>{
  for(const [input,options] of [
    [[],{}],[ [other],{} ],[[cat,{...cat,id:'03'}],{}],
    [[cat],{blockedIds:new Set(['02'])}],[[cat],{reducedMotion:true}],
  ]){
    const m=take();
    m.sample([cat],0);
    assert.ok(m.isActive(cat.id));
    assert.strictEqual(m.sample(input,500,options),input);
    assert.equal(m.isActive(cat.id),false);
  }
});
