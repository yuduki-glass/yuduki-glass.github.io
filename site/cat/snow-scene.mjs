// Forecast-only presentation. No persistence, network, or changes to cat state.
const HOUR = 3600000;
const snowCodes = new Map([[71,.26],[73,.58],[75,1],[77,.18],[85,.38],[86,.83]]);
const mixCodes = new Map([[68,.27],[69,.6],[83,.31],[84,.62]]);
const amount = x => Number.isFinite(x) && x >= 0 ? x : null;
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));

export function precipPhase(code, snowCm = null, rainMm = null, provider = 'open-meteo') {
  snowCm = amount(snowCm);
  rainMm = amount(rainMm);
  const base = snowCodes.get(code);
  const explicitMix = provider === 'dwd' ? mixCodes.get(code) : undefined;
  // Don't recast freezing rain, hail, or a non-snow target from a neighboring hour.
  const mixed = explicitMix !== undefined || (provider === 'open-meteo' &&
    (base !== undefined || [51,53,55,61,63,65,80,81,82].includes(code)) && snowCm > 0 && rainMm > 0);
  const level = explicitMix ?? (snowCm > 0 && (mixed || base !== undefined) ?
    clamp(.22+.53*Math.sqrt(snowCm),.24,1) : base ?? 0);
  return { phase:mixed ? 'sleet' : base !== undefined ? 'snow' : 'none', level };
}

export function snowScene(report) {
  const phase = precipPhase(report?.code,report?.snowfallCm,report?.snowLiquidRainMm,report?.snowProvider);
  const depthCm = amount(report?.snowDepthCm);
  let melt = 0;
  // Only between two valid depths from the same source and on the positive-
  // temperature portions of rows. Diminishing depth is a visual runoff cue,
  // not an estimate of water equivalent or a replacement for precipitation.
  if (depthCm !== null && Number.isFinite(report?.forecastAt)) {
    const target = report.forecastAt;
    let previous = null;
    for (const row of report.snowDepthHistory ?? []) {
      if (!Number.isFinite(row?.at) || row.at > target || row.at < target-6*HOUR ||
          (previous && row.at <= previous.at)) continue;
      const depth = amount(row.depthCm);
      if (depth === null) { previous = null; continue; }
      if (previous && row.at-previous.at === HOUR && row.temperature > 0 && previous.depth > depth) {
        const warmth = clamp(row.temperature/4,.2,1);
        melt += Math.min(2,previous.depth-depth)*.28*warmth*Math.exp(-.46*(target-row.at)/HOUR);
      }
      previous = {at:row.at,depth};
    }
    if (previous && target>previous.at && target-previous.at < HOUR &&
        previous.depth>depthCm && report.temperature > 0) {
      melt += Math.min(1,previous.depth-depthCm)*.28*clamp(report.temperature/4,.2,1);
    }
  }
  return {...phase, depthCm, melt:clamp(melt,0,.65),temperature:report?.temperature,
    speed:amount(report?.windSpeed), direction:amount(report?.windDirection)};
}

const wrap = (p,n) => ((p % n)+n)%n;
function rng(seed) {
  return () => {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  };
}
const random=rng(731883);
const particles = Array.from({length:275},()=>Array.from({length:9},random));
const colors = ['#adc4dd','#c1d1ec','#e2d0b6','#e1eaf0','#f4f6f9'];

export function paintSnowflakes(ctx,scene,light,t,w=1672,h=941,{compact=false,foreground=true}={}) {
  if (scene.phase === 'none' || !scene.level) return;
  const count=Math.min(particles.length,Math.round((28+243*scene.level)*(compact ? .67 : 1)));
  const wind = scene.speed !== null && scene.direction !== null ?
    clamp(scene.speed,0,65)*(-Math.sin(scene.direction*Math.PI/180)) : 0;
  const night=clamp(light?.night??0);
  const warmLeft=clamp(light?.sources?.[4]??0);
  const warmRight=clamp(light?.sources?.[5]??0);
  const sleet = scene.phase === 'sleet';
  const bands=[[],[],[],[],[]];
  // One path per tone; build flake geometry once per layer.
  for (let i=0;i<count;i++) {
    const [u,v,d,s,j,o,p,q,k]=particles[i];
    if ((d>=.65)!==foreground) continue;
    const depth=.25+.75*d*d, grit=sleet && k<.46;
    const fall=(24+42*s+34*scene.level+42*grit)*depth;
    const margin=24;
    const gust=(Math.sin(t*(.9+j)+q*6.28)-Math.sin(q*6.28))*(5+15*d);
    const x=wrap(u*(w+2*margin)+(wind*2.8+(o-.5)*13)*t*depth+gust,w+2*margin)-margin;
    const y=wrap(v*(h+2*margin)+t*fall,h+2*margin)-margin;
    const r=(1.40+3.65*p)*depth*(sleet ? .88 : 1);
    const lit=night>.45 && (warmLeft*Math.exp(-((x/w-.72)**2*41+(y/h-.48)**2*16)) +
      warmRight*Math.exp(-((x/w-.86)**2*47+(y/h-.54)**2*17))) > .25;
    const b=night>.45 ? lit?2:d<.42?0:1 : d<.6?3:4;
    bands[b].push(x,y,r,grit?r*1.40:r*(.70+.37*j),q*Math.PI);
  }
  const alpha=[.39,.60,.70,.68,.82];
  ctx.save();
  for (const [b,points] of bands.entries()) {
    if (!points.length) continue;
    ctx.beginPath();
    for(let i=0;i<points.length;i+=5) {
      const x=points[i], y=points[i+1], r=points[i+2];
      ctx.moveTo(x+r,y);
      ctx.ellipse(x,y,r,points[i+3],points[i+4],0,Math.PI*2);
    }
    ctx.globalAlpha=alpha[b]*(sleet ? .77 : 1);
    ctx.fillStyle=colors[b];
    ctx.fill();
  }
  ctx.restore();
}
