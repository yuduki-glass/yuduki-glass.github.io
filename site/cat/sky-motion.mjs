// A distant visual vignette, not an observed bird count. No clock-bound
// regular loop. A given weather/date makes the same quiet window locally.
const clamp=x=>Math.max(0,Math.min(1,x));
function frac(n){return n-Math.floor(n);}
function rand(n){return frac(Math.sin(n*123.721+10.9)*12345.1235);}
export function distantBirdFlight(seconds, light, weather){
  if(!weather||light?.day<.35||light?.night>.16||light?.visual?.liquid||
     (weather.rain??0)+(weather.showers??0)>.02||(weather.windSpeed??99)>25||
     light?.visual?.cover>.79)return null;
  // Roughly one opportunity every 14–20 minutes, skipping some windows.
  const window=Math.floor(seconds/1080), day=Math.floor((weather.forecastAt??0)/86400000);
  const seed=window+day*119;
  const start=118+rand(seed)*760, length=13+rand(seed+1)*8;
  const active=seconds-window*1080-start;
  if(rand(seed+8)>.74||active<0||active>length)return null;
  const x=rand(seed+2)>.48?-1:1, y=79+rand(seed+3)*70;
  const phase=active/length, strength=clamp(phase*7)*clamp((1-phase)*7);
  return {size:rand(seed+4)>.69?3:rand(seed+5)>.6?2:1,x,y,phase,strength,active,seed};
}
export function drawDistantBirds(ctx,t,light,weather){
  const f=distantBirdFlight(t,light,weather);
  if(!f)return;
  ctx.save();
  ctx.fillStyle='#303541';
  ctx.globalAlpha=.74*f.strength;
  for(let i=0;i<f.size;i++){
   const x=Math.round((f.x>0?946:1654)+f.x*(f.phase*654-i*16));
   const y=Math.round(f.y+Math.sin(f.phase*2)*15+i*5+Math.sin(f.active*.87+i)*1.6);
   const wing=Math.round(Math.sin(f.active*8.05+i*1.87)*1.6);
   ctx.fillRect(x-1,y,3,1);
   ctx.fillRect(x-3,y+wing,2,1);
   ctx.fillRect(x+2,y+wing,2,1);
  }
  ctx.restore();
}
