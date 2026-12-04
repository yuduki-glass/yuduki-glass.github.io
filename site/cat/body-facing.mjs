/** Cosmetic screen-space heading; no changes to the confirmed cat data or routes. */
const TAU = 2 * Math.PI;
const octant = TAU / 8;
const headings = ['right', 'front-right', 'front', 'front-left', 'left', 'back-left', 'back', 'back-right'];
const at = (n) => (n + headings.length) % headings.length;
const delta = (to, from) => ((to - from + Math.PI + TAU * 2) % TAU) - Math.PI;
const wrap = (n) => ((n % TAU) + TAU) % TAU;
const walking = new Set(['walk','trot','crawl','leap','jump']);
const rest = new Set(['sit','sleep','lie']);
function seed(key) {
  let h=2166136261;
  for(const character of key)h=Math.imul(h^character.charCodeAt(0),16777619);
  h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;return h>>>0;
}
function posture(cat) {
  // The life compositor may hold action='still' while drawing real seated/resting frames.
  if (walking.has(cat.action)) return 'moving';
  if (cat.action==='look' || /scan|look/.test(cat.lifePhase ?? '')) return 'look';
  if (['groom','lick'].includes(cat.action) || /groom|wash|lick/.test(cat.lifePhase ?? '')) return 'groom';
  if (rest.has(cat.action) || cat.lifeFrame===9 || cat.lifeFrame===10) return 'rest';
  return 'still';
}
export function createBodyFacing() {
  const actors=new Map();
  return {
    clear(){actors.clear();},
    sample(cats, now, {reducedMotion=false}={}) {
      const live=new Set(cats.filter(c=>!c.departure).map(c=>c.id));
      for(const [id,a] of actors)if(!live.has(id) && now-a.t>5000)actors.delete(id);
      return cats.map(cat=>{
        // Web roles never share an actor, even if they use the same zone point.
        const id=String(cat.id);
        const mode=posture(cat);
        let a=actors.get(id);
        if(!a){
          const n=seed(id+'|heading-v1')%8;
          a={x:cat.x,y:cat.y,t:now,mode,heading:n,angle:n*octant,target:n*octant,
            at:now,restAt:-Infinity,moves:0,lookSeed:seed(id+'|glance')%31};
          actors.set(id,a);
        }
        const dt=Math.max(0,Math.min(100,now-a.t))/1000;
        const dx=(cat.x-a.x)*1.5,dy=cat.y-a.y, motion=Math.hypot(dx,dy);
        // Discrete location replacements (new checkpoint, resume, or unreconciled teleport)
        // are not treated as a witnessed walk.
        if(!reducedMotion&&dt>0&&now-a.t<480&&motion>0.000017&&motion<.075&&mode==='moving'){
          a.target=wrap(Math.atan2(dy,dx));a.moves++;
        }
        if(mode!==a.mode){
          a.at=now;
          if(mode==='rest'&&a.mode!=='moving'&&now-a.restAt>12000&&!reducedMotion){
            // Small, infrequent adjustment only when settling, not every idle pose change.
            const decision=seed(id+'|'+a.moves+'|'+Math.floor(cat.x*64)+'|'+Math.floor(cat.y*64))%7;
            if(decision<4)a.target=wrap(a.heading*octant+(decision<2?-1:1)*octant);
            a.restAt=now;
          } else if(mode==='still'||mode==='groom'||mode==='look'||(mode==='rest'&&a.mode==='moving')){
            // Once actually stopped, retain where the body was facing.
            a.target=a.angle;
          }
        }
        if(dt>0&&!reducedMotion){
          const speed=mode==='moving'?7.2:3.5;
          const d=delta(a.target,a.angle), r=speed*dt;
          a.angle=wrap(a.angle+Math.max(-r,Math.min(r,d)));
          const sectorDelta=delta(a.angle,a.heading*octant);
          const hysteresis=.11;
          if(sectorDelta>octant/2+hysteresis)a.heading=at(a.heading+1);
          else if(sectorDelta<-(octant/2+hysteresis))a.heading=at(a.heading-1);
        }
        let glance=0;
        if(mode==='look'&&!reducedMotion){
          const p=(now-a.at)*.0021+a.lookSeed;
          const amount=Math.sin(p);
          if(Math.abs(amount)>.57)glance=amount>0?1:-1;
        }
        Object.assign(a,{x:cat.x,y:cat.y,t:now,mode});
        return {...cat,bodyDirection:headings[a.heading],bodyHeading:a.angle,glance};
      });
    }
  };
}
