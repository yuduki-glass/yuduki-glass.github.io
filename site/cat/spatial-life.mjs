import { residentRhythm } from './resident-rhythm.mjs?v=35-quiet';
// Quiet, browser-only posture choreography for stationary observed cats.
// It does not alter the snapshot, location, route, or any observed behavior.
const TAU=2*Math.PI;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const free=new Set(['still','look','stand','sit','sleep','lie','groom']);
const PAUSE_MS=650;
const heldRest=new Set(['low-rest','loaf','lie','side-roll','curl','sleep']);
const identified=/^(?:0[1-9]|10)$/;
const idOf=cat=>{
  const source=cat?.id ?? (Number.isInteger(cat?.sprite)?String(cat.sprite+1).padStart(2,'0'):'');
  return identified.test(String(source))?String(source):null;
};

const ROUTINES=Object.freeze({
  observe: [
    ['stop',.9,2.1],['look',3.4,7.5],['sniff',1.2,3.1],['stand',2.7,7.2],
  ],
  wash: [
    ['sit',2,4.5],['forepaw-lick',1.7,3.5],['face-wash',2.7,5.1],
    ['groom',3.6,8.6],['look',1.7,4.7],['stand',2.4,4.8],
  ],
  stretch: [
    ['stop',.85,1.7],['yawn',1.4,2.5],['stretch',1.8,3.2],['stand',3.4,7.8],
  ],
  rest: [
    ['sit',2.6,6.8],['low-rest',9,23],['loaf',17,36],['lie',10,25],
    ['side-roll',1.5,3.0],['curl',9,28],['sleep',48,114],
    ['wake',1.9,3.4],['wake-yawn',1.4,2.5],['wake-stretch',1.7,3.1],
    ['rise',1.4,2.5],['look',1.4,2.8],['stand',4,9],
  ],
});

const frameByPhase=Object.freeze({
  stop:8,stand:8,look:8,sniff:11,sit:9,
  'forepaw-lick':12,'face-wash':12,groom:12,stretch:11,yawn:8,
  'low-rest':11,loaf:9,lie:10,'side-roll':10,curl:10,sleep:10,
  wake:10,'wake-yawn':9,'wake-stretch':11,rise:11,
});
export const lifePhases=Object.freeze(Object.keys(frameByPhase));

function seeded(id) {
  let value=2166136261;
  for(let i=0;i<id.length;i++)value=Math.imul(value^id.charCodeAt(i),16777619);
  return ()=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0;
    return value/4294967296;
  };
}

const QUIET_BOUNDS=Object.freeze({
  stop:[20,100],stand:[25,170],look:[5,30],sniff:[3,15],
  sit:[120,650],'forepaw-lick':[8,20],'face-wash':[12,35],groom:[30,160],
  'low-rest':[300,1200],loaf:[300,1700],lie:[300,2300],
  curl:[300,1100],sleep:[900,3450],
});

function plan(id, quiet, night, rain, natural){
  const roll=seeded(id), stages=[], style=natural&&quiet?residentRhythm(id,night,rain):null;
  let duration=0;
  const add=([phase,minimum,maximum])=>{
    const bounds=quiet && QUIET_BOUNDS[phase];
    if(bounds) [minimum,maximum]=bounds;
    const bias=quiet && phase==='sleep' ? Math.min(.99,roll()*.80+(night?.12:0)+rain*.06) : roll();
    const quietHold=heldRest.has(phase)||phase==='sit';
    const ms=(minimum+bias*(maximum-minimum))*1000*(quietHold?(style?.rest??1):1);
    stages.push({phase,start:duration,end:duration+ms,variant:roll()});duration+=ms;
  };
  if(quiet) {
    // Each resident starts settled; deterministic offsets stagger the first wake.
    const first=['sit','loaf','lie','sleep'][Number(id)%4];
    add([first,0,0]);
    if(first==='sleep')for(const row of ROUTINES.rest.slice(7,11)){
      if(style&&row[0]==='wake-yawn'&&roll()>style.yawn)continue;
      if(style&&row[0]==='wake-stretch'&&roll()>style.stretch)continue;
      add(row);
    }
  }
  for(let round=0;round<3;round++){
    const selection=['observe','wash','stretch'];
    for(let i=selection.length-1;i>0;i--){
      const j=Math.floor(roll()*(i+1));
      [selection[i],selection[j]]=[selection[j],selection[i]];
    }
    // Scatter the long bout among the other routines; neighbours must not
    // all settle from the same order even when the view opens together.
    selection.splice((Number(id)*3+round)%4,0,'rest');
    for(const key of selection){
      if(!style){ for(const row of ROUTINES[key])add(row); continue; }
      // No fixed triple of tricks at every stop. Return to quiet holds
      // rather than fill the absent gesture with a second movement.
      if(key==='wash'&&roll()>style.wash){add(['sit',120,650]);continue;}
      if(key==='stretch'&&roll()>style.stretch){add(['stand',25,170]);continue;}
      for(const row of ROUTINES[key]){
        if((row[0]==='look'&&roll()>style.look)||
          ((row[0]==='yawn'||row[0]==='wake-yawn')&&roll()>style.yawn)||
          (row[0]==='wake-stretch'&&roll()>style.stretch))continue;
        add(row);
      }
    }
  }
  const tempo=quiet ? 1 : .82+roll()*.36;
  return {stages,duration,tempo,entryPause:PAUSE_MS+roll()*610};
}

