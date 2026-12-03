import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpatialMotion, stageOneRoutes } from '../site/cat/spatial-motion.mjs';
import { createSpatialTravel, stageTwoRoute } from '../site/cat/spatial-travel.mjs';

const stateAt = hour => `2026-12-03T${String(hour).padStart(2,'0')}:00:00+09:00`;
const profile = (id, zone) => Object.freeze({
  id, zone, sprite:+id-1, layer:'street', action:'still', sourceAction:'still',
  x:zone === 'LOT' ? .450 : .570, y:zone === 'LOT' ? .665 : .760, facing:-1,
});
const snap = (hour,cats,status='available') => ({status,stateAt:stateAt(hour),cats});
const distance = (a,b) => Math.hypot((b.x-a.x)*1672,(b.y-a.y)*941);
const on = (p, a, b) => Math.abs(distance(a,p)+distance(p,b)-distance(a,b))<1e-6;
const samePose = (a,b) => assert.deepEqual(
  [a.x,a.y,a.facing,a.action,a.bob,a.gaitPhase],[b.x,b.y,b.facing,b.action,b.bob,b.gaitPhase],
);

test('one smooth forward or reverse transit, preserves last pose and ends at confirmed anchor',()=>{
  for (const [first,second] of [['LOT','ALLEY'],['ALLEY','LOT']]) {
    const a=profile('01',first),b=profile('01',second),pa={...a, action:'look',gaitPhase:.57,bob:.12};
    const old=snap(9,[a]),next=snap(10,[b]);
    const travel=createSpatialTravel({selectUnderCar:()=>false}),route=stageTwoRoute(a,b);
    travel.advance(undefined,old,[],0);
    travel.advance(old,next,[pa],1000);
    assert.ok(travel.isActive('01'));
    samePose(travel.sample([b],1000)[0],pa);
    let last=pa, steps=0, finished=false;
    for(let t=1020;t<31000;t+=20){
      const v=travel.sample([b],t)[0];
      assert.ok(route.slice(0,-1).some((n,i)=>on(v,n,route[i+1])));
      assert.ok(distance(last,v)<1.7);
      if(v.action==='walk') {assert.ok(v.spatial && v.traveling);assert.ok(v.gaitPhase>=0&&v.gaitPhase<1);steps++;}
      last=v;
      if(v.travelCompleted){
        assert.ok(distance(v,b)<1e-6 && !travel.isActive('01'));
        assert.strictEqual(travel.sample([b],t+1)[0],b);
        finished=true;break;
      }
    }
    assert.ok(finished && steps>150);
  }
});
test('off-anchor starts at actual Stage1 pose and stays on surveyed approach',()=>{
  const a=profile('02','ALLEY'),b=profile('02','LOT');
  const stage1=createSpatialMotion();
  stage1.sample([a],0);
  const [pose]=stage1.sample([a],8400);
  assert.ok(pose.spatial && distance(pose,a)>5);
  const travel=createSpatialTravel({selectUnderCar:()=>false});
  const old=snap(9,[a]),next=snap(10,[b]);
  travel.advance(old,next,[pose],0);
  samePose(travel.sample([b],0)[0],pose);
  const legal=[...stageOneRoutes(a),stageTwoRoute(a,b)];
  let finished=false;
  for(let t=30;t<=30000;t+=30){
    const v=travel.sample([b],t)[0];
    assert.ok(legal.some(line=>line.some((n,i)=>on(v,n,line[(i+1)%line.length]))));
    if(v.travelCompleted){finished=true;break;}
  }
  assert.ok(finished);
  travel.advance(next,snap(11,[a]),[{...b,x:.60,spatial:true}],30001);
  assert.ok(!travel.isActive('02'));
});
test('sparse shallow under-car excursion has finite exposure and returns before continuing',()=>{
  const a=profile('02','LOT'),b=profile('02','ALLEY');
  const tr=createSpatialTravel(), old=snap(9,[a]), next=snap(10,[b]);
  tr.advance(old,next,[a],0);
  let underFrames=0, ended=false, last;
  for(let t=0;t<=30000;t+=20){
    const p=tr.sample([b],t)[0];
    if(p.occlusion){
      assert.equal(p.occlusion,'under-car');
      assert.equal(p.action,'crawl');
      assert.ok(p.exposureScale>=.8 && p.exposureScale<=1);
      assert.ok(p.x>=.45 && p.x<=.459 && p.y>=.646 && p.y<=.665);
      underFrames++;
    }
    if(last) assert.ok(distance(last,p)<1.7);
    last=p;
    if(p.travelCompleted){ended=true;break;}
  }
  assert.ok(underFrames>=50 && underFrames<=350 && ended);
});
test('repeat heartbeats preserve progress; replay, skip, join and unknown do not move',()=>{
  const a=profile('01','LOT'),b=profile('01','ALLEY'),old=snap(9,[a]),next=snap(10,[b]);
  const travel=createSpatialTravel({selectUnderCar:()=>false});
  travel.advance(old,next,[a],0);
  const before=travel.sample([b],3000)[0];
  travel.advance(old,next,[a],3000);
  samePose(travel.sample([b],3000)[0],before);
  assert.ok(travel.sample([b],30000)[0].travelCompleted);
  travel.advance(old,next,[a],30001);
  assert.strictEqual(travel.sample([b],30001)[0],b);
  for (const [prev,n,pose] of [
    [null,next,[a]], [old,snap(12,[b]),[a]], [snap(9,[]),next,[a]],
    [snap(9,[{...a,zone:'HIDEOUT'}]),next,[a]], [old,next,[]],
    [old,snap(9,[b]),[a]], [old,snap(8,[b]),[a]],
  ]) {
    const t=createSpatialTravel();
    t.advance(prev,n,pose,0);
    assert.ok(!t.isActive('01'));
  }
});
test('crowds, disappearance, explicit actions, unavailable and reduced motion fail safely',()=>{
  const a=profile('01','LOT'),b=profile('01','ALLEY'),other=profile('02','ALLEY');
  const old=snap(9,[a]),next=snap(10,[b]);
  for(const [prev,n,pose] of [
    [snap(9,[a,other]),next,[a]], [old,snap(10,[b,other]),[a]],
    [old,snap(10,[{...b,sourceAction:'crawl'}]),[a]],
    [old,snap(10,[]),[a]], [old,next,[{...a,lockPosition:true}]],
  ]) {
    const travel=createSpatialTravel();
    travel.advance(prev,n,pose,0);
    assert.ok(!travel.isActive('01'));
  }
  const t=createSpatialTravel();
  t.advance(old,next,[a],0,{reducedMotion:true});
  assert.strictEqual(t.sample([b],30)[0],b);
  t.advance(old,next,[a],40);
  assert.ok(t.isActive('01'));
  assert.strictEqual(t.sample([b],50,{reducedMotion:true})[0],b);
  assert.ok(!t.isActive('01'));
  t.clear();
  t.advance(old,next,[a],80);
  t.advance(next,snap(11,[],'unavailable'),[],90);
  assert.ok(!t.isActive('01'));
  t.advance(old,next,[a],100);
  t.sample([],120);
  assert.ok(!t.isActive('01'));
});
