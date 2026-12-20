import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeSnapshot } from '../site/cat/positions.js';
import { paintActionPose, validatedRenderAction } from '../site/cat/web-action-pose.mjs';
import { createRigPose } from '../site/cat/rig-pose.mjs';

const fixed = { zone: 'ALLEY', visible: true, x: .57, y: .76, facing: -1, action:'still', layer: 'street' };
const start = Date.parse('2026-12-21T08:00:00+09:00');
const row = (id,renderAction) => ({ id,...fixed,renderAction, ...({positionPrecision:'zone-anchor'}) });
const fixture = cats => ({
  version:3, status:'available', positionPrecision:'zone-anchor',
  stateAt:new Date(start).toISOString(), readAt:new Date(start+60_000).toISOString(),
  validUntil:new Date(start+120_000).toISOString(), cats,
});
const at = start+60_001;
const keysOf = p=>[p.id,p.zone,p.x,p.y,p.facing,p.layer,p.sourceAction,p.renderAction];

test('optional allowlist preserves prior consumers and snapshot ordering, identity and validation', () => {
  const rows = [row('01','REST'),row('03','PRIVATE'),row('05','EXPLORE'),row('06',undefined),row('10','FORAGE')];
  const original = structuredClone(rows);
  const result = decodeSnapshot(fixture(rows),at);
  assert.deepEqual(result.cats.map(x=>x.renderAction),['REST',undefined,'EXPLORE',undefined,'FORAGE']);
  assert.ok(result.cats.every(x=>x.sourceAction==='still'));
  assert.deepEqual(rows,original);
  assert.throws(()=>decodeSnapshot(fixture(rows),start+120_000));
  assert.equal(validatedRenderAction({private:true}),null);
});

test('existing costume rig never draws unknown or active states as floor rest', () => {
  const rig = createRigPose({bridgeRest:true,natural:true});
  for(const act of [undefined,'UNKNOWN','EXPLORE','FORAGE'])for(let i=1;i<=10;i++){
    const permitted=act==='EXPLORE'||act==='FORAGE'
      ? new Set(['stand','look','sniff']):new Set(['sit','stand','look']);
    for(const reduced of [false,true])for(let ms=0;ms<3_700_000;ms+=9327){
      const id=String(i).padStart(2,'0');
      const cat={...fixed,id,renderAction:act,sourceAction:'still',bodyDirection:'right',
        action:'sleep',lifePhase:'curl',lifeProgress:.9,lifeFrame:10,glance:true};
      const x=paintActionPose(cat,ms,reduced);
      assert.deepEqual(keysOf(x),keysOf(cat));
      assert.ok(permitted.has(x.action),act+' '+x.action);
      assert.ok(permitted.has(rig.sample(x,x.x,x.y,ms,1).action),act+' '+x.action);
      assert.equal(cat.lifePhase,'curl','the input must not be modified');
    }
  }
});

test('known rest shows five poses, phase changes are not synchronized and reduced motion is fixed', ()=>{
  const ids=['01','03','05','06','10'];
  const initial=ids.map(id=>paintActionPose({...fixed,id,renderAction:'REST'},0).action);
  assert.ok(new Set(initial).size>1);
  const transitions = [];
  for(const id of ids){
    const cat={...fixed,id,renderAction:'REST'};
    const observed = new Set();
    const first=paintActionPose(cat,0).action;let changeAt;
    for(let t=0;t<1_600_000;t+=1000){
      const next=paintActionPose(cat,t).action;
      if(next!==first&&changeAt===undefined)changeAt=t;
      observed.add(next);
      assert.equal(paintActionPose(cat,t,true).action,first);
    }
    assert.deepEqual([...observed].sort(),['groom','lie','loaf','sit','sleep']);
    transitions.push(changeAt);
  }
  assert.ok(transitions.every(x=>x>=100_000));
  assert.equal(new Set(transitions).size,ids.length);
});

test('leave committed legacy gestures, existing walking, concealment and support transitions untouched', ()=>{
  const cat={...fixed,id:'05',sourceAction:'sleep',action:'sleep'};
  assert.equal(paintActionPose(cat,1),cat);
  for(const prop of ['departure','airborne','traveling','sheltering','perching','crowdMoving','concealed']){
    const inMotion={...cat,renderAction:'REST',[prop]:true};
    assert.equal(paintActionPose(inMotion,1),inMotion);
  }
  for(const action of ['walk','trot','jump','crawl','land']){
    const inMotion={...cat,renderAction:'REST',action};
    assert.equal(paintActionPose(inMotion,1),inMotion);
  }
});
