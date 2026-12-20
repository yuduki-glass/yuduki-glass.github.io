import { skyPalette } from './weather-visual.js?v=32';
import { createPuddleRipples } from './ripples.mjs?v=36-rain';

const clamp = (n, lo=0, hi=1) => Math.max(lo, Math.min(hi, n));
const mix = (a,b,n) => a+(b-a)*n;
const wrap = (n,max) => ((n%max)+max)%max;
const euclideanSeed = seed => {
  let x=Math.imul(seed^(seed>>>16),0x45d9f3b);
  x=Math.imul(x^(x>>>16),0x45d9f3b);
  return ((x^(x>>>16))>>>0)/4294967296;
};

// Meteorological bearing is the direction wind blows FROM; only its horizontal
// projected component is known for this fixed illustration.
export function rainDrift(speed,direction) {
  return Number.isFinite(speed)&&Number.isFinite(direction)
    ? -Math.sin(direction*Math.PI/180)*clamp(speed/35)*175 : 0;
}

// Only appearance uses this response curve; the prior timing/movement rain
// signal and its forecast guard remain untouched. Probability is not intensity.
export function rainOpticalIntensity(rain,report) {
  const r=report?.rain,s=report?.showers;
  if(!Number.isFinite(r)||!Number.isFinite(s))return rain*.65;
  const mm=Math.max(0,r+s);
  return rain * (.30+.70*(1-Math.exp(-mm/.9)));
}

export function wetReflection(light) {
  const rgb=skyPalette(light,light.visual,.64,0);
  const gray=rgb[0]*.23+rgb[1]*.64+rgb[2]*.13;
  return rgb.map(c=>Math.round(mix(c,gray,light.visual.diffuse*.86)));
}

// The three depth bands provide bounded, batched painting without per-drop
// styles, gradients or allocations on each animation frame.
const bands = Array.from({length:3},(_,band) =>
  Array.from({length:[68,96,72][band]},(_,i)=>{
    const s=73+band*5317+i*2041;
    return {
      x:euclideanSeed(s), y:euclideanSeed(s+2), jitter:euclideanSeed(s+7)-.5,
      velocity:[225,340,470][band]+euclideanSeed(s+13)*[128,200,252][band],
      length:[5,9,14][band]+euclideanSeed(s+23)*[5,9,13][band],
      phase:euclideanSeed(s+37)*2*Math.PI,
    };
  }));
export function createRainScene() {
  const ripples=createPuddleRipples();
  return (ctx,t,rain,wetness,report,light,w,h,{compact=false}={})=>{
    if (rain < .01) return;
    rain=rainOpticalIntensity(rain,report);
    const drift=rainDrift(report?.windSpeed,report?.windDirection);
    const [r,g,b]=wetReflection(light).map(c=>Math.round(mix(c,232,light.day*.44+.34)));
    const wrapY=h+90, wrapX=w+150;
    ctx.save();
    for(const [band,particles] of bands.entries()){
      const count=Math.ceil(particles.length*(.14+.86*rain)*(compact?.72:1));
      const base=drift*(.48+band*.26);
      ctx.lineWidth=[.55,.83,1.19][band];
      ctx.strokeStyle=`rgba(${r},${g},${b},${(.15+band*.036+rain*.145)*(1-light.night*.26)})`;
      ctx.beginPath();
      for(let i=0;i<count;i++){
        const p=particles[i], fall=p.y*wrapY+t*p.velocity, cycle=Math.floor(fall/wrapY);
        const side=base+p.jitter*50;
        const x=wrap(p.x*wrapX+cycle*(57+p.jitter*77)+t*side,wrapX)-75;
        const y=wrap(fall,wrapY)-45;
        const len=p.length*(.82+.26*rain)*(.92+.08*Math.sin(t*1.8+p.phase));
        ctx.moveTo(x,y);
        ctx.lineTo(x+side/p.velocity*len,y+len);
      }
      ctx.stroke();
    }
    ctx.restore();
    // Reuse the bounded, seeded irregular surface impacts and trace masks.
    ripples(ctx,t,rain,wetness,{night:light.night,diffuse:light.visual.diffuse});
  };
}

// Grade only baked-in cool glints near the road depressions or known glazing.
// Canvas patch keeps the existing shapes, reflected silhouettes and texture;
// alpha feathering avoids painting a hard polygon on top of the illustration.
const roadAreas=[[1220,680,112,30],[1188,724,153,37],[1320,862,198,83]];
const panes=[[96,330,80,160],[197,366,86,146],[617,237,52,43],[825,256,30,45],
 [997,445,31,23],[1060,448,37,24],[1199,462,49,26],[1668,249,28,66]];
function glareRegionWeight(regions,x,y) {
  let w=0;
  for(const [cx,cy,rx,ry] of regions){
    const f=1-((x-cx)/rx)**2-((y-cy)/ry)**2;
    if(f>0)w=Math.max(w,clamp(f*2.4));
  }
  return w;
}
export function bakedBlue(r,g,b) {
  return clamp((b-r-15)/40)*clamp((g-r+5)/17);
}
export function makeRainReflectionPatch(source,sourceY,w,h,kind) {
  const road=kind==='road', top=road?637:164, bottom=road?h:514, left=road?1020:12;
  const out=document.createElement('canvas');
  // Tint at half resolution; the untouched plate carries all high-frequency detail.
  const width=w-left,height=bottom-top;
  out.width=Math.ceil(width/2);out.height=Math.ceil(height/2);
  const ctx=out.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,left,top+sourceY,width,height,0,0,out.width,out.height);
  const im=ctx.getImageData(0,0,out.width,out.height);
  const regions=road?roadAreas:panes;
  for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){
    const i=(y*out.width+x)*4, r=im.data[i], g=im.data[i+1], b=im.data[i+2];
    const s=bakedBlue(r,g,b)*glareRegionWeight(regions,left+(x+.5)*width/out.width,top+(y+.5)*height/out.height);
    const l=(r*.24+g*.65+b*.11);
    im.data[i]=l*.96+4;im.data[i+1]=l*.96+5;im.data[i+2]=l*.96+8;
    im.data[i+3]=Math.round(255*s);
  }
  ctx.putImageData(im,0,0);
  return {image:out,top,left,width,height};
}
