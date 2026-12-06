// Metric rendering geometry for the fixed 1672 × 941 visual plate.
// X is camera-right, Y is height above the road, Z is depth in camera heading.
// These are virtual measurements, not surveyed cat locations.
export function createGroundModel({width,height,principalX,principalY,focalPx,eyeHeightM,pitchRad}){
 const f=focalPx,cx=principalX,cy=principalY,c=Math.cos(pitchRad),s=Math.sin(pitchRad),eye=eyeHeightM;
 if(![width,height,cx,cy,f,eye,pitchRad].every(Number.isFinite)||f<=0||eye<=0||width<=0||height<=0||c<=0)
   throw Error('Invalid metric camera');
 const margin=4; // Near-horizon lines cannot be inverted into a finite street depth.
 const horizonY=cy-f*s/c;
 const depth=(Y,Z)=>c*Z+s*(eye-Y);
 function project(X,Y,Z){
   const q=depth(Y,Z);
   if(!Number.isFinite(q)||q<=0) return null;
   return {x:cx+f*X/q,y:cy+f*(c*(eye-Y)-s*Z)/q,depthM:q};
 }
 function intersect(x,y,Y=0){
   if(![x,y,Y].every(Number.isFinite)||y<=horizonY+margin)return null;
   const k=(y-cy)/f, Z=(eye-Y)*(c-k*s)/(k*c+s);
   if(!(Z>0))return null;
   const q=depth(Y,Z);
   return {X:(x-cx)*q/f,Y,Z};
 }
 function elevationAt(x,y,Z){
   const k=(y-cy)/f, d=c-k*s;
   if(Math.abs(d)<1e-8||!Number.isFinite(Z)||Z<=0)return null;
   const Y=eye-Z*(s+k*c)/d,q=depth(Y,Z);
   if(![q,Y].every(Number.isFinite)||q<=0)return null;
   return {X:(x-cx)*q/f,Y,Z};
 }
 function atFeet(x,groundY,feetY=groundY,depthY=groundY){
   const footDepth=intersect(x,depthY);
   if(!footDepth)return null;
   return elevationAt(x,feetY,footDepth.Z);
 }
 function localMagnification(point){
   return f/depth(point.Y,point.Z);
 }
 function projectedDimensions(point,{shoulderM,bodyLengthM}){
   const {X,Y,Z}=point;
   const foot=project(X,Y,Z), shoulder=project(X,Y+shoulderM,Z);
   const l=project(X-bodyLengthM/2,Y,Z),r=project(X+bodyLengthM/2,Y,Z);
   if(!foot||!shoulder||!l||!r)return null;
   return {shoulderPx:foot.y-shoulder.y,sideLengthPx:r.x-l.x,pxPerM:localMagnification(point)};
 }
 return Object.freeze({project,intersect,elevationAt,atFeet,localMagnification,projectedDimensions,horizonY,width,height});
}
