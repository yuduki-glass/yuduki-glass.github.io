// Hand-traced interiors of the three permanent shallow depressions on the
// street plate. This is cosmetic only, not an observation of water or rain.
export const puddleSilhouettes=Object.freeze([
  [[1156,669],[1191,665],[1270,665],[1280,679],[1274,693],[1240,693],[1214,681],[1180,674]],
  [[1082,718],[1111,711],[1143,706],[1206,704],[1253,704],[1285,719],[1292,731],[1247,739],[1158,739],[1093,732]],
  [[1155,818],[1194,807],[1257,803],[1330,808],[1372,820],[1398,835],[1400,875],[1396,907],[1345,907],
    [1304,898],[1264,889],[1297,876],[1280,862],[1214,849],[1205,834],[1174,828]],
].map(ps=>Object.freeze(ps.map(p=>Object.freeze(p)))));
const clamp=x=>Math.max(0,Math.min(1,x));
function hash(n){
 let h=(n|0)^0x6b824361;h=Math.imul(h^(h>>>16),0x45d9f3b);h=Math.imul(h^(h>>>16),0x45d9f3b);
 return ((h^(h>>>16))>>>0)/4294967296;
}
function inside(points,x,y){
 let f=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const [a,b]=points[i],[p,q]=points[j];
  if((b>y)!==(q>y)&&x<(p-a)*(y-b)/(q-b)+a)f=!f;
 }
 return f;
}
const addresses=puddleSilhouettes.flatMap((ps,index)=>{
 const xs=ps.map(z=>z[0]),ys=ps.map(z=>z[1]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 const drops=[];
 for(let i=0;i<160&&drops.length<[5,9,13][index];i++){
  const seed=(index+1)*373+i*149;
  const x=x0+(x1-x0)*hash(seed),y=y0+(y1-y0)*hash(seed+13);
  if(inside(ps,x,y))drops.push({x,y,index,seed,start:hash(seed+29),threshold:hash(seed+43),period:.78+hash(seed+97)*1.31});
 }
 return drops;
});
export function createPuddleRipples(){
 let mask;
 return (ctx,t,rain,wetness,{night=0,diffuse=0}={})=>{
   if(!(rain>.04&&wetness>.18))return 0;
   if(!mask){
    mask=new Path2D();
    for(const points of puddleSilhouettes){
     for(const [i,[x,y]] of points.entries())if(i)mask.lineTo(x,y);else mask.moveTo(x,y);
     mask.closePath();
    }
   }
   const energy=clamp((wetness-.10)*1.5)*clamp(rain);
   let count=0;
   ctx.save();ctx.clip(mask);
   for(const d of addresses){
    if(d.threshold>.25+rain*.70)continue;
    const q=t/d.period+d.start;
    const cycle=q-Math.floor(q);
    const duration=.35+.18*hash(d.seed+Math.floor(q)*13);
    if(cycle>=duration)continue;
    const u=cycle/duration, envelope=Math.min(1,u*9)*(1-u)**1.35;
    const span=(3+d.index*1.9)*(1+1.4*u);
    const h=span*(.14+d.index*.023);
    ctx.globalAlpha=energy*envelope*(.54+.46*(1-night))*(.92-diffuse*.12);
    ctx.strokeStyle='rgba(24,43,57,.33)';ctx.lineWidth=1.25;
    ctx.beginPath();ctx.ellipse(d.x,d.y+.34,span,h,0,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle='rgba(222,232,236,.47)';ctx.lineWidth=.94;
    ctx.beginPath();ctx.ellipse(d.x,d.y-.28,span,h,0,0,Math.PI*2);ctx.stroke();
    count++;
   }
   ctx.restore();
   return count;
 };
}
