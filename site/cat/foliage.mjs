// Authored plant interiors on the locked 1672×941 camera plate. Windows,
// carport, roof, walls, utility poles, planters and the large trunk are not
// candidates at all. Tight crops are intentional: don't warp the silhouette
// of an entire branch painted into the same plate as a building.
const shared = [
  [88,613,136,57,false,'flowers'],
  [1589,775,64,67,false,'leaf'],
];
const growing = [
  [482,22,97,67,true,'leaf'],
  [690,7,88,70,true,'leaf'],
  [877,77,89,73,true,'leaf'],
  [1530,414,62,65,false,'leaf'],
];
const dormant = [
  [825,94,30,24,true,'winter'],
  [916,134,23,19,true,'winter'],
];
const clamp = x => Math.min(1, Math.max(0, x));
const smooth = x => { const t = clamp(x); return t*t*(3-2*t); };
function plantColor(r,g,b,season,kind) {
  const bright = Math.max(r,g,b);
  const green = g > 43 && g-r >= 7 && g-b >= 17;
  const yellow = g > 77 && r-g < 23 && g-b > 33;
  const red = season === 'autumn' && r > 118 && r-g > 25 && g > 50 && g-b > 16;
  const petal = (season === 'spring' || kind === 'flowers') &&
    ((r > 151 && g > 109 && b > 98 && g-r < 24 && b-g < 45) ||
     (kind === 'flowers' && r > 92 && r-g > 31 && b-g > 9));
  if (kind === 'winter') return r>103 && g>60 && r-g>15 && g-b>19 && b<bright*.60;
  return green || yellow || red || petal;
}
function layer(w,h,read=false) {
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return [c,c.getContext('2d',read ? {willReadFrequently:true} : undefined)];
}
export function prepareFoliageMotion(atlas, height, season) {
  return [...shared,...(season==='winter'?dormant:growing)].flatMap(([x,y,w,h,top,kind],i) => {
    const [matte, m] = layer(w,h,true);
    m.drawImage(atlas,x,y+height,w,h,0,0,w,h);
    const src = m.getImageData(0,0,w,h).data;
    const inside=new Uint8Array(w*h);
    for(let p=0;p<inside.length;p++) {
      inside[p]=Number(plantColor(src[p*4],src[p*4+1],src[p*4+2],season,kind));
    }
    const mask=m.createImageData(w,h);
    let active=0;
    // Require plant pixels three pixels in every direction. The sampling
    // displacement and filter footprint cannot then borrow adjacent masonry.
    for(let row=3;row<h-3;row++) for(let col=3;col<w-3;col++) {
      let ok=true;
      for(let yy=-3;yy<=3&&ok;yy++) for(let xx=-3;xx<=3;xx++) {
        if(!inside[(row+yy)*w+col+xx]){ok=false;break;}
      }
      if(!ok)continue;
      const edge=Math.min(col,row,w-1-col,h-1-row);
      mask.data[(row*w+col)*4+3]=Math.round(255*smooth((edge-2)/7));
      active++;
    }
    if(!active)return [];
    m.putImageData(mask,0,0);
    const [sample,s]=layer(w,h),[frame,f]=layer(w,h);
    return [{x,y,w,h,top,matte,sample,s,frame,f,phase:i*2.39}];
  });
}
export function refreshFoliageMotion(foliage, background, sx, sy) {
  for (const {x,y,w,h,s} of foliage) {
    s.drawImage(background,x*sx,y*sy,w*sx,h*sy,0,0,w,h);
  }
}
export function drawFoliageMotion(ctx, foliage, seconds, weather) {
  const speed=weather?.windSpeed;
  if(!Number.isFinite(speed)||speed<=1||!foliage.length)return;
  const a=smooth((speed-1)/32);
  const direction=Number.isFinite(weather.windDirection)?-Math.sin(weather.windDirection*Math.PI/180):0;
  for (const {x,y,w,h,top,matte,sample,frame,f,phase} of foliage) {
    const t=seconds-(direction<0 ? 1672-x : x)/880;
    const gust=smooth(.49+.28*Math.sin(t*.69)+.22*Math.sin(t*1.19+1.3));
    const bend=Math.sin(t*2.09+phase)*.49+Math.sin(t*3.77+phase)*.14;
    const dx=a*(direction*gust*.86+bend)*1.62;
    const dy=a*Math.sin(t*2.09+phase-.8)*.58*(top?1:-1);
    f.globalCompositeOperation='source-over';
    f.clearRect(0,0,w,h);
    f.drawImage(sample,dx,dy);
    // The destination matte never moves. The original plant outline, gaps
    // between leaves and any fixed artwork underneath remain pinned.
    f.globalCompositeOperation='destination-in';
    f.drawImage(matte,0,0);
    ctx.drawImage(frame,x,y);
  }
}