// Search is bounded by the small, immutable per-actor sequence.
function stageAt(stages,t){
  let lo=0,hi=stages.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(t<stages[mid].end)hi=mid;else lo=mid+1;
  }
  return stages[Math.min(lo,stages.length-1)];
}

function posture(cat,actor,rain,forced){
  const t=actor.age*actor.tempo%actor.duration;
  const stage=forced ?? stageAt(actor.stages,t);
  const u=forced ? clamp(cat.rhythmProgress,0,1) : clamp((t-stage.start)/(stage.end-stage.start),0,1);
  const sec=forced ? actor.age/1000 : (t-stage.start)/1000;
  const arc=Math.sin(Math.PI*u), sway=Math.sin(TAU*(sec*.34+stage.variant));
  const resting=heldRest.has(stage.phase);
  const respiration=.00028+stage.variant*.00011;
  const slowBreath=.80*Math.sin(TAU*(actor.age*respiration+stage.variant))+
     .20*Math.sin(TAU*(actor.age*(respiration*.54)+stage.variant*.4));
  const swish=Math.sin(TAU*(sec*.53+stage.variant));
  const stroke=((Math.sin(TAU*(sec*1.8+stage.variant))+1)/2)**2;
  const microGate=heldRest.has(stage.phase) ?
    Math.max(0,Math.sin(TAU*(sec/51+stage.variant)))*Math.max(0,Math.sin(TAU*(sec/83-stage.variant)))*3 : 1;
  const pulse=microGate*((Math.sin(TAU*(sec*(.48+.18*rain)+stage.variant*1.2))+1)/2)**12;
  let head=.007*sway, tail=(resting ? .009:.017)*swish, breath=(resting ? .010:.006)*slowBreath;
  let ear=pulse*(resting ? .003:.012+rain*.008);
  let bob=resting ? .26*slowBreath:.08*sway;
  let bodyScaleX=1,bodyScaleY=1,bodyRoll=0,pawLift=0,legTuck=0,jawOpen=0,tongue=0;
  let lifeFrame=frameByPhase[stage.phase];
  let action=stage.phase;
  switch(stage.phase){
    case 'stop':
      action='still';
      bodyScaleY=1-.04*arc;
      break;
    case 'look':
      head=(.037+.004*rain)*sway*arc;
      tail=.026*swish*arc;
      ear=.018*pulse;
      break;
    case 'sniff':
      head=-.032+.010*stroke;
      bodyScaleY=.97+.014*stroke;
      pawLift=.12*arc;
      break;
    case 'sit':
      bodyScaleY=.98+.026*arc;
      break;
    case 'forepaw-lick':
      head=.014+.024*stroke;
      bodyScaleY=.98-.018*stroke;
      pawLift=.25+.67*stroke*arc;
      tongue=stroke>.66 ? .74*(stroke-.66)/.34:0;
      break;
    case 'face-wash':
      head=.008+.052*stroke*arc;
      tail=.014*swish;
      pawLift=.22+.75*stroke*arc;
      tongue=.13*stroke;
      ear=.022*pulse;
      break;
    case 'groom':
      head=-.02+.046*stroke;
      bodyScaleY=.97+.028*stroke;
      tongue=.30*stroke;
      break;
    case 'stretch':
      bodyScaleX=1+.11*arc;
      bodyScaleY=1-.13*arc;
      head=-.02*arc;
      pawLift=.36*arc;
      break;
    case 'yawn':
      jawOpen=arc**3;
      bodyScaleX=1+.025*jawOpen;
      bodyScaleY=1+.026*jawOpen;
      head=.028*jawOpen;
      tongue=.44*jawOpen;
      break;
    case 'low-rest':
      // A low supported pose, not an actual sniffing event.
      action='still';
      bodyScaleY=.98-.11*clamp(u*6,0,1)+.006*slowBreath;
      head=-.007+.003*sway;
      legTuck=.34;
      break;
    case 'loaf':
      bodyScaleX=1.03;
      bodyScaleY=.97-.20*clamp(u*5,0,1)+.006*slowBreath;
      legTuck=.89;
      break;
    case 'lie':
      bodyScaleX=1.075;
      bodyScaleY=.955+.006*slowBreath;
      bodyRoll=(stage.variant<.5?-.026:.026)*arc;
      legTuck=.48;
      break;
    case 'side-roll':
      action='lie';
      // This is a small weight shift on the side pose, not a full flip.
      bodyScaleX=1.060-.052*u;
      bodyScaleY=.955-.024*u;
      bodyRoll=(stage.variant<.5?-1:1)*.083*arc;
      legTuck=.48+.38*u;
      break;
    case 'curl':
      action='lie';
      bodyScaleX=1-.065*clamp(u*4,0,1);
      bodyScaleY=.922+.005*slowBreath;
      tail=.006*swish;
      legTuck=.94;
      break;
    case 'sleep':
      bodyScaleX=.945;
      bodyScaleY=.92+.012*slowBreath;
      head=.0025*sway;
      tail=.0035*swish;
      legTuck=.84;
      break;
    case 'wake':
      action=u<.58?'lie':'sit';
      lifeFrame=u<.58?10:9;
      bodyScaleX=.945+.055*u;
      bodyScaleY=.92+.077*u;
      legTuck=.84*(1-u);
      head=.018*arc;
      ear=.024*pulse*arc;
      break;
    case 'wake-yawn':
      action='yawn';
      jawOpen=arc**3;
      bodyScaleY=1+.021*jawOpen;
      head=.020*jawOpen;
      tongue=.37*jawOpen;
      break;
    case 'wake-stretch':
      action='stretch';
      bodyScaleX=1+.068*arc;
      bodyScaleY=1-.089*arc;
      head=-.018*arc;
      pawLift=.22*arc;
      break;
    case 'rise':
      lifeFrame=u<.42?11:u<.72?9:8;
      bodyScaleY=.94+.06*u;
      legTuck=.38*(1-u);
      head=.019*arc;
      break;
  }
  return {...cat,life:true,lifePhase:stage.phase,lifeProgress:u,lifeFrame,action,
    head,tail,ear,bob,breath,bodyScaleX,bodyScaleY,bodyRoll,pawLift,legTuck,jawOpen,tongue,resting,
  };
}

