import { placementAllowed } from './cat-layout.js?v=2';

const W=1672, H=941;
const anchors={ALLEY:[.57,.76], LOT:[.45,.665]};
const road=[[1175,562],[1230,565],[1290,681],[1324,753],[1411,838],[1570,941],
  [310,941],[511,798],[666,684],[863,614],[1016,581]];
const dirs=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const distance=(a,b)=>Math.hypot((a.x-b.x)*W,(a.y-b.y)*H);
const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const point=(cat)=>({x:cat.x,y:cat.y});

function seed(s) {
  let h=2166136261;
  for (const c of s) h=Math.imul(h^c.charCodeAt(0),16777619);
  return h>>>0;
}

export function crowdFootprint(cat,p=cat,padding=0) {
  const scaledY=cat.perching ? cat.depthY ?? p.y : p.y;
  const depth=!cat.perching && cat.layer==='wall' ? .79 : clamp((scaledY-.59)/.29,0,1);
  // Enclose the painted opaque pose including phone-scale and spacing.
  const scale=(.52+.55*depth)*(cat.sprite===2?1.15:1)*1.08;
  const footprint=Math.max(scale**2,.78*scale);
  const radius=69*footprint/W+.006+padding;
  const rise=108*footprint/H+.005+padding;
  const y=p.y-(cat.perching ? clamp(cat.liftPx||0,0,180) : 0)/H;
  return [p.x-radius,y-rise,p.x+radius,y+.008+padding];
}

function overlaps(a,b) {
  return a[0]<b[2] && a[2]>b[0] && a[1]<b[3] && a[3]>b[1];
}

function known(cat) {
  if (!cat || cat.lockPosition!==true || cat.layer!=='street' ||
      (cat.sourceAction??'still')!=='still' ||
      !/^(0[1-9]|10)$/.test(cat.id) || !Object.hasOwn(anchors,cat.zone)) return false;
  const [x,y]=anchors[cat.zone];
  return Number.isFinite(cat.x) && Number.isFinite(cat.y) &&
    Math.abs(cat.anchorX-x)<1e-6 && Math.abs(cat.anchorY-y)<1e-6;
}

function inside(cat,p) {
  const [x,y]=anchors[cat.zone];
  if (!placementAllowed({...cat,x,y},p.x,p.y)) return false;
  if (cat.zone==='LOT') return p.x>=.437 && p.x<=.513 && p.y>=.665 && p.y<=.714;
  const px=p.x*W, py=p.y*H;
  let direct=false;
  for(let i=0,j=road.length-1;i<road.length;j=i++) {
    const [a,b]=road[i], [c,d]=road[j];
    if((py>b)!==(py>d) && px<(c-a)*(py-b)/(d-b)+a) direct=!direct;
  }
  return direct;
}

function stationaryNeighbors(id, cats) {
  // Other zones and staged neighboring poses can still occupy neighboring
  // screen space, so do not limit collision checks to the same zone.
  return cats.filter(c=>c.id!==id && Number.isFinite(c.x) && Number.isFinite(c.y))
    .map(c=>crowdFootprint(c));
}

function legSafe(cat,a,b,neighbors,pad=0) {
  const n=Math.max(1,Math.ceil(distance(a,b)/2.5));
  for(let i=0;i<=n;i++) {
    const p=mix(a,b,i/n);
    if(!inside(cat,p) || neighbors.some(r=>overlaps(crowdFootprint(cat,p,pad),r))) return false;
  }
  return true;
}

function plan(cat,cats,flavor,allowTrot,quiet) {
  const origin=point(cat);
  const neighbors=stationaryNeighbors(cat.id,cats);
  if (!legSafe(cat,origin,origin,neighbors)) return null;
  const order=dirs.map((_,i)=>dirs[(i+flavor)%dirs.length]);
  for(const magnitude of [1,.70]) {
    for(const [dx,dy] of order) {
      const span=cat.zone==='LOT'?.012:.021;
      const first={x:origin.x+dx*span*magnitude*.62,y:origin.y+dy*span*magnitude*.58};
      // A slightly bent second mini-leg, not a repeated scripted circle.
      const turn=flavor%2 ? 1 : -1;
      const end={x:origin.x+(dx-dy*.27*turn)*span*magnitude,
        y:origin.y+(dy*.80+dx*.25*turn)*span*magnitude};
      if(distance(origin,end)<10 || !legSafe(cat,origin,first,neighbors) ||
          !legSafe(cat,first,end,neighbors)) continue;
      const trot=allowTrot && magnitude===1 &&
        legSafe(cat,origin,first,neighbors,.006) && legSafe(cat,first,end,neighbors,.006);
      const route=quiet ? [origin,first,end,origin] : [origin,first,end,first,origin];
      if(quiet&&!legSafe(cat,end,origin,neighbors)) continue;
      return {id:cat.id,home:origin,route,leg:0,
        at:origin,homeward:false,pauseUntil:0,trail:0,trot};
    }
  }
  return null;
}

