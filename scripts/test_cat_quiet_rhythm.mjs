import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatMotion} from '../site/cat/cat-motion.js';
import {createSpatialMotion} from '../site/cat/spatial-motion.mjs';
import {createSpatialLife} from '../site/cat/spatial-life.mjs';
import {createSpatialShelter} from '../site/cat/spatial-shelter.mjs';
import {createSpatialPerch} from '../site/cat/spatial-perch.mjs';
import {createCrowdMotion} from '../site/cat/spatial-crowd.mjs';
import {layoutVisibleCats} from '../site/cat/cat-layout.js';

const make=(id,zone='LOT')=>({id,sprite:Number(id)-1,zone,layer:'street',sourceAction:'still',
 action:'still',x:zone==='LOT'?.45:.57,y:zone==='LOT'?.665:.76,facing:-1});
const restCat=make('03');

test('settled cats do not take an opening lap or restart a compatible new snapshot',()=>{
 const motion=createSpatialMotion({quiet:true});
 const life=createSpatialLife({quiet:true});
 for(let t=0;t<=20*60e3;t+=1000){
   const cat={...restCat,stateAt:t>=5*60e3?'next':'first'};
   const out=life.sample(motion.sample([cat],t),t)[0];
   if(t<15*60e3){
     assert.equal(out.lifePhase,'sleep');assert.equal(out.x,restCat.x);assert.equal(out.y,restCat.y);
   }
 }
 let fresh={...restCat,zone:'ALLEY',x:.57,y:.76,sourceAction:'sit',action:'sit'};
 assert.deepEqual(life.sample(motion.sample([fresh],1201000),1201000)[0],fresh);
 assert.equal(life.trackedCount(),0);
});

test('confirmed behavior takes priority and fallback does not walk in place',()=>{
 const basic=createCatMotion({quiet:true});
 for(let t=1;t<180000;t+=1000){
   const cats=basic.sample([make('02'),{...make('03'),sourceAction:'groom'}],'same',t);
   assert.equal(cats[0].action,'still');assert.equal(cats[1].action,'groom');
 }
});

test('shelter and ledge use long single-person holds and yield immediately to a new confirmed area',()=>{
 const lot=createSpatialShelter({quiet:true,mayStart:()=>true});
 const alley=createSpatialPerch({quiet:true,mayStart:()=>true});
 const lamp=make('02','ALLEY');
 let shelterStart, shelterEnd, wallStart, wallEnd;
 for(let t=0;t<=45*60e3;t+=250){
   const s=lot.sample([make('02')],t,{rain:.8})[0];
   const p=alley.sample([lamp],t)[0];
   if(s.shelterPhase==='shelter')shelterStart??=t;
   else if(shelterStart!==undefined)shelterEnd??=t;
   if(p.perchPhase==='rest')wallStart??=t;
   else if(wallStart!==undefined)wallEnd??=t;
 }
 assert.ok(shelterStart>=180000&&shelterEnd-shelterStart>=300000);
 assert.ok(wallStart>=480000&&wallEnd-wallStart>=180000);
 assert.deepEqual(lot.sample([lamp],45*60e3+1),[lamp]);
 assert.deepEqual(alley.sample([make('02')],45*60e3+1),[make('02')]);
});

