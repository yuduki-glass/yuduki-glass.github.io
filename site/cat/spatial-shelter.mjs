// A bounded cosmetic vignette on the surveyed ground by the front bumper.
// The confirmed LOT record remains untouched, even when art is occluded.
const WIDTH=1672, HEIGHT=941, TAU=2*Math.PI;
const clamp=(value,lo,hi)=>Math.max(lo,Math.min(value,hi));
const distance=(a,b)=>Math.hypot((a.x-b.x)*WIDTH,(a.y-b.y)*HEIGHT);
const key=cat=>cat?.id == null ? null : String(cat.id);
const anchor=Object.freeze({x:.450,y:.665});
const maxDuration=12000;
const minCooldown=90000;
const node=([x,y])=>Object.freeze({x,y});

export const stageTwoShelterPath=Object.freeze([
  [.450,.665],[.455,.660],[.459,.653],[.459,.646],
].map(node));

function hash(id) {
  let h=2166136261;
  for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);
  return h>>>0;
}

function defaultCadence({id,ageMs,sinceEndMs,rain}) {
  const seed=hash(id), maxJitter=seed%52000;
  // Rain affects only timing of a browser vignette. No sensor or state write.
  const initial=(82000+maxJitter)*(1-.64*rain);
  const period=158000+seed%70000;
  return ageMs>=initial && sinceEndMs>=period;
}

function ageEnough(time,clock,rain){
  return time-clock.seenAt >= (420000-240000*rain) &&
    time-clock.endedAt >= (1500000-420000*rain);
}

function program(cat,rain,quiet) {
  const stages=[], seed=hash(key(cat)), direction=cat.facing===1?1:-1;
  let t=0, facing=direction, cycle=Number.isFinite(cat.gaitPhase)?cat.gaitPhase:0;
  const add=(ms,data)=>{
    stages.push({...data,start:t,end:t+ms,facing,cycle});
    t+=ms;
  };
  const steps=(route,phase)=>{
    for(let i=1;i<route.length;i++){
      const a=route[i-1],b=route[i],d=distance(a,b);
      if(Math.abs(b.x-a.x)>.002)facing=Math.sign(b.x-a.x);
      const cycles=d/31;
      add(clamp(d/(16+seed%4)*1000,385,950),{a,b,phase,cycles,action:'crawl'});
      cycle+=cycles;
    }
  };
  add(110,{a:cat,phase:'settle',action:cat.action??'still',prior:cat});
  steps(stageTwoShelterPath,'ingress');
  const dwell=quiet ? 300000+seed%720000+rain*720000 : clamp(3100+(seed%1810)+rain*1900,3000,7000);
  add(dwell,{a:stageTwoShelterPath.at(-1),phase:'shelter',action:'crawl'});
  steps([...stageTwoShelterPath].reverse(),'egress');
  facing=direction;
  add(155,{a:anchor,phase:'settle-after',action:'still'});
  add(1500,{a:anchor,phase:'stretch-after',action:'stretch'});
  return t<=(quiet ? 1820000 : maxDuration)?{stages,duration:t}:null;
}

function evaluate(episode,age,cat) {
  const part=episode.stages.find(stage=>age<stage.end);
  if(!part)return {...cat,...anchor,action:'still',spatial:true,sheltering:false,
    shelterCompleted:true,shelterPhase:'complete',concealed:false,
    gaitPhase:0,pace:0,bob:0};
  const u=clamp((age-part.start)/(part.end-part.start),0,1), progress=u*u*(3-2*u);
  const {a,b}=part, pace=b?4*u*(1-u):0;
  const gaitPhase=(part.cycle+(part.cycles??0)*progress)%1;
  const occluded=part.phase==='ingress'||part.phase==='shelter'||part.phase==='egress';
  return {...cat,
    x:b?a.x+(b.x-a.x)*progress:a.x,y:b?a.y+(b.y-a.y)*progress:a.y,
    action:part.action,facing:part.facing,spatial:true,sheltering:true,
    shelterPhase:part.phase,gaitPhase,pace,
    bob:part.prior?part.prior.bob??0:Math.abs(Math.sin(gaitPhase*TAU))*pace*.42,
    // The renderer may hide only this deliberately occluded stationary pose.
    concealed:part.phase==='shelter',
    ...(occluded?{occlusion:'under-car',exposureScale:.84}:{}),
  };
}

const qualifies=cat=>cat.layer==='street'&&!cat.lockPosition&&!cat.traveling&&!cat.perching &&
  (cat.sourceAction??(cat.spatial?'still':cat.action??'still'))==='still';

export function createSpatialShelter({mayStart=defaultCadence,quiet=false}={}) {
  const clocks=new Map();
  let active=null,time=0;
  return {
    clear(){active=null;clocks.clear();},
    isActive(id){return active?.id===String(id);},
    sample(cats,nowMs,{reducedMotion=false,blockedIds,rain=0}={}){
      if(Number.isFinite(nowMs))time=Math.max(time,nowMs);
      if(reducedMotion){active=null;clocks.clear();return cats;}
      const wet=Number.isFinite(rain)?clamp(rain,0,1):0;
      const lot=cats.filter(cat=>cat.zone==='LOT');
      const eligible=lot.length===1&&qualifies(lot[0])?lot[0]:null;
      const id=key(eligible);
      const blocked=!id||blockedIds?.has?.(id)===true||blockedIds?.has?.(eligible?.id)===true;
      const present=new Set(cats.map(key));
      for(const k of clocks.keys()) if(!present.has(k))clocks.delete(k);
      if(active&&(blocked||active.id!==id)){
        const clock=clocks.get(active.id);if(clock)clock.endedAt=time;
        active=null;
      }
      if(blocked)return cats;
      if(!clocks.has(id))clocks.set(id,{seenAt:time,endedAt:-Infinity});
      const clock=clocks.get(id);
      const sinceEndMs=time-clock.endedAt;
      if(!active&&distance(eligible,anchor)<.06&&sinceEndMs>=minCooldown &&
          !['sleep','lie'].includes(eligible.action) &&
          (!quiet || ((!eligible.rhythmPhase || eligible.rhythmPhase==='look') &&
            ageEnough(time,clock,wet))) &&
          mayStart({id,cat:eligible,nowMs:time,ageMs:time-clock.seenAt,sinceEndMs,rain:wet})){
        const episode=program(eligible,wet,quiet);
        if(episode)active={id,...episode,startMs:time};else clock.endedAt=time;
      }
      if(!active)return cats;
      const age=time-active.startMs, rendered=evaluate(active,age,eligible);
      if(age>=active.duration){clock.endedAt=time;active=null;}
      return cats.map(cat=>key(cat)===id?rendered:cat);
    },
  };
}