export function createCrowdMotion({quiet=false,mayStart=()=>true}={}) {
  let signature='', active=null, last=null, nextAt=0, turn=0;
  function clear() {signature='';active=null;last=null;nextAt=0;turn=0;}

  function sample(cats,now,{baseCats=cats,reducedMotion=false,blockedIds=new Set()}={}) {
    if (!Number.isFinite(now) || reducedMotion || cats.length<2) { clear();return cats; }
    const fixtures=baseCats.filter(known).sort((a,b)=>a.id.localeCompare(b.id));
    const sameZone=fixtures.filter(c=>fixtures.some(o=>o.id!==c.id && o.zone===c.zone));
    const key=baseCats.map(c=>[c.id,c.zone,c.layer,c.x,c.y,c.lockPosition].join('/')).sort().join('|');
    if(signature!==key) {
      signature=key;active=null;last=now;nextAt=now+(quiet ? 180000+seed(key)%240000 : 600);turn=0;
    }
    const dt=clamp((now-(last??now))/1000,0,.08);
    last=now;
    // No room worth claiming in a very dense confirmed layout.
    const eligible=sameZone.filter(c=>sameZone.filter(other=>other.zone===c.zone).length<=4 &&
      !blockedIds.has(c.id) && cats.some(m=>m.id===c.id && !m.concealed &&
        !m.traveling && !m.sheltering && !m.perching));
    if(!active && now>=nextAt && eligible.length) {
      const slot=turn++;
      for(let i=0;i<eligible.length;i++) {
        const cat=eligible[(slot+i)%eligible.length];
        const flavor=seed(key+':'+slot+':'+cat.id);
        if(quiet && !mayStart(cat.id)) continue;
        active=plan(cat,cats,flavor,flavor%(quiet?29:19)===0,quiet);
        if(active) break;
      }
      if(!active) nextAt=now+(quiet?15000:1800);
    }
    if(!active) return cats;
    const cat=eligible.find(c=>c.id===active.id);
    if(!cat) {active=null;nextAt=now+(quiet?180000:900);return cats;}
    const stage=active;
    const near=stationaryNeighbors(cat.id,cats);
    const was=stage.at;
    if (!legSafe(cat,was,was,near)) {
      // Another scene layer may change suddenly. Revert to the confirmed
      // parking layout rather than leave a moving obsolete/overlapping actor.
      active=null;nextAt=now+(quiet?180000:1500);return cats;
    }
    let action='still', pace=0, gaitPhase=0, bob=0;
    const stationary = now < stage.pauseUntil;
    if (!stationary) {
      const goal=stage.route[stage.leg+1];
      if(!goal) { active=null; nextAt=now+(quiet?480000+seed(key+turn)%480000:950+seed(key+turn)%1250); return cats; }
      if(!legSafe(cat,was,goal,near)) {
        // Pause; if possible leave by the previously checked origin route.
        const backwards=stage.route.slice(0,stage.leg+1).reverse();
        const retreat=backwards.find(p=>distance(p,was)>.1 && legSafe(cat,was,p,near));
        if(!stage.homeward && retreat && legSafe(cat,retreat,stage.home,near)) {
          stage.route=[was,retreat,stage.home];
          stage.leg=0;stage.homeward=true;
        }
        stage.pauseUntil=now+650;
      } else {
        const d=distance(was,goal);
        const trot=stage.trot && !stage.homeward && stage.leg===0 && d>=7 &&
          legSafe(cat,was,goal,near,.006);
        pace=trot?1.24:1;
        const travel=Math.min(d,dt*(trot?35:25));
        const p=d<=.01?goal:mix(was,goal,travel/d);
        if(travel>0) {
          action=trot?'trot':'walk';stage.trail+=travel;
          gaitPhase=(stage.trail/(trot?11:13))%1;
          bob=.8*Math.abs(Math.sin(gaitPhase*2*Math.PI))*pace;
        }
        if(Math.abs(p.x-was.x)>1e-8) stage.facing=p.x>was.x?1:-1;
        stage.at=p;
        if(d-travel<.01) {
          stage.leg++;
          if(stage.leg===2 && !stage.homeward) stage.pauseUntil=now+(quiet?20000+seed(cat.id+turn)%28000:700+seed(cat.id+turn)%700);
        }
      }
    }
    return cats.map(m=>m.id!==cat.id?m:{...m,...stage.at,facing:stage.facing??m.facing,
      crowdMoving:true, spatial:true, action, pace, gaitPhase, bob});
  }

  return {sample,clear};
}

