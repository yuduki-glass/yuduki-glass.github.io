import assert from 'node:assert/strict';
import { createBodyFacing } from '../site/cat/body-facing.mjs';

const cat = (id,x=.4,y=.7,action='still')=>({id,x,y,action,facing:-1,sprite:Number(id)-1});
const cats=Array.from({length:10},(_,i)=>cat(String(i+1).padStart(2,'0')));
const controller=createBodyFacing();
let initial=controller.sample(cats,0);
assert.ok(new Set(initial.map(p=>p.bodyDirection)).size>=5,'independent initial directions');
assert.deepEqual(controller.sample(cats.map(x=>({...x,facing:1})),300000).map(x=>x.bodyDirection),
 initial.map(x=>x.bodyDirection),'unchanged appearance across same-position feed refresh with new facing label');
assert.ok(cats.every(x=>x.bodyDirection===undefined),'visual state does not mutate feed');
assert.deepEqual(createBodyFacing().sample(cats,150).map(x=>x.bodyDirection),initial.map(x=>x.bodyDirection),'stable initial headings across reloads');
for(const [dx,dy,want] of [[1,0,'right'],[1,1.5,'front-right'],[0,1,'front'],[-1,1.5,'front-left'],[-1,0,'left'],
 [-1,-1.5,'back-left'],[0,-1,'back'],[1,-1.5,'back-right']]){
 const q=createBodyFacing();
 const a0=q.sample([cat('01')],0)[0];
 let p=a0;
 const snapshots=[];
 for(let i=1;i<=28;i++){
   p=q.sample([cat('01',.4+dx*i*.0004,.7+dy*i*.0004,'walk')],i*48)[0];
   snapshots.push(p.bodyHeading);
 }
 assert.equal(p.bodyDirection,want);
 const fixed=[p.x,p.y];
 const stopped=q.sample([cat('01',...fixed)],1400)[0];
 const grooming=q.sample([cat('01',...fixed,'groom')],1500)[0];
 assert.equal(stopped.bodyDirection,want);
 assert.equal(grooming.bodyDirection,want);
 const glimpses=new Set();
 for(let i=0;i<100;i++){
   const look=q.sample([cat('01',...fixed,'look')],1600+i*50)[0];
   assert.equal(look.bodyDirection,want);
   glimpses.add(look.glance);
 }
 assert.ok(glimpses.has(1)||glimpses.has(-1));
 const circular=(a,b)=>Math.min(Math.abs(a-b),2*Math.PI-Math.abs(a-b));
 assert.ok(snapshots.every((v,i)=>circular(v,i?snapshots[i-1]:a0.bodyHeading)<.36),'one frame cannot flip abruptly');
}
const paused=createBodyFacing();
const before=paused.sample([cat('03')],0)[0];
const after=paused.sample([cat('03',.5,.75,'jump')],32,{reducedMotion:true})[0];
assert.equal(before.bodyDirection,after.bodyDirection);
assert.equal(after.glance,0);
const airborne=createBodyFacing();
let final=airborne.sample([cat('08')],0)[0];
for(let i=1;i<=20;i++)final=airborne.sample([{...cat('08',.4,.7-i*.001,'jump'),liftPx:70}],i*40)[0];
assert.equal(final.bodyDirection,'back','follow landing direction, not lift pixel displacement');
console.log('body facing: eight travel octants, stable feed refresh/rest, head-only glance, projected jump, reduced motion');
