import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeatedLife,mayMoveWhileSeated} from '../site/cat/seated-life.mjs';
const ids=Array.from({length:10},(_,i)=>String(i+1).padStart(2,'0'));
const basic={id:'02',direction:'left',eligible:true,night:false,rain:0,x:12.3,y:10};
const lookup=v=>({...v,exact:true});
const supports=()=>true;
test('sitting matrix: no gesture during departure, shelter, travel, jump/landing, under-car or perched',()=>{
 const cat={},req={action:'sit',direction:'left'},sprite={exact:true,action:'sit',direction:'left'};
 assert.equal(mayMoveWhileSeated(cat,req,sprite),true);
 for(const reason of ['departure','concealed','occlusion','onWall','airborne','perching','sheltering','traveling','crowdMoving']){
  assert.equal(mayMoveWhileSeated({[reason]:true},req,sprite),false);
 }
 for(const action of ['walk','jump','land','settle','groom','look','sleep','loaf']){
  assert.equal(mayMoveWhileSeated(cat,{...req,action},sprite),false);
 }
 assert.equal(mayMoveWhileSeated(cat,req,sprite,{paused:true}),false);
 assert.equal(mayMoveWhileSeated(cat,req,sprite,{rain:.6}),false);
 assert.equal(mayMoveWhileSeated(cat,req,{...sprite,exact:false}),false);
 assert.equal(mayMoveWhileSeated(cat,req,{...sprite,direction:'right'}),false);
 assert.equal(mayMoveWhileSeated(cat,{...req,held:true},sprite),false);
});
test('ten seats for four hours: sparse, unsynchronized, full non-looping clips, stable geometry',()=>{
 for(const [night,rain] of [[false,0],[true,0],[false,.29]]){
  const life=createSeatedLife({supports}),seen=new Map(ids.map(id=>[id,[]]));
  let concurrent=0,track=new Map(),frames=0;
  for(let t=0;t<4*3600e3;t+=40){
   concurrent=0;
   for (const id of ids){
    const sample=life.sample({...basic,id,t,night,rain},lookup);
    if(!sample){
     if(track.has(id)){
      assert.equal(track.get(id),6);
      track.delete(id);
     }
     continue;
    }
    const {frame}=sample;
    if(!track.has(id)){
     assert.equal(frame,0);
     const prev=seen.get(id).at(-1);
     if(prev!==undefined)assert.ok(t-prev>90000);
     seen.get(id).push(t);
    } else {
     assert.ok(frame>=track.get(id)&&frame<=track.get(id)+1);
    }
    track.set(id,frame);
    frames++;
    concurrent++;
   }
   assert.ok(concurrent<=1);
  }
  assert.ok(frames<(4*3600e3/40)*.15);
  for (const record of seen.values())assert.ok(record.length>=20&&record.length<=145);
  assert.equal(new Set([...seen.values()].map(v=>v[0])).size,10);
 }
});
test('asset failure never starts mid-motion, following loads start neutral',()=>{
 const life=createSeatedLife({supports});
 for(let t=0;t<310000;t+=100){
  const f=life.sample({...basic,t},v=>({...v,exact:false}));
  assert.equal(f,null);
 }
 const captured=[];
 for(let t=310000;t<620000;t+=100){
  const f=life.sample({...basic,t},lookup);
  if(f)captured.push(f.frame);
 }
 assert.equal(captured[0],0);
 assert.ok(captured.includes(6));
});
test('changes of direction, drift, disappearance, clear cannot carry a twitch into another seat',()=>{
 for(const cut of ['direction','position','depart','prune','clear']){
  const life=createSeatedLife({supports});let t=0;
  for(;t<190000;t+=40){
   const f=life.sample({...basic,t},lookup);if(f?.frame===2)break;
  }
  assert.ok(t<190000);
  const current={...basic,t:t+40};
  if(cut==='direction')current.direction='front';
  if(cut==='position')current.y+=.8;
  if(cut==='depart')current.eligible=false;
  if(cut==='prune')life.prune(new Set());
  if(cut==='clear')life.clear();
  assert.equal(life.sample(current,lookup),null);
 }
});
test('individuals without art do not request that asset',()=>{
 const life=createSeatedLife({supports:(id,direction,action)=>id==='02'&&direction==='left'&&action==='tailnotice'});
 for(let t=0;t<=330000;t+=120){
  assert.equal(life.sample({...basic,id:'01',t},()=>assert.fail('unsupported cat')),null);
  assert.equal(life.sample({...basic,direction:'right',t},()=>assert.fail('unsupported direction')),null);
 }
});
