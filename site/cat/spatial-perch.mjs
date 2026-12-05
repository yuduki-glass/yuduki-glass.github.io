// Cosmetic wall vignette. Foot projection (x,y) is for grounding and shadows;
// liftPx changes only the drawn body elevation, not the confirmed feed region.
const WIDTH = 1672, HEIGHT = 941;
const TAU = 2*Math.PI;
const MAX_DURATION = 43000;
const MIN_COOLDOWN = 90000;
const ARC_HEIGHT = 62;
const FLIGHT_MS = 715;
const ANCHOR = Object.freeze({x:.57,y:.76,liftPx:0});
const clamp = (v,lo,hi) => Math.max(lo,Math.min(v,hi));
const dist = (a,b) => Math.hypot((a.x-b.x)*WIDTH,(a.y-b.y)*HEIGHT);
const anchorMatch = cat => dist(cat,ANCHOR) < .2;
const catKey = cat => cat.id == null ? null : String(cat.id);
const nodes = rows => Object.freeze(rows.map(([x,y,liftPx=0])=>Object.freeze({x,y,liftPx})));

// Foot path and two cap pins measured against the fixed production art plate.
// The two cap points are render coordinates, not geodata or social boundaries.
const approach = nodes([
  [.570,.760],[.483,.789],[.3955,.833],[.3477,.876],
  [.3258,.878],[.307,.868],[.2952,.8595],
]);
const groundY = approach.at(-1).y;
const cap = [[.2639,.8025],[.2827,.7886]];
const shelf = nodes(cap.map(([x,drawY])=>[x,groundY,(groundY-drawY)*HEIGHT]));
export const stageThreeGeometry = Object.freeze({
  approach,shelf,returnPath:Object.freeze([...approach].reverse()),
});

function stableHash(id) {
  let h=2166136261;
  for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);
  return h>>>0;
}

function defaultCadence({id,ageMs,sinceEndMs,visits=0}) {
  const seed=stableHash(id);
  const interval=stableHash(id+':'+visits);
  return ageMs>=67000+seed%55000 && sinceEndMs>=185000+interval%65000;
}

function safeGeometry(geometry) {
  const {approach,shelf,returnPath}=geometry??{};
  const valid = node => node && [node.x,node.y,node.liftPx].every(Number.isFinite) &&
    node.x>=0 && node.x<=1 && node.y>=0 && node.y<=1 && node.liftPx>=0 && node.liftPx<=110;
  if (![approach,shelf,returnPath].every(path => Array.isArray(path) && path.length>=2 &&
          path.length<=8 && path.every(valid))) return null;
  if (!anchorMatch(approach[0]) || !anchorMatch(returnPath.at(-1)) ||
      [...approach,...returnPath].some(n=>n.liftPx!==0) || shelf.some(n=>n.liftPx<16)) return null;
  return {approach,shelf,returnPath};
}

function createProgram(cat, geometry, quiet) {
  const speed=33+stableHash(String(cat.id))%12;
  const stages=[];
  let time=0, cycle=Number.isFinite(cat.gaitPhase)?cat.gaitPhase:0;
  let facing=cat.facing===1?1:-1;
  const {approach,shelf,returnPath}=geometry;
  const add = (ms,data) => {
    stages.push({start:time,end:time+ms,facing,cycle,...data});
    time+=ms;
  };
  const face = (a,b) => {
    const dx=b.x-a.x;
    if(Math.abs(dx)>.0025)facing=Math.sign(dx);
  };
  const walk = (path,phase,supported=false) => {
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],d=dist(a,b);
      if(d<.035 && Math.abs(a.liftPx-b.liftPx)<.04)continue;
      face(a,b);
      const scale=.52+.55*clamp(((a.y+b.y)/2-.59)/.29,0,1);
      const ms=clamp(d/(speed*(.64+.42*scale)*(supported ? .64 : 1))*1000,390,4800);
      const cycles=d/(49*scale);
      add(ms,{a,b,phase,action:'walk',cycles,supported});cycle+=cycles;
    }
  };
  const launch=approach.at(-1), wallIn=shelf[0], wallOut=shelf.at(-1), land=returnPath[0];
  const pose={x:cat.x,y:cat.y,liftPx:0};
  add(110,{a:pose,phase:'settle',action:cat.action??'still',prior:cat});
  walk([pose,...approach.slice(1)],'approach');
  face(launch,wallIn);
  add(430,{a:launch,phase:'crouch',action:'crawl'});
  add(FLIGHT_MS,{a:launch,b:wallIn,phase:'jump-up',action:'jump',arc:ARC_HEIGHT});
  add(340,{a:wallIn,phase:'land-on-wall',action:'land',supported:true});
  walk(shelf,'wall',true);
  add(1300,{a:wallOut,phase:'settle-on-wall',action:'sit',supported:true});
  add(quiet ? 30000+stableHash(String(cat.id))%65000 : 2600,{a:wallOut,phase:'groom-on-wall',action:'groom',supported:true});
  add(quiet ? 180000+stableHash(String(cat.id))%1020000 : 2700,{a:wallOut,phase:'rest',action:'sit',supported:true});
  walk([...shelf].reverse(),'wall-return',true);
  face(wallIn,land);
  add(350,{a:wallIn,phase:'crouch-on-wall',action:'crawl',supported:true});
  add(FLIGHT_MS,{a:wallIn,b:land,phase:'jump-down',action:'jump',arc:ARC_HEIGHT});
  add(335,{a:land,phase:'land-on-street',action:'land'});
  walk(returnPath,'return');
  return time<=(quiet ? 1350000 : MAX_DURATION)?{stages,duration:time}:null;
}

