// Subtle, optional depictions only: this module cannot change a world/observed state.
const validId=/^(?:0[1-9]|10)$/;
const has=(table,key)=>Object.hasOwn(table,key);
const styles=[1.21,.93,1.12,1.06,1.27,.86,1.02,1.17,.90,1.09];
const hash=(n,s)=>{let h=Math.imul(n,0x9e3779b1)^Math.imul(s,0x85ebca77);
  h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/4294967296;};
const compactClip={tailnotice:{duration:1080,frames:7},earnotice:{duration:810,frames:7}};

export function mayMoveWhileSeated(cat,request,sprite,{paused=false,rain=0}={}){
  return !paused && rain<.34 && request?.action==='sit' && !request.held &&
    sprite?.exact && sprite.action==='sit' && sprite.direction===request.direction &&
    !cat.departure && !cat.concealed && !cat.occlusion && !cat.onWall && !cat.airborne &&
    !cat.perching && !cat.sheltering && !cat.traveling && !cat.crowdMoving;
}

export function createSeatedLife({supports=()=>false}={}){
  const actors=new Map(),serials=new Map();
  // One optional twitch at a time avoids incidental choruses and keeps
  // the occupied strip safe from eviction by other in-progress gestures.
  let active=null;
  const forget=id=>{if(active===id)active=null;actors.delete(id);};
  const begin=(id,direction,t,night,rain,x,y)=>{
    const n=Number(id),seq=(serials.get(id)??0)+1;
    serials.set(id,seq);
    const actions=Object.keys(compactClip).filter(name=>supports(id,direction,name));
    if(!actions.length)return null;
    const choice=actions.length===1?actions[0]:actions[hash(n,seq*11)<.63?0:1];
    const due=t+(44000+98000*hash(n,seq*3+4))*styles[n-1]*(1+(night?.24:0)+rain*.7);
    const state={direction,x,y,due,choice,seq,started:undefined};
    actors.set(id,state);return state;
  };
  return {
    sample({id,direction,t,x,y,night=false,rain=0,eligible}, getFrame){
      if(!validId.test(id)||!Number.isFinite(t)||!Number.isFinite(x)||!Number.isFinite(y))return null;
      if(!eligible){forget(id);return null;}
      let state=actors.get(id);
      if(state&&(state.direction!==direction||Math.hypot(x-state.x,y-state.y)>.45)){
        forget(id);state=null;
      }
      state??=begin(id,direction,t,night,rain,x,y);
      if(!state||t<state.due-2500)return null;
      const action=state.choice;
      if(!has(compactClip,action))return null;
      const {frames,duration}=compactClip[action];
      const rate=.86+hash(Number(id),state.seq*5+2)*.26;
      if(state.started!==undefined){
        const progress=(t-state.started)/(duration*rate);
        if(progress<1){
          const frame=Math.round(Math.max(0,progress)*(frames-1));
          const result=getFrame({id,direction,action,frame});
          if(result?.exact)return result;
        }
        forget(id);begin(id,direction,t+55000,night,rain,x,y);
        return null;
      }
      if(active!==null){
        if(t>=state.due)state.due=t+2200+5600*hash(Number(id),state.seq*17);
        return null;
      }
      // A failure or late decoder only leaves the existing sit. Never join
      // a clip in progress or substitute a frame from a different direction.
      const neutral=getFrame({id,direction,action,frame:0});
      if(t<state.due)return null;
      if(!neutral?.exact){
        forget(id);begin(id,direction,t+35000,night,rain,x,y);
        return null;
      }
      state.started=t;active=id;
      return neutral;
    },
    forget,
    prune(current){
      for(const id of actors.keys())if(!current.has(id))forget(id);
    },
    clear(){actors.clear();active=null;},
  };
}
