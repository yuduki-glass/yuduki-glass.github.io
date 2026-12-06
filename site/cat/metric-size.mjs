import {createGroundModel} from './ground-model.mjs?v=33-metric';
import {metricCamera} from './metric-camera.mjs?v=33-metric';
import {catDimensions,rigFrameGeometry} from './metric-rig.mjs?v=33-metric';
export const metricGround = createGroundModel(metricCamera);
const W=metricCamera.width,H=metricCamera.height;
const limit = (v,a,b) => Math.max(a,Math.min(b,v));

// The support plane is an art-derived estimate, not a surveyed height.
const SUPPORT_Y=metricCamera.terrain.wallShelfM;
const CAP_ENTRY_X=.2639*W, CAP_ENTRY_Y=.8025*H;
const APPROACH_X=.2952*W, APPROACH_Y=.8595*H;
// Surveyed against the artwork: the old two anchors lie exactly on the
// front edge, not on a safe centerline. Translate 0.16 m inside in world X/Z,
// where the cat's full paw span can fit. This is not a vertical offset.
const CAP_EXIT_X=.2827*W,CAP_EXIT_Y=.7886*H;
const capA=metricGround.intersect(CAP_ENTRY_X,CAP_ENTRY_Y,SUPPORT_Y);
const capB=metricGround.intersect(CAP_EXIT_X,CAP_EXIT_Y,SUPPORT_Y);
const dx=capB.X-capA.X,dz=capB.Z-capA.Z,edgeLength=Math.hypot(dx,dz);
const insetX=-.16*dz/edgeLength,insetZ=.16*dx/edgeLength;
const inside=point=>({...point,X:point.X+insetX,Z:point.Z+insetZ});
const capStart=inside(capA), capZ=capStart.Z;
const capStartPx=metricGround.project(capStart.X,capStart.Y,capStart.Z);
export const terraceSupport=Object.freeze({heightM:SUPPORT_Y,insetM:.16,baseZ:capA.Z,pixel:capStartPx});
const approachZ=metricGround.intersect(APPROACH_X,APPROACH_Y)?.Z;
const mix=(a,b,t)=>a+(b-a)*t;
const fade=(a,b,t)=>{const s=limit((t-a)/(b-a),0,1);return s*s*(3-2*s);};

// The shallow parking apron raised about 8 cm blends into adjoining pavement.
// This is a coordinate-derived surface estimate, not a zone-based size.
export function groundSurfaceAt(x,y){
 return metricCamera.terrain.lotSurfaceM * fade(.411,.435,x)*(1-fade(.508,.539,x)) *
    fade(.624,.644,y)*(1-fade(.707,.741,y));
}

// The root of the choreography remains the exact authored screen foot pin.
// Its support height and camera depth are solved separately. The two cap pins
// lie on ONE horizontal plane, so the cap can recede in depth without floating
// on the wall or jumping to a different size at takeoff/landing.
export function metricCatGeometry(cat){
 let x=cat.x*W;
 const groundY=cat.y*H;
 const lift=cat.perching?limit(cat.liftPx||0,0,180):0;
 let y=groundY-lift;
 const rawDepthY=cat.perching&&Number.isFinite(cat.depthY)?cat.depthY*H:groundY;
 const depthY=Math.max(rawDepthY,metricGround.horizonY+8);
 let point;
 if(cat.perching&&cat.onWall){
   const rim=metricGround.intersect(x,y,SUPPORT_Y);
   if(!rim)return null;
   point=inside(rim);
   ({x,y}=metricGround.project(point.X,point.Y,point.Z));
 }else if(cat.perching&&cat.airborne&&Number.isFinite(capZ)&&Number.isFinite(approachZ)&&
    (cat.perchPhase==='jump-up'||cat.perchPhase==='jump-down')){
   const t=limit(cat.perchProgress??0,0,1), s=t*t*(3-2*t);
   const toward=cat.perchPhase==='jump-up'?s:1-s;
   const Z=mix(approachZ,capZ,toward);
   x+=toward*(capStartPx.x-CAP_ENTRY_X);
   y+=toward*(capStartPx.y-CAP_ENTRY_Y);
   point=metricGround.elevationAt(x,y,Z);
 }else{
   const surface=groundSurfaceAt(cat.x,rawDepthY/H);
   const support=metricGround.intersect(x,depthY,surface);
   point=support?metricGround.elevationAt(x,y,support.Z):null;
 }
 if(!point)return null;
 const d=catDimensions(cat.id);
 if(!d)return null;
 const px=metricGround.projectedDimensions(point,{shoulderM:d.shoulderHeightM,bodyLengthM:d.bodyLengthM});
 if(!px)return null;
 // Choose one isotropic multiplier from the authored rig's model-to-physical
 // scale. Direction/pose shape is already in the atlas; no per-frame resizing.
 const layout=rigFrameGeometry(px.pxPerM,cat.id);
 const shadowPoint=cat.perching&&cat.airborne?{...point,Y:0}:point;
 const shadow=metricGround.project(shadowPoint.X,shadowPoint.Y,shadowPoint.Z);
 const shadowScale=rigFrameGeometry(metricGround.localMagnification(shadowPoint),cat.id).legacyScale;
 return {x,y,groundY,shadowX:shadow?.x??x,shadowY:shadow?.y??y,point,dimensions:d,px,atlasWidth:layout.width,
  size:layout.gaitSize,shadowScale,estimated:rawDepthY!==depthY||(!cat.perching&&cat.layer==='wall')};
}

// Safety envelope for visual placement only, independent of observation. It
// encloses the thresholded alpha of the actual atlas (6,400 authored frames).
// Atlas envelopes are not used to choose a physical cat size.
export function metricFootprint(cat,at=cat,padding=0){
 const g=metricCatGeometry({...cat,...{x:at.x,y:at.y}});
 if(!g)return null;
 const k=g.atlasWidth/192;
 const radius=83*k/W+.006+padding;
 const rise=98*k/H+.005+padding;
 const fall=51*k/H+.008+padding;
 const y=g.y/H;
 return [g.x/W-radius,y-rise,g.x/W+radius,y+fall];
}