function eligible(cat){
  return free.has(cat.action??'still') && (cat.sourceAction??'still')==='still' &&
    !cat.walking && !(cat.pace>0) && !cat.traveling && !cat.perching &&
    !cat.sheltering && !cat.concealed && !cat.dissolving && !cat.cosmeticExit &&
    !cat.travelCompleted && !cat.perchCompleted && !cat.shelterCompleted &&
    !cat.airborne && !cat.onWall && !cat.occlusion;
}

export function createSpatialLife({quiet=false,natural=false}={}){
  const actors=new Map();
  let time=0;
  return {
    mayMove(id){return !quiet || ['stand','stop','look'].includes(actors.get(String(id))?.phase);},
    clear(){actors.clear();},
    trackedCount(){return actors.size;},
    sample(cats,nowMs,{reducedMotion=false,hidden=false,rain=0,night=false,blockedIds}={}){
      if(Number.isFinite(nowMs))time=Math.max(time,nowMs);
      if(reducedMotion||hidden){actors.clear();return cats;}
      const wet=Number.isFinite(rain)?clamp(rain,0,1):0;
      const present=new Set();
      const result=cats.map(cat=>{
        const id=idOf(cat);
        if(!id)return cat;
        present.add(id);
        const allow=eligible(cat)&&!blockedIds?.has?.(id)&&!blockedIds?.has?.(cat.id);
        let actor=actors.get(id);
        if(quiet&&actor&&(actor.zone!==cat.zone||actor.source!==cat.sourceAction)){
          actors.delete(id);actor=null;
        }
        if(!actor){
          if(!allow)return cat;
          actor={...plan(id,quiet,night,wet,natural),age:0,lastTime:time,freeSince:time,wasFree:false,
            zone:cat.zone,source:cat.sourceAction,variant:Number(id)*.091};
          actors.set(id,actor);
        }
        if(allow){
          if(actor.wasFree)actor.age+=time-actor.lastTime;
          else actor.freeSince=time;
        }
        actor.lastTime=time;
        actor.wasFree=allow;
        if(!allow||(!quiet&&time-actor.freeSince<actor.entryPause))return cat;
        const visual=posture(cat,actor,wet,quiet&&cat.rhythmPhase ?
          {phase:cat.rhythmPhase,variant:actor.variant}:null);
        actor.phase=visual.lifePhase;
        return visual;
      });
      for(const id of actors.keys())if(!present.has(id))actors.delete(id);
      return result;
    },
  };
}
