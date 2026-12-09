export const terrain={"apron":{"h":0.08,"zone":"LOT","outline":[[353,416],[353,386],[376,376],[391,385],[407,381],[446,371],[474,350],[493,349],[488,365],[457,383],[413,404],[395,410]]},"road":{"h":0,"zone":"ALLEY","outline":[[244,563],[335,471],[428,411],[506,372],[570,355],[644,347],[720,339],[727,350],[752,372],[774,418],[815,477],[862,519],[925,563],[1100,855],[25,855]]}};
export const occluders=[{"id":"carport-post","base":[399,395],"h":0.08,"outline":[[393,185],[405,189],[406,395],[393,397]]},{"id":"right-wall","base":[860,493],"h":0.08,"outline":[[850,309],[1000,309],[1000,555],[924,529],[850,493]]}];
// Web-only calibrated contact planes. This never assigns an action, route,
// saved location or weather input. Relative AI pixel values are not metres.
import {metricGround,groundSurfaceAt} from './metric-size.mjs?v=33-metric';
import {catDimensions,rigFrameGeometry} from './metric-rig.mjs';
const W=1672,H=941,AW=1000,AH=563;
const farFoliage=(x,y)=>x>=685 && y<365;
const apron=terrain.apron;
function inset(poly,x,y) {
  let inside=false,d=Infinity;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [a,b]=poly[i],[c,e]=poly[j],u=c-a,v=e-b;
    if ((b>y)!==(e>y) && x<(y-b)*u/v+a) inside=!inside;
    const t=Math.min(1,Math.max(0,((x-a)*u+(y-b)*v)/(u*u+v*v)));
    d=Math.min(d,(x-a-t*u)**2+(y-b-t*v)**2);
  }
  return inside?Math.sqrt(d):0;
}
export function supportHeight(x,y) {
  const legacy=groundSurfaceAt(x,y);
  const a=x*AW,b=y*AH;
  if(farFoliage(a,b)||a<310||a>485||b<355||b>427) return legacy;
  const t=Math.min(1,inset(apron.outline,a,b)/9);
  return legacy+(apron.h-legacy)*t*t*(3-2*t);
}
export function depthGroundGeometry(cat,g){
  if(!g||cat.layer!=='street'||cat.perching||cat.occlusion) return g;
  const y=supportHeight(cat.x,cat.y);
  if(Math.abs(y-g.point.Y)<1e-5)return g;
  const point=metricGround.intersect(g.x,g.y,y);
  if(!point)return g;
  const d=catDimensions(cat.id),px=metricGround.projectedDimensions(point,{shoulderM:d.shoulderHeightM,bodyLengthM:d.bodyLengthM});
  const layout=rigFrameGeometry(px.pxPerM,cat.id);
  return {...g,point,px,atlasWidth:layout.width,size:layout.gaitSize,shadowScale:layout.legacyScale};
}
const entries=occluders.map(o=>{
  const p=new Path2D();p.rect(-200,-200,W+400,H+400);
  const pts=o.outline.map(([x,y])=>[x*W/AW,y*H/AH]);
  pts.forEach(([x,y],i)=>i?p.lineTo(x,y):p.moveTo(x,y));p.closePath();
  const depth=metricGround.intersect(o.base[0]*W/AW,o.base[1]*H/AH,o.h);
  return {p,depth:metricGround.project(depth.X,depth.Y,depth.Z).depthM,left:Math.min(...pts.map(q=>q[0])),right:Math.max(...pts.map(q=>q[0])),top:Math.min(...pts.map(q=>q[1])),bottom:Math.max(...pts.map(q=>q[1]))};
});
export const depthClips=entries.map(e=>e.p);
export function depthForeground(cat,g){
  if(cat.layer!=='street'||cat.occlusion||cat.perching||farFoliage(g.x*AW/W,g.y*AH/H))return 0;
  const k=g.atlasWidth/192*.84;
  const depth=metricGround.project(g.point.X,g.point.Y,g.point.Z).depthM;
  return entries.reduce((bits,e,i)=>bits|((depth>e.depth+.10&&g.x+96*k>e.left&&g.x-96*k<e.right&&g.y+4*k>e.top&&g.y-146*k<e.bottom)?1<<i:0),0);
}
