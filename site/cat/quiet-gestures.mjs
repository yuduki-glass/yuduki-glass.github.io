// Display-only idle gestures, selected solely from the pose already being drawn.
const known=/^(0[1-9]|10)$/;
const timing={
 rest:{choices:['blinkStand'],wait:[10,24],first:[3,11],span:[.13,.17]},
 sit:{choices:['neck','blinkSit','neck','blinkSit'],wait:[7,18],first:[1.5,7],span:[1.1,1.8]},
 stand:{choices:['ear','tail','ear','tail'],wait:[8,19],first:[1.4,7],span:[.55,1.20]},
 groom:{choices:['groom'],wait:[1.4,3.2],first:[.45,1.7],span:[1.75,2.55]},
 sniff:{choices:['sniff'],wait:[1.9,4.6],first:[.4,1.5],span:[.85,1.55]},
 look:{choices:['look'],wait:[3.6,7.8],first:[.35,1.6],span:[1.1,1.9]},
};
export function quietIntent(action,sourceAction){
 if(action==='stand')return sourceAction==='still'?'rest':'stand';
 return ['sit','groom','sniff','look'].includes(action)?action:null;
}
export function quietEligible(cat,{legacyQuiet=false,reduced=false}={}){
 return legacyQuiet&&!reduced&&!cat.concealed&&!cat.departure&&!cat.occlusion&&
   !cat.airborne&&!cat.traveling&&!cat.crowdMoving&&!cat.sheltering&&!cat.onWall;
}
function noise(id,round,salt){
 let v=Math.imul(id+11,0x45d9f3b)^Math.imul(round+salt*101,0x27d4eb2d);
 v=Math.imul(v^(v>>>16),0x7feb352d);
 v=Math.imul(v^(v>>>15),0x846ca68b);
 return ((v^(v>>>16))>>>0)/4294967296;
}
const range=([low,high],u)=>low+(high-low)*u;
const wave=(p)=>Math.sin(Math.PI*p)**2;
export function createQuietGestures(){
 const actors=new Map(),rounds=new Map();
 let last=-Infinity;
 const clear=()=>{actors.clear();rounds.clear();last=-Infinity;};
 return {
  clear,
  prune(visible){for(const id of actors.keys())if(!visible.has(id))actors.delete(id);},
  sample({id,intent,t,dir,x,y,readable=true,enabled=true}){
   if(!enabled||!known.test(id)||!Object.hasOwn(timing,intent)||!Number.isFinite(t)){
    actors.delete(id);return null;
   }
   if(t<last)clear();
   const person=Number(id),spec=timing[intent];
   const schedule=(first)=>{
    const round=(rounds.get(id)??0)+1;rounds.set(id,round);
    const next={intent,dir,x,y,round,due:t+range(first?spec.first:spec.wait,noise(person,round,1)),start:null};
    actors.set(id,next);return next;
   };
   let a=actors.get(id);
   if(!a||a.intent!==intent||a.dir!==dir||Math.hypot(x-a.x,y-a.y)>.0015)a=schedule(true);
   if(a.start===null&&t>=a.due){
    const idx=Math.floor(noise(person,a.round,2)*spec.choices.length);
    a.kind=spec.choices[idx];
    if(a.kind==='blinkSit'&&!readable)a.kind='neck';
    if(a.kind.startsWith('blink')&&!readable){schedule(false);return null;}
    if(t-last<.20){a.due=t+.22+noise(person,a.round,3)*.32;return null;}
    a.start=t;last=t;
    a.span=range(a.kind.startsWith('blink')?[.125,.175]:spec.span,noise(person,a.round,4));
   }
   if(a.start===null)return null;
   const p=(t-a.start)/a.span;
   if(p>=1){schedule(false);return null;}
   if(a.kind.startsWith('blink'))return readable?{kind:a.kind,level:1,startedAt:a.start}:null;
   // A 2–3 stroke grooming bout, with short pauses, not a continuous loop.
   const reps=noise(person,a.round,5)<.63?2:3;
   const u=a.kind==='groom'?(p*reps)%1:p;
   const v=a.kind==='groom'?(u<.82?wave(u/.82):0):wave(u);
   const level=Math.round(5*v);
   return level?{kind:a.kind,level,startedAt:a.start}:null;
  },
 };
}
