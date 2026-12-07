import { residentRhythm } from './resident-rhythm.mjs?v=35-quiet';
/** Canvas-only gait/pose selector, independent of observed state and route sampling. */
const radians=Object.freeze({right:Math.PI/2,left:Math.PI/2,
  'front-right':Math.PI/4,'front-left':Math.PI/4,'back-right':Math.PI/4,'back-left':Math.PI/4,front:0,back:0});
const wrap=x=>((x%1)+1)%1;
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const unit=v=>Number.isFinite(v)?clamp(v,0,1):undefined;
const ID=/^(?:0[1-9]|10)$/;
const gait=new Set(['walk','trot','crawl']);
const seatedSet=new Set(['sit','groom','yawn']);
const floorSet=new Set(['sleep','lie']);
const directSettleMs=800;

const sanitised=(value,fallback='')=>typeof value==='string'?value:fallback;
export const RIG_CLIP_FRAMES=Object.freeze({
  stand:1,walk:16,trot:12,jump:5,sit:1,loaf:1,lie:1,sleep:4,
  groom:8,crawl:8,crouch:1,land:1,settle:5,look:5,stretch:5,yawn:5,sniff:1,
});

export function stridePixels(dir,size,action='walk'){
  const a=Object.hasOwn(radians,dir)?radians[dir]:undefined;
  if(a===undefined||!Number.isFinite(size)||size<=0)return 0;
  const metres=action==='trot' ? .257:action==='crawl' ? .112:.164;
  return metres*128/.65*size*Math.hypot(Math.sin(a),Math.cos(a)*Math.sin(14*Math.PI/180));
}

// Artistic safety margin for the stone lip. Does not affect world/root coordinates.
export function wallPadPixels(cat){
  if(cat.onWall)return 10;
  const t=unit(cat.perchProgress)??0,phase=t*t*(3-2*t);
  if(cat.perchPhase==='jump-up')return 10*phase;
  if(cat.perchPhase==='jump-down')return 10*(1-phase);
  return 0;
}

function liveIntent(cat,ignoreDeparture=false){
  if(!cat||cat.concealed||!Object.hasOwn(radians,cat.bodyDirection))return null;
  const action=sanitised(cat.departure&&!ignoreDeparture?
    cat.previousAction??cat.action:cat.action);
  const wall=sanitised(cat.perchPhase),shelter=sanitised(cat.shelterPhase);
  if(wall.startsWith('crouch'))return {clip:'crouch',mode:'crouch'};
  if(wall.startsWith('land'))return {clip:'land',mode:'land'};
  if(action==='jump'||action==='leap'||cat.airborne)return {clip:'jump',mode:'jump'};
  if(action==='crawl'||(cat.occlusion==='under-car'&&['ingress','egress'].includes(shelter)))
    return {clip:'crawl',mode:'crawl'};
  if(gait.has(action))return {clip:action,mode:action};
  if(action==='crouch'||action==='squat')return {clip:'crouch',mode:'crouch'};
  if(action==='land')return {clip:'land',mode:'land'};

  const phase=sanitised(cat.lifePhase,sanitised(cat.rhythmPhase));
  const progress=unit(cat.lifeProgress)??unit(cat.rhythmProgress);
  if(action==='sleep'||phase==='sleep')return {clip:'sleep',mode:'sleep'};
  if(phase==='curl'||action==='curl')return {clip:'sleep',mode:'curl'};
  if(phase==='loaf'||action==='loaf'||phase==='low-rest')return {clip:'loaf',mode:'loaf'};
  if(phase==='rise'||phase==='wake'||action==='rise'||action==='wake')
    return {clip:'settle',mode:'rise'};
  if(action==='settle'||phase==='settle')
    return {clip:'settle',mode:'settle'};
  if(phase==='lie'&&progress!==undefined&&progress<.16&&!cat.departure)
    return {clip:'settle',mode:'lie-in'};
  if(action==='lie'||phase==='lie'||phase==='side-roll')return {clip:'lie',mode:'lie'};
  if(action==='groom'||action==='lick'||['forepaw-lick','face-wash','groom'].includes(phase)||
      ['forepaw-lick','face-wash'].includes(action))return {clip:'groom',mode:phase||action};
  if(action==='stretch'||phase==='wake-stretch')return {clip:'stretch',mode:phase||'stretch'};
  if(action==='yawn'||phase==='wake-yawn')return {clip:'yawn',mode:phase||'yawn'};
  if(action==='sit'||cat.lifeFrame===9)return {clip:'sit',mode:'sit'};
  if(action==='sniff')return {clip:'sniff',mode:'sniff'};
  if(action==='look'||phase==='look'||cat.glance)return {clip:'look',mode:'look'};
  if(action==='stand'||action==='still'||cat.lifeFrame===8)return {clip:'stand',mode:'stand'};
  // Future/unclassified states use the existing presentation fallback.
  return null;
}

export function clipFor(cat){return liveIntent(cat)?.clip??null;}

