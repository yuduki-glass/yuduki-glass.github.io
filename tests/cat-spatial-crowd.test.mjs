import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// Load the exact browser module plus its cache-versioned placement dependency.
const url = source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const layoutSrc=await readFile(new URL('../site/cat/cat-layout.js',import.meta.url),'utf8');
const motionSrc=await readFile(new URL('../site/cat/spatial-crowd.mjs',import.meta.url),'utf8');
const layoutURL=url(layoutSrc);
const {layoutVisibleCats,placementAllowed}=await import(layoutURL);
const {createCrowdMotion,crowdFootprint}=await import(url(motionSrc.replace('./cat-layout.js?v=2',layoutURL)));
const W=1672,H=941;
const coords={ALLEY:[.57,.76],LOT:[.45,.665]};
const d=(a,b)=>Math.hypot((a.x-b.x)*W,(a.y-b.y)*H);
function layout(zone,n){
  const [x,y]=coords[zone];
  return layoutVisibleCats(Array.from({length:n},(_,i)=>({id:String(i+1).padStart(2,'0'),
    sprite:i,zone,x,y,layer:'street',facing:-1,action:'still'}))).cats;
}
function overlap(a,b){return a[0]<b[2] && a[2]>b[0] && a[1]<b[3] && a[3]>b[1];}
function sweep(zone,count){
  const baseCats=layout(zone,count);
  const m=createCrowdMotion();
  const moved=new Set();
  let previous;
  for(let t=0;t<25000;t+=32){
    const clone=t%1280===0 ? baseCats.map(c=>({...c})).reverse() : baseCats;
    const out=m.sample(clone,t,{baseCats:clone});
    const active=out.filter(c=>c.crowdMoving);
    assert.ok(active.length<=1);
    assert.deepEqual(out.map(c=>c.id),clone.map(c=>c.id));
    for(const cat of active) {
      const home=baseCats.find(c=>c.id===cat.id);
      const [x,y]=coords[zone];
      assert.ok(placementAllowed({...home,x,y},cat.x,cat.y));
      const footprint=crowdFootprint(cat);
      assert.ok(out.every(o=>o.id===cat.id || !overlap(footprint,crowdFootprint(o))));
      if(d(cat,home)>10) moved.add(cat.id);
      if(previous?.id===cat.id) assert.ok(d(cat,previous)<=35*.032+.001);
    }
    previous=active[0];
  }
  return moved;
}
for(const zone of ['ALLEY','LOT']){
  test(zone+' two confirmed cats take turns, physically move and clear full footprints',()=>{
    assert.deepEqual([...sweep(zone,2)].sort(),zone==='ALLEY'?['01','02']:['01']);
  });
  test(zone+' three cats move only where clearance permits',()=>{
    const moved=sweep(zone,3);
    if(zone==='ALLEY') assert.ok(moved.size>=1);
    else assert.equal(moved.size,0,'conservative body footprint keeps three in the narrow apron parked');
  });
  test(zone+' ten crowded cats remain parked',()=>{
    assert.equal(sweep(zone,10).size,0);
  });
}
test('position refresh with same IDs and layout does not reset progress; removal clears actor',()=>{
  const baseCats=layout('ALLEY',2);
  const a=createCrowdMotion(),b=createCrowdMotion();
  for(let t=0;t<10000;t+=32){
    const clone=baseCats.map(c=>({...c}));
    assert.deepEqual(a.sample(baseCats,t,{baseCats}),b.sample(clone,t,{baseCats:clone}));
  }
  const outgoing=baseCats.slice(1);
  const out=a.sample(outgoing,10032,{baseCats:outgoing});
  assert.equal(out.length,1);
  assert.equal(out[0].crowdMoving,undefined);
  assert.equal(a.sample(baseCats,10200,{baseCats,reducedMotion:true}),baseCats);
});
test('a neighboring zone can block the full footprint, and other choreography can lock actors',()=>{
  const baseCats=layout('ALLEY',2);
  const x=[...baseCats,{...baseCats[0],id:'07',sprite:6,zone:'LOT',lockPosition:false}];
  const m=createCrowdMotion();
  for(let t=0;t<6000;t+=32){
    const out=m.sample(x,t,{baseCats:x,blockedIds:new Set([baseCats[1].id])});
    assert.equal(out.some(c=>c.crowdMoving),false);
  }
});
test('unverified anchors remain parked, even when apparent regions match',()=>{
  const baseCats=layout('ALLEY',2).map(c=>({...c,anchorX:c.anchorX+.001}));
  const m=createCrowdMotion();
  for(let t=0;t<10000;t+=50) assert.equal(m.sample(baseCats,t,{baseCats}),baseCats);
});
test('trot is occasional, bounded, and only occurs in verified paths',()=>{
  const baseCats=layout('ALLEY',2);
  const m=createCrowdMotion();
  let ordinary=0,trotting=0;
  for(let t=0;t<180000;t+=50){
    const out=m.sample(baseCats,t,{baseCats});
    for(const cat of out){
      if(cat.action==='walk') ordinary++;
      if(cat.action==='trot'){trotting++;assert.equal(cat.pace,1.24);}
    }
  }
  assert.ok(ordinary>0);
  assert.ok(trotting>0&&trotting<ordinary*.10);
});