function evaluate(actor,ageMs,cat) {
  const part=actor.stages.find(stage=>ageMs<stage.end);
  if(!part)return {...cat,...ANCHOR,action:'still',spatial:true,perching:false,
    perchCompleted:true,perchPhase:'completed',gaitPhase:0,pace:0,bob:0,
    airborne:false,onWall:false,supported:false,shadowLiftPx:0,shadowScale:1,
  };
  const {a,b}=part;
  const t=clamp((ageMs-part.start)/(part.end-part.start),0,1);
  const s=t*t*(3-2*t);
  const airborne=Number.isFinite(part.arc);
  const x=b?a.x+(b.x-a.x)*s:a.x, y=b?a.y+(b.y-a.y)*s:a.y;
  const liftPx = airborne ? a.liftPx+(b.liftPx-a.liftPx)*t+4*part.arc*t*(1-t) :
    b ? a.liftPx+(b.liftPx-a.liftPx)*s : a.liftPx;
  const onWall=Boolean(part.supported);
  const pace=b&&!airborne?4*t*(1-t):0;
  const gaitPhase=(part.cycle+(part.cycles??0)*s)%1;
  const bob=part.prior?part.prior.bob??0:
    part.action==='walk'?Math.abs(Math.sin(gaitPhase*TAU))*pace:0;
  return {...cat,x,y,liftPx,action:part.action,facing:part.facing,bob,gaitPhase,pace,
    spatial:true,perching:true,perchPhase:part.phase,perchProgress:t,airborne,onWall,supported:onWall,
    shadowLiftPx:onWall?liftPx:0,
    shadowScale:onWall ? .62 : airborne ? clamp(1-liftPx/118,.23,1):1,
    occlusion:airborne||onWall?'wall-perch':'wall-approach',
  };
}

const qualifies = cat => cat.zone==='ALLEY' && cat.layer==='street' &&
  !cat.lockPosition && !cat.traveling && !cat.sheltering && !cat.concealed &&
  (cat.sourceAction??(cat.spatial?'still':cat.action??'still'))==='still';

export function createSpatialPerch({geometry = stageThreeGeometry, mayStart = defaultCadence, quiet = false, neighborhood = false} = {}) {
  const route=safeGeometry(geometry), timers=new Map();
  let active=null, time=0;
  return {
    clear(){active=null;timers.clear();},
    isActive(id){return active?.id===String(id);},
    sample(cats, nowMs, {reducedMotion=false,hidden=false,blockedIds,stateAt=null}={}){
      if(Number.isFinite(nowMs))time=Math.max(time,nowMs);
      if(reducedMotion || hidden || !route){active=null;timers.clear();return cats;}
      const alley=cats.filter(cat=>cat.zone==='ALLEY');
      const eligible=alley.length===1 && qualifies(alley[0]) ? alley[0]:null;
      const id=eligible&&catKey(eligible);
      const blocked= !id || blockedIds?.has?.(id)===true || blockedIds?.has?.(eligible?.id)===true;
      const present=new Set(cats.map(catKey));
      for(const k of timers.keys()) if(!present.has(k))timers.delete(k);
      if(active&&(blocked||active.id!==id)){
        const t=timers.get(active.id);
        if(t)t.endedAt=time;
        active=null;
      }
      if(blocked)return cats;
      if(!timers.has(id))timers.set(id,{seenAt:time,endedAt:-Infinity,visits:0});
      const clock=timers.get(id);
      const sinceEndMs=time-clock.endedAt;
      if(!active && anchorMatch(eligible) && !['sleep','lie'].includes(eligible.action) && sinceEndMs>=MIN_COOLDOWN &&
          (!neighborhood || !eligible.walking && eligible.rhythmPhase==='look') &&
          (!quiet || ((!eligible.rhythmPhase || eligible.rhythmPhase==='look') &&
            time-clock.seenAt>=480000 && sinceEndMs>=1800000)) &&
          mayStart({id,cat:eligible,nowMs:time,ageMs:time-clock.seenAt,
            sinceEndMs,stateAt})){
        const program=createProgram(eligible,route,quiet);
        if(program){active={id,...program,startMs:time};clock.visits++;}else clock.endedAt=time;
      }
      if(!active)return cats;
      const age=time-active.startMs;
      const updated=evaluate(active,age,eligible);
      if(age>=active.duration){clock.endedAt=time;active=null;}
      return cats.map(cat=>catKey(cat)===id?updated:cat);
    },
  };
}
