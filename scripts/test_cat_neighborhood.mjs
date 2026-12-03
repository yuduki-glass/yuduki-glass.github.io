import assert from 'node:assert/strict';
import test from 'node:test';
import {layoutVisibleCats} from '../site/cat/cat-layout.js';
import {createSpatialMotion,neighborhoodRoutes,stageOneRoutes,neighborhoodLoops} from '../site/cat/spatial-motion.mjs';
import {createSpatialPerch,stageThreeGeometry} from '../site/cat/spatial-perch.mjs';
import {createSpatialShelter,stageTwoShelterPath} from '../site/cat/spatial-shelter.mjs';

const ground=(id,zone)=>({id,sprite:+id-1,zone,layer:'street',action:'still',sourceAction:'still',facing:-1,
  x:zone==='LOT'?.45:.57,y:zone==='LOT'?.665:.76});
const keys=(x,y)=>x.toFixed(4)+':'+y.toFixed(4);
const sceneDistance=(a,b)=>Math.hypot((a.x-b.x)*1672,(a.y-b.y)*941);
test('only recognized grounded observations can use the scenic routes',()=>{
  const a=ground('07','ALLEY');
  assert.equal(neighborhoodRoutes(a).length,3);
  assert.equal(neighborhoodRoutes({...a,zone:'UNKNOWN'}).length,0);
  assert.equal(neighborhoodRoutes({...a,sourceAction:'sleep'}).length,0);
  assert.equal(neighborhoodRoutes({...a,lockPosition:true}).length,0);
  assert.equal(neighborhoodRoutes({...a,x:.51}).length,0);
  assert.equal(neighborhoodRoutes({...a,layer:'wall'}).length,0);
  for(const zone of ['ALLEY','LOT'])for(const loop of neighborhoodLoops[zone]){
    assert.equal(keys(loop[0].x,loop[0].y),keys(ground('02',zone).x,ground('02',zone).y));
    assert.ok(loop.every((p,i)=>sceneDistance(p,loop[(i+1)%loop.length])<230));
  }
});
test('same snapshot keeps the same settled cat and layout; new official action wins',()=>{
  const cats=[ground('07','ALLEY'),ground('02','LOT'),ground('04','LOT'),ground('05','LOT')];
  const first=layoutVisibleCats(cats,{neighborhood:true});
  const next=layoutVisibleCats([...cats].reverse().map(c=>({...c})),{neighborhood:true,previous:first.cats});
  assert.deepEqual(next,first);
  const roaming=createSpatialMotion({getRoutes:neighborhoodRoutes,quiet:true,neighborhood:true});
  const a=roaming.sample(first.cats,0).find(c=>c.id==='07');
  const b=roaming.sample(next.cats,120000).find(c=>c.id==='07');
  assert.deepEqual([a.x,a.y,a.rhythmPhase],[b.x,b.y,b.rhythmPhase]);
  const explicit={...ground('07','ALLEY'),sourceAction:'sleep',action:'sleep'};
  assert.equal(roaming.sample([explicit],120001)[0],explicit);
});
test('ordinary ALLEY route reaches jump, held rest and descent using default eligibility',()=>{
  const lot=ground('04','LOT'), alley=ground('07','ALLEY');
  const motion=createSpatialMotion({getRoutes:neighborhoodRoutes,quiet:true,neighborhood:true});
  const perch=createSpatialPerch({quiet:true,neighborhood:true});
  const phases=new Set();
  let restStart,restEnd;
  for(let t=0;t<=10800000;t+=200){
    const roam=motion.sample([alley,lot].filter(c=>!perch.isActive(c.id)),t);
    const stage=perch.sample([roam.find(c=>c.id==='07')??alley,lot],t)[0];
    if(stage.perchPhase)phases.add(stage.perchPhase);
    if(stage.perchPhase==='rest')restStart??=t;
    else if(restStart!==undefined)restEnd??=t;
    assert.equal(stage.zone,'ALLEY');
  }
  for(const p of ['approach','jump-up','wall','groom-on-wall','rest','jump-down'])assert.ok(phases.has(p),p);
  assert.ok(restEnd-restStart>=179800);
  assert.ok(perch.sample([lot],10800200).every(c=>!c.perching));
});
function simulate(next,ids){
 const base=ids.map(([id,z])=>ground(id,z));
 const candidate=next?neighborhoodRoutes:stageOneRoutes;
 const motion=createSpatialMotion({getRoutes:candidate,quiet:true,neighborhood:next});
 const perch=createSpatialPerch({quiet:true,neighborhood:next});
 const shelter=createSpatialShelter({quiet:true});
 const waypoints=new Set(),rests=new Set(),distribution={};
 const totals={motorStarts:0,jumps:0,wallMs:0,restMs:0,rests:0,nearCarMs:0,lotMs:0,reverses:0};
 const heat=new Map(), last=new Map();
 const delta=300, total=86400000;
 for(let ms=0;ms<=total;ms+=delta){
   const parkedIds=new Set(base.filter(c=>perch.isActive(c.id)||shelter.isActive(c.id)).map(c=>c.id));
   const roam=new Map(motion.sample(base.filter(c=>!parkedIds.has(c.id)),ms,{parkedIds}).map(c=>[c.id,c]));
   const local=base.map(c=>roam.get(c.id)??c);
   const resolved=perch.sample(shelter.sample(local,ms),ms);
   for(const cat of resolved){
     const {x,y,id,zone,airborne,onWall,perchPhase,shelterPhase}=cat;
     const bin=zone==='ALLEY'?(y<.69?'far':y>.84?'near':'middle'):'lot';
     distribution[bin]=(distribution[bin]??0)+delta;
     const p=last.get(id)??{x,y};
     const walk=cat.action==='walk',rest=['sit','lie','loaf','sleep'].includes(cat.rhythmPhase??cat.action)||cat.concealed;
     if(walk&&!p.walk)totals.motorStarts++;
     if(airborne&&!p.airborne)totals.jumps++;
     if(onWall)totals.wallMs+=delta;
     if(zone==='LOT'){
       totals.lotMs+=delta;
       if(x>=.43&&x<=.476&&y>=.644&&y<=.685)totals.nearCarMs+=delta;
     }
     if(rest){p.still=(p.still??0)+delta;rests.add(keys(x,y));}
     if((!rest||ms===total)&&p.still){totals.rests++;totals.restMs+=p.still;p.still=0;}
     if(p.x===x&&p.y===y)waypoints.add(keys(x,y));
     const ax=x-p.x,ay=y-p.y,d=Math.hypot(ax,ay);
     if(d>.00075){
       if(p.v&&p.v[0]*ax/d+p.v[1]*ay/d<-.94)totals.reverses++;
       p.v=[ax/d,ay/d];
     }
     last.set(id,{...p,x,y,walk,airborne});
     if(!cat.concealed && !airborne){
       const key=[Math.floor(x*55),Math.floor((y-(onWall?cat.liftPx/941:0))*31)].join(',');
       heat.set(key,(heat.get(key)??0)+delta);
     }
   }
 }
 const available=new Set(base.flatMap(c=>(next?candidate(c):candidate(c).slice(0,2)).flat().map(q=>keys(q.x,q.y))));
 if(base.some(c=>c.zone==='ALLEY'))for(const q of [...stageThreeGeometry.approach,...stageThreeGeometry.shelf])available.add(keys(q.x,q.y));
 if(base.some(c=>c.zone==='LOT'))for(const q of stageTwoShelterPath)available.add(keys(q.x,q.y));
 return {available:available.size,used:waypoints.size,rests:rests.size,nearCarPercent:Math.round(100*totals.nearCarMs/totals.lotMs),
   distributionHours:Object.fromEntries(Object.entries(distribution).map(([k,v])=>[k,Math.round(v/36000)/100])),
   jumps:totals.jumps,wallMin:Math.round(totals.wallMs/60000),starts:totals.motorStarts,
   avgRestSec:Math.round(totals.restMs/totals.rests/1000),reverses:totals.reverses,heat:Object.fromEntries(heat)};
}
test('24 virtual hours: same public positions, no manufactured zones, wider utilization',()=>{
 // Three same-condition pairs span individual preferences, not a claim of continuous live observation.
 const pairs=[['02','07'],['04','09'],['05','08']];
 for(const [lot,alley] of pairs){
  const ids=[[lot,'LOT'],[alley,'ALLEY']];
  const before=simulate(false,ids),after=simulate(true,ids);
  console.log(JSON.stringify({ids,before,after}));
  assert.ok(after.available>before.available);
  assert.ok(after.used>before.used);
  assert.ok((after.distributionHours.near??0)+(after.distributionHours.far??0)>0);
  assert.ok(after.avgRestSec>=before.avgRestSec*.72);
  assert.ok(after.starts<=before.starts*1.28);
  assert.ok(after.jumps>0);
 }
});