function compare(spec,{rain,night,quiet}){
 const base=layoutVisibleCats(spec).cats;
 const motion=createSpatialMotion({quiet}),body=createCatMotion({quiet});
 const shelter=createSpatialShelter({quiet}),perch=createSpatialPerch({quiet});
 const life=createSpatialLife({quiet});
 const crowd=createCrowdMotion({quiet,mayStart:id=>life.mayMove(id)});
 const counts={walks:0,dist:0,switches:0,jumps:0,reversals:0,active:0,total:0,
   longestRest:0,rests:0,restTotal:0};
 const prev=new Map();
 const step=80, end=7200000;
 for(let now=0;now<=end;now+=step){
   const paths=new Map(motion.sample(base.filter(c=>!shelter.isActive(c.id)&&!perch.isActive(c.id)),now,{rain,night}).map(c=>[c.id,c]));
   const local=body.sample(base,Math.floor(now/3600000),now).map(c=>{
     const path=paths.get(c.id);
     if(path?.spatial)return {...c,...path};
     return c.lockPosition&&c.action==='walk'&&c.sourceAction!=='walk'?{...c,action:'still',bob:0,pace:0}:c;
   });
   const a=shelter.sample(local,now,{rain});
   const blockedIds=new Set(a.filter(c=>c.sheltering||c.shelterCompleted).map(c=>c.id));
   const b=perch.sample(a,now,{blockedIds});
   for(const c of b)if(c.perching||c.perchCompleted)blockedIds.add(c.id);
   const d=crowd.sample(b,now,{baseCats:base,blockedIds});
   for(const c of d)if(c.crowdMoving)blockedIds.add(c.id);
   const cats=life.sample(d,now,{rain,night,blockedIds});
   for(const c of cats){
     const phase=c.lifePhase??c.rhythmPhase??c.action;
     const walking=['walk','trot'].includes(c.action);
     const quietRest=['sit','low-rest','loaf','lie','curl','sleep','side-roll'].includes(phase)||c.concealed;
     const active=!quietRest && (walking||c.airborne||['crawl','look','sniff','groom','forepaw-lick','face-wash','stretch','wake-stretch','yawn','wake-yawn','lick'].includes(phase));
     const x=c.x*1672,y=c.y*941;
     const p=prev.get(c.id)??{x,y,phase,quietRest,walking:false,airborne:false};
     const dx=x-p.x,dy=y-p.y,dist=Math.hypot(dx,dy);
     if(walking){p.walkMs=(p.walkMs??0)+step; if(p.walkMs>=640&&!p.inBout){counts.walks++;p.inBout=true;} p.noWalk=0;}
     else {p.walkMs=0;p.noWalk=(p.noWalk??0)+step;if(p.noWalk>=1000)p.inBout=false;}
     if(c.airborne&&!p.airborne)counts.jumps++;
     if(p.candidate!==phase){p.candidate=phase;p.phaseMs=0;}
     p.phaseMs+=step;
     if(p.phaseMs>=640&&p.lastStable!==phase){if(p.lastStable!==undefined)counts.switches++;p.lastStable=phase;}
     if(active)counts.active+=step;
     if(quietRest)p.rest=(p.rest??0)+step;
     if((!quietRest||now===end)&&p.rest){
       counts.rests++;counts.restTotal+=p.rest;counts.longestRest=Math.max(counts.longestRest,p.rest);p.rest=0;
     }
     counts.total+=step;counts.dist+=dist;
     if(dist>.35){
       const vx=dx/dist,vy=dy/dist;
       if(p.v && p.v[0]*vx+p.v[1]*vy<-.88)counts.reversals++;
       p.v=[vx,vy];
     }
     prev.set(c.id,{...p,x,y,phase,walking,airborne:c.airborne});
   }
 }
 return {walksPerHour:counts.walks/2,scenePxPerHour:Math.round(counts.dist/2),switchesPerHour:counts.switches/2,
   avgRestS:Math.round(counts.restTotal/counts.rests/1000),longestRestS:Math.round(counts.longestRest/1000),
   activePct:Math.round(1000*counts.active/counts.total)/10,
   jumpsPerHour:counts.jumps/2,reversalsPerHour:counts.reversals/2};
}

test('two virtual hours each: same IDs, desktop/day, night and rain fixtures',()=>{
 for(const [name,cats,rain,night] of [
   ['day',[make('02'),make('04'),make('07','ALLEY')],0,false],
   ['night',[make('03'),make('07','ALLEY'),make('09','ALLEY')],0,true],
   ['rain',[make('02'),make('07','ALLEY')],.9,false],
 ]){
   const before=compare(cats,{rain,night,quiet:false});
   const after=compare(cats,{rain,night,quiet:true});
   console.log(JSON.stringify({name,before,after}));
   assert.ok(after.walksPerHour<before.walksPerHour*.50);
   assert.ok(after.scenePxPerHour<before.scenePxPerHour*.50);
   assert.ok(after.switchesPerHour<before.switchesPerHour*.50);
   assert.ok(after.avgRestS>before.avgRestS*3);
   assert.ok(after.longestRestS>=300);
   assert.ok(after.activePct<before.activePct && after.activePct<25);
   assert.ok(after.jumpsPerHour<=before.jumpsPerHour);
   assert.ok(after.reversalsPerHour<=before.reversalsPerHour);
 }
});
