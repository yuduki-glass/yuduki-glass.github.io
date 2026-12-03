import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpatialLife,lifePhases } from '../site/cat/spatial-life.mjs';

const cat=(id='02')=>Object.freeze({id,sprite:+id-1,zone:'LOT',x:.450,y:.665,layer:'street',
  sourceAction:'still',action:'still',facing:-1,spatial:true,pace:0});
const pick=(life,c,t,options)=>life.sample([c],t,options)[0];

test('every local posture appears in an on-ground program with bounded transforms',()=>{
  const c=cat(),life=createSpatialLife(), observed=new Set();
  let nose=false,wash=false,rest=0,riseFrames=new Set();
  assert.strictEqual(pick(life,c,0),c);
  for(let t=100;t<=720000;t+=100){
    const out=pick(life,c,t);
    assert.deepEqual([out.x,out.y,out.zone,out.layer,out.sourceAction,out.facing],
      [c.x,c.y,c.zone,c.layer,c.sourceAction,c.facing]);
    if(!out.life)continue;
    observed.add(out.lifePhase);
    assert.ok(Number.isInteger(out.lifeFrame)&&out.lifeFrame>=8&&out.lifeFrame<=12);
    assert.ok(out.bodyScaleX>=.9&&out.bodyScaleX<=1.12);
    assert.ok(out.bodyScaleY>=.75&&out.bodyScaleY<=1.04);
    assert.ok(Math.abs(out.bob)<=.3&&Math.abs(out.head)<=.065&&Math.abs(out.tail)<=.03);
    for(const key of ['pawLift','legTuck','jawOpen','tongue']) assert.ok(out[key]>=0&&out[key]<=1);
    if(out.lifePhase==='sniff'&&out.head<-.02)nose=true;
    if(out.lifePhase==='face-wash'&&out.pawLift>.6)wash=true;
    if(out.lifePhase==='sleep'){assert.equal(out.lifeFrame,10);rest++;}
    if(out.lifePhase==='rise')riseFrames.add(out.lifeFrame);
    assert.ok(Math.abs(out.bodyRoll)<=.09);
  }
  assert.deepEqual([...observed].sort(),[...lifePhases].sort());
  assert.ok(nose&&wash&&rest>250);
  assert.deepEqual([...riseFrames].sort((a,b)=>a-b),[8,9,11]);
});
test('identity phase is deterministic across rereads and ordering, but independent across IDs',()=>{
  const a=cat('01'),b=cat('02'), x=createSpatialLife(), y=createSpatialLife();
  x.sample([a,b],0);y.sample([b,a],0);
  let equal=0, sleepStartA, sleepStartB;
  for(let t=1500;t<192000;t+=850){
    const ab=x.sample([a,b],t);
    const ba=y.sample([{...b,stateAt:'fresh'}, {...a,stateAt:'fresh'}],t);
    for(let i=0;i<2;i++){
      const one=ab[i],two={...ba[1-i]};delete two.stateAt;
      assert.deepEqual(one,two);
    }
    if(ab[0].lifePhase===ab[1].lifePhase&&!ab[0].resting)equal++;
    if(ab[0].lifePhase==='sleep'&&sleepStartA===undefined)sleepStartA=t;
    if(ab[1].lifePhase==='sleep'&&sleepStartB===undefined)sleepStartB=t;
  }
  assert.ok(equal<60,'different cats appear synchronized in active phases');
  assert.ok(Math.abs(sleepStartA-sleepStartB)>4000,'long rest started in lockstep');
});
test('no interference with field gait, protected action, any transit, explicit source, or reduced/hidden',()=>{
  const a=cat(),m=createSpatialLife();
  const fixtures=[
    {...a,action:'sniff'}, {...a,action:'walk'}, {...a,walking:true}, {...a,pace:.01},
    {...a,sourceAction:'sleep'}, {...a,action:'jump'}, {...a,traveling:true}, {...a,perching:true},
    {...a,sheltering:true}, {...a,dissolving:true}, {...a,cosmeticExit:true},
    {...a,concealed:true}, {...a,travelCompleted:true}, {...a,perchCompleted:true},
    {...a,shelterCompleted:true}, {...a,airborne:true}, {...a,onWall:true},
    {...a,occlusion:'wall-perch'}, {...a,id:'11'},
  ];
  m.sample([a],0);
  assert.ok(pick(m,a,1600).life);
  for(const [i,input] of fixtures.entries())assert.strictEqual(pick(m,input,2000+i*50),input);
  assert.strictEqual(pick(m,a,4000,{reducedMotion:true}),a);
  assert.equal(m.trackedCount(),0);
  assert.strictEqual(pick(m,a,4200,{hidden:true}),a);
  assert.strictEqual(pick(m,a,4500,{blockedIds:new Set(['02'])}),a);
});
test('the local clock pauses when another motion controls the cat and recovers without reloading',()=>{
  const c=cat(),m=createSpatialLife();
  pick(m,c,0);
  const before=pick(m,c,4000);
  assert.ok(before.life);
  const reserved={...c,traveling:true};
  assert.strictEqual(pick(m,reserved,4010),reserved);
  assert.strictEqual(pick(m,reserved,150000),reserved);
  assert.strictEqual(pick(m,c,150020),c);
  // Moving time was not counted; only the free standing re-entry interval is.
  const sameAge=pick(m,c,151400);
  const control=createSpatialLife();
  pick(control,c,0);
  const equal=pick(control,c,5380);
  assert.deepEqual(sameAge,equal);
});
test('rain changes only visual motion and a 24h elapsed soak never accumulates an actor backlog',()=>{
  const cases=Array.from({length:10},(_,i)=>cat(String(i+1).padStart(2,'0')));
  const life=createSpatialLife(), other=createSpatialLife();
  life.sample(cases,0);other.sample(cases,0);
  let affected=false;
  for(let t=7800;t<=86400000;t+=7800){
    const ra=life.sample(cases,t,{rain:1});
    if(t<70000){
      const dry=other.sample(cases,t,{rain:0});
      for(let i=0;i<cases.length;i++){
        assert.deepEqual([ra[i].x,ra[i].y,ra[i].lifePhase], [dry[i].x,dry[i].y,dry[i].lifePhase]);
        affected ||= ra[i].ear!==dry[i].ear;
      }
    }
    assert.equal(life.trackedCount(),10);
  }
  assert.ok(affected);
  life.sample([cases[0]],86410000);
  assert.equal(life.trackedCount(),1);
  life.sample([],86410100);
  assert.equal(life.trackedCount(),0);
});