function samplePhase(cat,intent,age,natural){
  const {clip,mode}=intent;
  const progress=unit(cat.lifeProgress)??unit(cat.rhythmProgress);
  if(clip==='jump')return unit(cat.perchProgress)??unit(cat.jumpProgress)??.5;
  if(clip==='sleep')return mode==='curl'?0:unit(cat.sleepProgress)??wrap(age/(natural?3020+Number(cat.id)*67:3310));
  if(clip==='groom'){
    const explicitly=unit(cat.groomProgress);
    if(natural&&explicitly===undefined){
      const {beat,burst,pause}=residentRhythm(cat.id);
      const sec=age/1000;
      const envelope=(beat*burst+pause)/(2*Math.PI);
      // Pace varies through short bouts without holding a lifted paw still,
      // blending two pose images, or resetting the phase mid-stroke.
      return wrap((sec-.37*envelope*Math.sin(sec/envelope) +
        .058*Math.sin(sec*.74))/beat);
    }
    return explicitly!==undefined?wrap(explicitly):
      progress!==undefined?wrap(progress*(mode==='forepaw-lick'?2:3)):wrap(age/1310);
  }
  if(clip==='settle'){
    if(mode==='rise')return 1-(progress??clamp(age/1400,0,1));
    if(mode==='lie-in')return clamp((progress??0)/.16,0,1);
    return progress??clamp(age/1400,0,1);
  }
  if(clip==='look'){
    const signed=Number.isFinite(cat.glance)?cat.glance:0;
    if(signed!==0)return clamp(.5+.5*signed,0,1);
    const authored=unit(cat.lookProgress);
    if(authored!==undefined)return authored;
    return progress!==undefined ? .5+.5*Math.sin(2*Math.PI*progress):.5;
  }
  if(clip==='stretch'||clip==='yawn')return progress??clamp(age/1700,0,1);
  if(clip==='land'||clip==='crouch')return unit(cat.perchProgress)??0;
  return 0;
}

function clipChoices(intent,p){
  const {clip,mode}=intent;
  if(clip==='sleep')return ['sleep','lie','loaf'];
  if(clip==='lie')return ['lie','sleep','loaf'];
  if(clip==='settle')return [clip,p<.55?'sit':'lie',p<.55?'lie':'sit','loaf'];
  if(clip==='look')return ['look','stand'];
  if(clip==='groom')return ['groom','sit'];
  if(clip==='crawl')return ['crawl','crouch'];
  if(clip==='trot')return ['trot','walk'];
  if(clip==='stretch'||clip==='yawn')return [clip,mode.startsWith('wake-')?'sit':'stand','crouch'];
  if(clip==='sniff')return ['sniff','crouch'];
  if(clip==='land')return ['land','crouch'];
  return [clip];
}

// `frameCount` is optional, e.g. rigRuntime.frameCount. If supplied, only a
// verified available clip for this exact rendition can be chosen. Missing bank
// fallback is a safe matching silhouette where one exists, never a stand for
// a jump or crawl in a constrained silhouette.
export function createRigPose({frameCount,bridgeRest=false,natural=false}={}){
  const actors=new Map();
  const count=typeof frameCount==='function'? frameCount:({action})=>RIG_CLIP_FRAMES[action]??0;
  return {
    clear(){actors.clear();},
    forget(id){actors.delete(id);},
    sample(cat,x,y,t,size){
      if(!cat||typeof cat.id!=='string'||!ID.test(cat.id))return null;
      const old=actors.get(cat.id);
      const intent=liveIntent(cat);
      if(!intent){actors.delete(cat.id);return null;}
      // The confirmed path stays fixed. Align the sprite projection to the
      // sloping masonry cap only while using its visual support.
      let direction=cat.onWall?
        ({left:'front-left',right:'back-right'}[cat.bodyDirection]??cat.bodyDirection):cat.bodyDirection;
      if(cat.departure&&old?.request?.direction===direction)return {...old.request,held:true};
      const time=Number.isFinite(t)?t:old?.t??0;
      const dt=old&&Number.isFinite(time-old.t)?time-old.t:0;
      const same=old?.intent===intent.clip&&old?.mode===intent.mode;
      if(same&&dt<0&&old.direction===direction)return {...old.request};
      // Ignore long hidden/tab gaps rather than leaping ahead in a held pose.
      const age=same?old.age+(dt>0&&dt<=250?dt:0):0;
      const directBridge=bridgeRest&&!cat.departure&&floorSet.has(intent.clip)&&
        (same?old.bridgeDirection:seatedSet.has(old?.intent)?old.direction:null);
      const bridgeNow=directBridge&&age<directSettleMs;
      const visualIntent=bridgeNow?{clip:'settle',mode:'settle'}:intent;
      if(bridgeNow)direction=directBridge;
      let phase=bridgeNow?age/directSettleMs:samplePhase(cat,intent,age,natural);
      if(gait.has(intent.clip)){
        phase=old&&gait.has(old.intent)?old.phase:
          wrap(Number.isFinite(cat.gaitPhase)?cat.gaitPhase:0);
        const distance=old?Math.hypot(x-old.x,y-old.y):0;
        const stride=stridePixels(direction,size,intent.clip);
        if(old&&same&&old.direction===direction&&dt>0&&dt<=250&&distance<20&&stride>0)
          phase=wrap(phase+distance/stride);
      }
      let action,num;
      for(const clip of clipChoices(visualIntent,phase)){
        const n=count({id:cat.id,action:clip,direction});
        if(Number.isInteger(n)&&n>0&&n<=120){action=clip;num=n;break;}
      }
      if(!action){actors.delete(cat.id);return null;}
      // Preserve the nearest-frame API. Fractional interpolation metadata is
      // available to diagnostics, not a request to alpha-blend double paws.
      const looping=gait.has(action)||
        (action===visualIntent.clip&&(action==='sleep'||action==='groom')&&visualIntent.mode!=='curl');
      const frameAt=clamp(phase,0,1)*(looping?num:num-1);
      const index=Math.floor(frameAt),nearest=Math.round(frameAt);
      const fix=i=>looping?i%num:Math.min(i,num-1);
      const request={id:cat.id,action,direction,frame:fix(nearest),phase,
        previousFrame:fix(index),nextFrame:fix(index+1),blend:frameAt-index,held:!!cat.departure};
      if(!cat.departure)actors.set(cat.id,{x,y,t:Math.max(time,old?.t??time),
        phase,age,intent:intent.clip,mode:intent.mode,bridgeDirection:directBridge,direction,request});
      return request;
    },
  };
}
