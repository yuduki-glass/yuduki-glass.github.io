import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpatialPerch,stageThreeGeometry } from '../site/cat/spatial-perch.mjs';
const cat=Object.freeze({id:'02',sprite:1,zone:'ALLEY',x:.57,y:.76,layer:'street',
  sourceAction:'still',action:'look',gaitPhase:.25,bob:.1,facing:-1});
const other=Object.freeze({...cat,id:'01',sprite:0,x:.45,y:.665,zone:'LOT'});
const distance=(a,b)=>Math.hypot((a.x-b.x)*1672,(a.y-b.y)*941);
const shown=p=>({x:p.x,y:p.y-(p.liftPx??0)/941});
const along=(p,a,b)=>Math.abs(distance(a,p)+distance(p,b)-distance(a,b))<1e-6;
const take=()=>createSpatialPerch({mayStart:()=>true});
const phasesExpected=['settle','approach','crouch','jump-up','land-on-wall','wall','settle-on-wall','groom-on-wall','rest','wall-return',
  'crouch-on-wall','jump-down','land-on-street','return','completed'];

test('all ten IDs make one bounded, continuous vignette and return to the canonical anchor',()=>{
  for(let n=1;n<=10;n++){
    const id=String(n).padStart(2,'0'), actor=Object.freeze({...cat,id,sprite:n-1});
    const p=take(), input=Object.freeze([actor]);
    const start=p.sample(input,0)[0];
    assert.equal(start.x,actor.x);
    assert.equal(start.y,actor.y);
    assert.equal(start.action,actor.action);
    assert.equal(start.bob,actor.bob);
    assert.equal(start.gaitPhase,actor.gaitPhase);
    assert.ok(p.isActive(id));
    const phases=new Set();
    let last=start, ended=false;
    for(let t=0;t<=43000;t+=20){
      const now=p.sample(input,t)[0];
      assert.equal(now.zone,'ALLEY');
      assert.equal(now.layer,'street');
      assert.equal(now.sourceAction,'still');
      assert.ok(distance(shown(last),shown(now))<9.25,'unexpected projected motion jump');
      assert.ok(now.liftPx>=0&&now.liftPx<100);
      phases.add(now.perchPhase);
      last=now;
      if(now.perchCompleted){
        assert.equal(distance(now,actor),0);
        assert.equal(now.liftPx,0);
        assert.equal(now.onWall,false);
        assert.ok(!p.isActive(id));
        assert.strictEqual(p.sample(input,t+1)[0],actor);
        ended=true;
        break;
      }
      assert.ok(now.spatial&&now.perching);
    }
    assert.ok(ended);
    assert.deepEqual([...phases],phasesExpected);
  }
});

test('ground and upper contacts stay on the measured footpaths and cap, with distinct shadows',()=>{
  const p=take(), ground=stageThreeGeometry.approach;
  const top=stageThreeGeometry.shelf.map(shown);
  assert.ok(distance(top[0],{x:.2639,y:.8025})<1e-6);
  assert.ok(distance(top[1],{x:.2827,y:.7886})<1e-6);
  assert.deepEqual(stageThreeGeometry.returnPath,[...ground].reverse());
  let apexY=1, apexX;
  for(let t=0;t<=33000;t+=15){
    const a=p.sample([cat],t)[0];
    if(a.onWall){
      assert.ok(a.supported&&!a.airborne);
      assert.equal(a.occlusion,'wall-perch');
      assert.equal(a.shadowLiftPx,a.liftPx);
      assert.ok(along(shown(a),top[0],top[1]),'feet outside cap guidance');
    }else if(a.airborne){
      assert.ok(a.liftPx>0&&a.shadowScale<1);
      assert.equal(a.action,'jump');
      assert.equal(a.shadowLiftPx,0);
      assert.equal(a.occlusion,'wall-perch');
      if(shown(a).y<apexY){apexY=shown(a).y;apexX=a.x;}
    }else{
      assert.equal(a.liftPx,0);
      assert.equal(a.shadowLiftPx,0);
      assert.ok(ground.slice(0,-1).some((n,i)=>along(a,n,ground[i+1])),'left ground route');
    }
    if(['settle-on-wall','groom-on-wall','rest'].includes(a.perchPhase))assert.ok(distance(shown(a),top[1])<1e-6);
    if(a.perchPhase==='groom-on-wall')assert.equal(a.action,'groom');
    if(a.perchPhase==='land-on-wall')assert.ok(distance(shown(a),top[0])<1e-6);
  }
  assert.ok(Math.abs(apexY-.765)<.012&&Math.abs(apexX-.2819)<.012);
});

test('does not replay on same observation, preserves output order, and has a hard minimum cooldown',()=>{
  const p=take();
  const in1=[other,cat], in2=[{...other,stateAt:'t2'},{...cat,stateAt:'t2'}];
  assert.strictEqual(p.sample(in1,0)[0],other);
  const before=p.sample(in1,5000)[1];
  const after=p.sample(in2,5000,{stateAt:'t2'})[1];
  assert.deepEqual([after.x,after.y,after.action,after.gaitPhase],
                   [before.x,before.y,before.action,before.gaitPhase]);
  assert.ok(p.sample(in2,43000)[1].perchCompleted);
  assert.strictEqual(p.sample(in2,43001)[1],in2[1]);
  assert.strictEqual(p.sample(in2,132999)[1],in2[1]);
  assert.ok(p.sample(in2,133000)[1].perching);
});

test('profile and occupancy guards do not try unsurveyed motion',()=>{
  for(const profile of [
    [{...cat,x:.58}], [other], [cat,{...cat,id:'03'}],
    [{...cat,layer:'wall'}],[{...cat,lockPosition:true}], [{...cat,sourceAction:'sleep'}],
    [{...cat,traveling:true}],[{...cat,sheltering:true}],[{...cat,concealed:true}],
  ]){
    const p=take();
    assert.strictEqual(p.sample(profile,0),profile);
  }
  const p=createSpatialPerch({geometry:{approach:[],shelf:[],returnPath:[]},mayStart:()=>true});
  assert.strictEqual(p.sample([cat],0)[0],cat);
  const normal=createSpatialPerch();
  assert.strictEqual(normal.sample([cat],0)[0],cat);
  assert.strictEqual(normal.sample([cat],60000)[0],cat);
  assert.ok(normal.sample([cat],130000)[0].perching);
});

test('movement clears instantly on removal, crowd, priority block, reduced or hidden mode',()=>{
  for(const [input,opts] of [
    [[],{}],[[other],{}],[[cat,{...cat,id:'03'}],{}],
    [[cat],{blockedIds:new Set(['02'])}],[[cat],{reducedMotion:true}],[[cat],{hidden:true}],
  ]){
    const p=take();
    assert.ok(p.sample([cat],0)[0].perching);
    assert.ok(p.isActive('02'));
    assert.strictEqual(p.sample(input,13000,opts),input);
    assert.equal(p.isActive('02'),false);
  }
});