test('long rest distinguishes posture and proceeds through a coherent wake routine',()=>{
  const c=cat(),m=createSpatialLife(), sequence=[], profiles=new Map(), breath=new Set();
  let last,sleepStart,sleepEnd;
  for(let t=0;t<=320000;t+=100){
    const p=pick(m,c,t), phase=p.lifePhase;
    if(phase!==last&&phase)sequence.push(phase);
    last=phase;
    if(['low-rest','lie','side-roll','curl','sleep'].includes(phase)){
      assert.ok(p.resting);
      profiles.set(phase,p);
    }
    if(phase==='sleep'){
      sleepStart??=t;
      breath.add(p.breath.toFixed(5));
    }else if(sleepStart!==undefined)sleepEnd??=t;
    if(phase==='side-roll')assert.equal(p.lifeFrame,10);
  }
  assert.ok(sleepEnd-sleepStart>=40000,'rest ends before a meaningful interval');
  assert.ok(breath.size>100,'held sleeping pose should retain subtle breathing');
  assert.equal(profiles.get('low-rest').lifeFrame,11);
  assert.ok(profiles.get('curl').bodyScaleX<profiles.get('lie').bodyScaleX);
  assert.ok(profiles.get('curl').legTuck>profiles.get('lie').legTuck);
  const k=sequence.indexOf('sleep');
  assert.deepEqual(sequence.slice(k,k+5),['sleep','wake','wake-yawn','wake-stretch','rise']);
});
