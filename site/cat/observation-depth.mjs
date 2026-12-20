import { snowScene, paintSnowflakes } from './snow-scene.mjs?v=1';
import { paintSnowSurfaces } from './snow-surfaces.mjs?v=1';
import {depthGroundGeometry,depthForeground,depthClips} from './scene-depth-web.mjs?v=41-web-depth';
import respManifest from './art/resp/resp-manifest.mjs?v=39-legacy';
import gestureManifest from './art/gesture/gesture-manifest.mjs?v=39-legacy';
import {createQuietGestures,quietIntent,quietEligible} from './quiet-gestures.mjs?v=39-legacy';
import {breathingLevel,breathingPose} from './breath-cycle.mjs?v=39-legacy';
import {createRainScene,makeRainReflectionPatch,wetReflection} from './rain-scene.mjs?v=1';
import { prepareFoliageMotion, refreshFoliageMotion, drawFoliageMotion } from './foliage.mjs?v=34-natural';
import { metricCatGeometry } from './metric-size.mjs?v=33-metric';
import {createRigPose,RIG_CLIP_FRAMES} from './rig-pose.mjs?v=35-quiet';
import { sceneLighting, prepareLights, catLighting, rigCoatGrade } from './lighting.js?v=38-coat';
import { createCloudSheet, makeDiffusePlate } from './weather-visual.js?v=32';
import { matteRoadTop, prepareMatteRoad, roadMoisture } from './puddles.js?v=2';
import { createCloudLayer, seasonFor } from './seasons.js?v=36-rain';
import { readVisibleCats, pollInterval } from './positions.js?v=6-action-pose';
import { paintActionPose } from './web-action-pose.mjs?v=1';
import { createCatHint } from './cat-hint.js?v=1';
import { createCatMotion } from './cat-motion.js?v=28';
import { createSpatialMotion, neighborhoodRoutes } from './spatial-motion-depth.mjs?v=41-web-depth';
import { createSpatialTravel } from './spatial-travel.mjs?v=4';
import { createSpatialShelter } from './spatial-shelter.mjs?v=3';
import { createSpatialPerch } from './spatial-perch.mjs?v=4-rig-test';
import { createCrowdMotion } from './spatial-crowd.mjs?v=34-grounded';
import { createSpatialLife } from './spatial-life.mjs?v=35-quiet';
import { createCosmeticExits, visibilityCounts } from './spatial-visibility.mjs?v=1';
import { layoutVisibleCats } from './cat-layout.js?v=34-grounded';
import { createBodyFacing } from './body-facing.mjs?v=1';
import { createWeatherReader, forecastLead, formatForecastStatus, japanClock, weatherLabel, weatherRefreshInterval } from './conditions.js?v=15';

const canvas = document.querySelector('#scene');
const ctx = canvas.getContext('2d', { alpha: false });
const clock = document.querySelector('#clock');
const conditions = document.querySelector('#conditions');
const catStatus = document.querySelector('#cat-status');
const catVisibility = document.querySelector('#cat-visibility');
const catOcclusionNote = document.querySelector('#cat-occlusion-note');
const catHint = createCatHint(canvas, catStatus);
const status = document.querySelector('#status');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

const W = 1672;
const H = 941;
const TAU = Math.PI * 2;
const scale = canvas.width / W;
let narrowScene = false, sceneCSSWidth=0;
new ResizeObserver(([entry]) => {
  sceneCSSWidth=entry.contentRect.width;
  narrowScene=sceneCSSWidth<520;
}).observe(canvas);
const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const mix = (a, b, f) => a + (b - a) * f;
const smooth = n => n * n * (3 - 2 * n);
const mask = points => {
  const path = new Path2D();
  points.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
  path.closePath();
  return path;
};

// Silhouettes follow the pixels of the fixed camera plate.
const car = mask([[474,424],[517,409],[587,414],[627,427],[688,480],[736,487],
  [773,503],[790,519],[800,540],[800,584],[771,594],[743,606],[722,608],
  [704,621],[676,626],[653,615],[633,582],[587,573],[570,516],[474,469]]);
const carportPost = mask([[656,310],[677,318],[679,659],[658,663]]);
const gardenWall = mask([[1420,515],[1672,515],[1672,941],[1548,890],[1411,821]]);
const distantWall = mask([[1262,488],[1298,485],[1314,476],[1330,490],
  [1350,504],[1355,642],[1321,645],[1295,629],[1256,608]]);
// The sheen follows the pavement, widening with the road towards the camera.
const rainRoad = mask([[1175,562],[1230,565],[1290,681],[1324,753],
  [1411,838],[1570,941],[310,941],[511,798],[666,684],[863,614],[1016,581]]);
const rainSky = document.createElement('canvas');
rainSky.width = W;
rainSky.height = 340;
const skyPaint = rainSky.getContext('2d');
const background = document.createElement('canvas');
background.width = canvas.width;
background.height = canvas.height;
const plate = background.getContext('2d', { alpha: false });
plate.setTransform(scale, 0, 0, canvas.height / H, 0, 0);
let sprites, scenery, dryRoad, seasonRequested;
let spriteCount = 0;
let expandedAtlasRequest;
let lastExpandedAtlasAttempt = -Infinity;
let foliage = [];
let positionRequest;
let positions = { status: 'unavailable', expiresAt: 0, stateAt: null, cats: [] };
let visualLayout = { cats: [], crowded: false };
let elapsed = 0;
let raf = 0;
let previous = 0;
let previousDraw = 0;
let gradeMinute = -1;
let report;
let snow = snowScene();
let lastWeatherAttempt = 0;
let weatherRequest;
const readWeather = createWeatherReader();
let nowInJapan;
let rain = 0;
let roadWetness=0;
const paintRainScene=createRainScene();
let paused = motion.matches;
let currentLight;
const clouds = createCloudLayer();
const paintCloudSheet = createCloudSheet(W,340);
const catMotion = createCatMotion({ quiet:true });
const bodyFacing = createBodyFacing();
const spatialMotion = createSpatialMotion({ getRoutes: neighborhoodRoutes, quiet:true, neighborhood:true,natural:true });
const spatialTravel = createSpatialTravel({ getLocalRoutes:neighborhoodRoutes });
// Rain shelter is a committed social location, not a renderer-initiated vignette.
const spatialShelter = createSpatialShelter({ quiet:true, mayStart:()=>false });
const spatialPerch = createSpatialPerch({ quiet:true, neighborhood:true });
const spatialLife = createSpatialLife({ quiet:true,natural:true });
const spatialCrowd = createCrowdMotion({ quiet:true, mayStart:id=>spatialLife.mayMove(id) });
const cosmeticExits = createCosmeticExits();
let lastVisualCats = [];

function image(filename) {
  const asset = new Image();
  asset.src = new URL(filename, import.meta.url);
  return asset.decode().then(() => asset);
}

async function loadCatAtlas(path, rows) {
  try {
    const atlas = await image('./art/' + path);
    if (atlas.naturalWidth !== 13 * 128 || atlas.naturalHeight !== 100 * rows) return null;
    spriteCount = rows;
    return atlas;
  } catch {
    return null;
  }
}

function ensureExpandedAtlas(snapshot) {
  if (spriteCount === 10 || expandedAtlasRequest ||
      Date.now() - lastExpandedAtlasAttempt < pollInterval ||
      !snapshot.cats.some(cat => cat.sprite >= 3)) return;
  lastExpandedAtlasAttempt = Date.now();
  expandedAtlasRequest = loadCatAtlas('cats-10.webp', 10);
  void expandedAtlasRequest.then(atlas => {
    if (!atlas) return; // Retain the old atlas and retry on a later polling cycle.
    sprites = atlas;
    setCatStatus(positions);
    if (paused) render();
  }).finally(() => { expandedAtlasRequest = undefined; });
}

function blendPatch(patch, x, y, light) {
  const width = patch.width;
  const height = patch.height / 3;
  for (const [band, alpha] of [1, light.day, light.night * (1-light.dusk*.86)].entries()) {
    plate.globalAlpha = alpha;
    plate.drawImage(patch,0,height*band,width,height,x,y,width,height);
  }
  plate.globalAlpha = 1;
}

function paintRainRoad(light, wetness) {
  plate.save();
  plate.clip(rainRoad);
  // Recolor baked blue puddle reflections toward the same overcast skylight.
  if (light.visual.diffuse > .05) {
    plate.globalCompositeOperation = 'color';
    plate.globalAlpha = wetness*light.visual.diffuse*.73;
    plate.fillStyle = `rgb(${wetReflection(light).join(',')})`;
    plate.fillRect(0,565,W,H-565);
    plate.globalCompositeOperation = 'source-over';
  }
  plate.globalAlpha = wetness;
  const sheen = plate.createLinearGradient(0,565,0,H);
  const daylight = 1-light.night*.64;
  const reflected = wetReflection(light).join(',');
  sheen.addColorStop(0,`rgba(${reflected},.14)`);
  sheen.addColorStop(.40,`rgba(${reflected},${.37*daylight})`);
  sheen.addColorStop(.77,`rgba(${reflected},${.22*daylight})`);
  sheen.addColorStop(1,'rgba(21,35,51,.26)');
  plate.fillStyle = sheen;
  plate.fillRect(0,565,W,H-565);

  // Broken highlights widen towards the camera and stay within the asphalt.
  for (let i=0; i<148; i++) {
    const depth = ((i*181)%997)/997;
    const y = Math.floor(573+depth*depth*367);
    const x = 1190 + (((i*311)%997)/997-.72)*(75+depth*1100);
    const width = 3 + depth*(8+(i*47)%56);
    const glint = plate.createLinearGradient(x-width,0,x+width,0);
    glint.addColorStop(0,`rgba(${reflected},0)`);
    glint.addColorStop(.47,`rgba(${reflected},${(.12+depth*.18)*daylight})`);
    glint.addColorStop(1,`rgba(${reflected},0)`);
    plate.fillStyle = glint;
    plate.fillRect(x-width,y,width*2,1+Math.floor(depth*2));
  }
  plate.restore();
}

const wetRoof = mask([[444,147],[480,121],[691,109],[783,127],[863,185],
  [843,196],[466,191]]);
const wetEdges = [
  [377,455,654,455], [1422,516,1672,513],
  [14,744,257,680], [0,831,355,723], [24,861,379,743],
  [650,439,838,382],
];

function paintWetSurfaces(light) {
  plate.save();
  plate.globalCompositeOperation = 'screen';
  plate.globalAlpha = 1-light.night*.64;
  const roof = plate.createLinearGradient(0,113,0,196);
  roof.addColorStop(0,'rgba(160,185,206,.30)');
  roof.addColorStop(.68,'rgba(115,146,172,.12)');
  roof.addColorStop(1,'rgba(115,146,172,0)');
  plate.fillStyle = roof;
  plate.fill(wetRoof);
  for (const [x1,y1,x2,y2] of wetEdges) {
    const edge = plate.createLinearGradient(x1,y1,x2,y2);
    edge.addColorStop(0,'rgba(167,189,205,0)');
    edge.addColorStop(.30,'rgba(167,189,205,.37)');
    edge.addColorStop(.68,'rgba(167,189,205,.22)');
    edge.addColorStop(1,'rgba(167,189,205,0)');
    plate.strokeStyle = edge;
    plate.lineWidth = 2.5;
    plate.beginPath();
    plate.moveTo(x1,y1);
    plate.lineTo(x2,y2);
    plate.stroke();
  }
  plate.restore();
}

function composePlate(light) {
  const raining = rainTarget() > 0;
  const wetness = roadWetness=Math.max(roadMoisture(report), snow.melt);
  const gloss = smooth(wetness);
  const { flowers, byBand, lightPatches, matteRoad } = scenery;
  const softenGlints = light.visual.diffuse > .22 && snow.phase !== 'snow' && (snow.depthCm ?? 0) < .001;
  if (softenGlints && light.day > .005) {
    const [image,y] = byBand(1);
    scenery.glazingReflection ??= makeRainReflectionPatch(image,y,W,H,'glass');
    scenery.roadReflection ??= makeRainReflectionPatch(image,y,W,H,'road');
  }
  for (const [band, alpha] of [[2,1],[1,light.day],[0,light.dusk*.48]]) {
    if (alpha < .001) continue;
    const [image, y] = byBand(band);
    plate.globalAlpha = alpha;
    plate.drawImage(image,0,y,W,H,0,0,W,H);
    if (band === 1 && light.visual.diffuse > .005) {
      scenery.diffuseDay ??= makeDiffusePlate(image,y,W,H);
      plate.globalAlpha = alpha*light.visual.diffuse;
      plate.drawImage(scenery.diffuseDay,0,0);
    }
    if (dryRoad) {
      const height = dryRoad.height/3;
      plate.globalAlpha = alpha*(1-gloss*.92);
      plate.drawImage(dryRoad,0,height*band,dryRoad.width,height,1020,657,dryRoad.width,height);
    }
    plate.save();
    plate.clip(rainRoad);
    plate.globalAlpha = alpha*(1-gloss*.92);
    plate.drawImage(matteRoad[band],0,matteRoadTop);
    plate.restore();
    if (band === 1 && softenGlints) for (const [patch, strength] of [
      [scenery.glazingReflection,.79],[scenery.roadReflection,.96*gloss],
    ]) {
      if (!patch) continue;
      plate.globalAlpha = alpha*light.visual.diffuse*strength;
      plate.drawImage(patch.image,patch.left,patch.top,patch.width,patch.height);
    }
    const patches = band === 0 ? lightPatches[0] : band === 2 ? lightPatches[1] : [];
    patches.forEach(({ patch, left, top }, index) => {
      plate.globalAlpha = alpha*(1-light.sources[index]);
      plate.drawImage(patch,left,top);
    });
  }
  plate.globalAlpha = 1;
  if (flowers) blendPatch(flowers,40,538,light);
  plate.filter = 'none';
  paintCloudSheet(plate,light,scenery.sky);
  if (raining) paintWetSurfaces(light);
  if (wetness > .01) {
    plate.fillStyle = `rgba(20,31,47,${wetness*.17})`;
    plate.fill(rainRoad);
    paintRainRoad(light,gloss*(raining ? .8 : .42));
  }
  if (light.dawn + light.dusk > .001) {
    const x = W*(.5+light.lightFrom*.28);
    const skyGlow = plate.createRadialGradient(x,270,20,x,270,560);
    skyGlow.addColorStop(0,`rgba(239,156,142,${light.dawn*.46+light.dusk*.26})`);
    skyGlow.addColorStop(1,'rgba(127,152,205,0)');
    plate.save();
    if (scenery.sky) {
      skyPaint.clearRect(0,0,W,340);
      skyPaint.fillStyle = skyGlow;
      skyPaint.fillRect(0,0,W,340);
      skyPaint.globalCompositeOperation = 'destination-in';
      skyPaint.drawImage(scenery.sky,0,0,W,340);
      skyPaint.globalCompositeOperation = 'source-over';
      plate.drawImage(rainSky,0,0);
    }
    plate.fillStyle = `rgba(155,165,219,${light.dawn*.07})`;
    plate.fillRect(0,0,W,H);
    plate.restore();
  }
  paintSnowSurfaces(plate,snow,light);
  refreshFoliageMotion(foliage,background,scale,canvas.height/H);
}

function drawClouds(t, light) {
  if (scenery.sky && light.visual.sheet < .98) ctx.drawImage(clouds(t,light,report,scenery.sky),0,0);
}

// Clip each cat against scene objects before painting it; repainting the
// background afterward would also erase other sprites already in that area.
function outside(path) {
  const visible = new Path2D();
  visible.rect(0, 0, W, H);
  visible.addPath(path);
  return visible;
}
const outsideCar = outside(car);
const outsideCarportPost = outside(carportPost);
const outsideGardenWall = outside(gardenWall);
const outsideDistantWall = outside(distantWall);

const lightFilter = light => `saturate(${light.saturation}) contrast(${light.contrast}) brightness(${light.exposure})`;
const rigPose=createRigPose({frameCount:request=>RIG_CLIP_FRAMES[request.action]??0,bridgeRest:true,natural:true});

// One bounded small lighting buffer per supported ID, not per atlas or pose.
const rigPaintBank = new Map();
const quantizeTint = value => Math.round(value*128)/128;
function paintRig(id,sprite,light,day,visual,underCar){
  let bank=rigPaintBank.get(id);
  if(!bank){
    const canvas=document.createElement('canvas');
    canvas.width=192;canvas.height=150;
    const graded=document.createElement('canvas');
    graded.width=canvas.width;graded.height=canvas.height;
    bank={canvas,graded,paint:canvas.getContext('2d'),grade:graded.getContext('2d'),url:'',key:''};
    rigPaintBank.set(id,bank);
  }
  const {canvas:buffer,paint:rigPaint}=bank;
  const w=buffer.width,h=buffer.height;
  const d=quantizeTint(light.directional),cool=quantizeTint(light.cool),
    warm=quantizeTint(light.warm),fill=quantizeTint(light.skyFill);
  const grade=rigCoatGrade(light,day,visual,underCar);
  const brightness=quantizeTint(grade.brightness),
    saturation=quantizeTint(grade.saturation),
    contrast=quantizeTint(grade.contrast);
  const key=[sprite.sx,sprite.sy,sprite.mirror,sprite.patch?.key,sprite.gesture?.key,d,cool,warm,fill,brightness,saturation,contrast].join('/');
  if(bank.url===sprite.url&&bank.key===key)return bank.graded;
  rigPaint.clearRect(0,0,w,h);
  rigPaint.save();
  if(sprite.mirror){rigPaint.translate(w,0);rigPaint.scale(-1,1);}
  rigPaint.drawImage(sprite.image,sprite.sx,sprite.sy,sprite.sw,sprite.sh,0,0,w,h);
  const cellScale=w/sprite.sw;
  for(const r of [sprite.patch,sprite.gesture])if(r){
    const [px,py,pw,ph]=[r.x,r.y,r.w,r.h].map(v=>v*cellScale);
    rigPaint.clearRect(px,py,pw,ph);
    rigPaint.drawImage(r.bank,r.sx,r.sy,r.w,r.h,px,py,pw,ph);
  }
  rigPaint.restore();
  rigPaint.globalCompositeOperation='source-atop';
  const tint=rigPaint.createLinearGradient(d<0?w:0,h,d<0?0:w,0);
  tint.addColorStop(0,`rgba(35,55,90,${cool+Math.abs(d)*.55})`);
  tint.addColorStop(1,`rgba(207,141,84,${warm})`);
  rigPaint.fillStyle=tint;rigPaint.fillRect(0,0,w,h);
  const sky=rigPaint.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,`rgba(113,132,163,${fill*.54})`);
  sky.addColorStop(1,'rgba(113,132,163,0)');
  rigPaint.fillStyle=sky;rigPaint.fillRect(0,0,w,h);
  rigPaint.globalCompositeOperation='source-over';
  // Apply the same optical filter to one small transparent surface, once.
  // Applying a Canvas filter to every composite on the 1280px scene can leave
  // a series of full-scene intermediates alive in low-memory browser backends.
  bank.grade.clearRect(0,0,w,h);
  bank.grade.filter=lightFilter({exposure:brightness,saturation,contrast});
  bank.grade.drawImage(buffer,0,0);
  bank.grade.filter='none';
  bank.url=sprite.url;bank.key=key;
  return bank.graded;
}

// Tight reaction strips retain the original sprite outside the ribs patch.
const breathing=new Map();
function breathFrame(id,pose,t){
 const spec=respManifest[pose];
 if(!spec)return null;
 let bank=breathing.get(pose);
 if(bank===undefined){
  breathing.set(pose,null);
  void image('./art/resp/'+pose+'.webp?v=39-legacy').then(asset=>{
   if(asset.width===spec.w*spec.frames&&asset.height===spec.h*10){
    breathing.set(pose,asset);if(paused)render();
   }
  }).catch(()=>{});
  return null;
 }
 if(!bank)return null;
 const f=breathingLevel(id,pose,t,spec.frames);
 return {...spec,bank,frame:f,key:pose+':'+f,sx:f*spec.w,sy:(Number(id)-1)*spec.h,pose};
}
// Lazy local strips, separate from the 3D atlas and frozen LINE renderer.
const quietGestures=createQuietGestures(),gestureBanks=new Map();
const gesturesByIntent={rest:['blinkStand'],sit:['neck','blinkSit'],stand:['ear','tail'],
  groom:['groom'],sniff:['sniff'],look:['look']};
function warmGesture(kind){
 const spec=gestureManifest[kind];
 if(!gestureBanks.has(kind)){
  gestureBanks.set(kind,null);
  void image('./art/gesture/'+kind+'.webp?v=39-legacy').then(asset=>{
   if(asset.width===spec.w*spec.frames&&asset.height===spec.h*10){
    gestureBanks.set(kind,asset);if(paused)render();
   }
  }).catch(()=>{});
 }
}
function gestureFrame(id,pulse){
 if(!pulse)return null;
 const {kind,level}=pulse,spec=gestureManifest[kind],bank=gestureBanks.get(kind);
 return bank?{...spec,bank,sx:(level-1)*spec.w,sy:(Number(id)-1)*spec.h,
   key:kind+':'+level}:null;
}
function drawCat(cat, light, geom) {
  if(!sprites)return;
  const id = cat.sprite;
  const {x,y,shadowY,size,atlasWidth} = geom;
  const illumination = catLighting(x, y, light, report);
  if (cat.occlusion === 'under-car') {
    illumination.exposure *= clamp(cat.exposureScale ?? .68, .46, 1);
    illumination.skyFill *= .38;
  }
  // Keep a confirmed cat opaque; actual foreground masks and the deliberately
  // short cosmetic departure still retain their original visibility rules.
  const wetFur = light.visual.liquid && cat.layer === 'street' && !cat.occlusion
    ? rainTarget()*clamp(((illumination.skyAccess??1)-.72)/.28) : 0;
  illumination.exposure *= 1-.045*wetFur;
  illumination.saturation *= 1-.08*wetFur;
  const request=rigPose.sample(cat,x,y,elapsed*1000,size);
  const a=request?.action??cat.action;
  const low = ['lie','loaf','sleep','settle','crawl'].includes(a);

  ctx.save();
  ctx.translate(geom.shadowX, shadowY);
  ctx.scale(geom.shadowScale, geom.shadowScale);
  const shadowWeight = cat.perching ? clamp(cat.shadowScale ?? 1, 0, 1) : 1;
  const soft = light.visual.diffuse;
  if (illumination.cast > .005) {
    ctx.save();
    ctx.translate(-illumination.shadowFrom,2);
    ctx.rotate(-.08);
    ctx.scale(1,.14+soft*.05);
    const radius = 43+soft*4;
    const edge = ctx.createRadialGradient(0,0,radius*(.83-soft*.51),0,0,radius);
    edge.addColorStop(0,`rgba(43,31,42,${illumination.cast * shadowWeight})`);
    edge.addColorStop(1,'rgba(43,31,42,0)');
    ctx.fillStyle=edge;
    ctx.fillRect(-radius,-radius,radius*2,radius*2);
    ctx.restore();
  }
  ctx.save();
  ctx.scale(low ? 1 : .79,.105+soft*.025);
  const r = low ? 37 : 32;
  const contact=ctx.createRadialGradient(0,0,r*(.79-.29*soft),0,0,r);
  contact.addColorStop(0,`rgba(12,15,22,${(illumination.contact+.055+.066*wetFur)*shadowWeight})`);
  contact.addColorStop(.65,`rgba(12,15,22,${(.09+.025*wetFur)*shadowWeight})`);
  contact.addColorStop(1,'rgba(12,15,22,0)');
  ctx.fillStyle=contact;
  ctx.fillRect(-r,-r,r*2,r*2);
  ctx.restore();
  ctx.restore();

  const gait=a==='walk'||a==='trot';
  const f=gait?Math.floor(((request?.phase??cat.gaitPhase??0)%1+1)%1*8):
    a==='sit'?9:a==='groom'?12:['lie','loaf','sleep','settle'].includes(a)?10:
    ['sniff','crawl','crouch','land'].includes(a)?11:8;
  const byAngle=cat.bodyDirection?.endsWith('left')?true:cat.bodyDirection?.endsWith('right')?false:cat.facing<0;
  const stable=quietEligible(cat,{legacyQuiet:true,reduced:motion.matches});
  const rest=breathingPose(a);
  const breath=stable&&rest?breathFrame(cat.id,rest,elapsed):null;
  const readable=52/128*atlasWidth*.84*(sceneCSSWidth/W)>=15;
  const intent=quietIntent(a,cat.action);
  if(stable&&intent)for(const kind of gesturesByIntent[intent]){
    if(readable||!kind.startsWith('blink'))warmGesture(kind);
  }
  const pulse=quietGestures.sample({id:cat.id,intent,t:elapsed,
    dir:byAngle,x:cat.x,y:cat.y,readable,enabled:stable});
  const gesture=gestureFrame(cat.id,pulse);
  const oldFrame=paintRig(cat.id,{image:sprites,url:sprites.src,sx:f*128,sy:id*100,
    sw:128,sh:100,mirror:byAngle,patch:breath?.frame?breath:null,gesture},
    illumination,light.day,light.visual,cat.occlusion==='under-car');
  // One isotropic 2D art registration per cat, not per pose; preserve metric depth and floor contact.
  const ratio=.84;
  const k=atlasWidth/192*ratio;
  ctx.save();ctx.translate(x,y);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(oldFrame,-96*k,-146*k,192*k,150*k);ctx.restore();
}

function drawVisibleCats(light) {
  if (positions.expiresAt <= Date.now()) {
    quietGestures.clear();
    if (positions.status === 'available') {
      positions = { ...positions, status: 'unavailable', cats: [] };
      setCatStatus(positions);
    }
    return;
  }
  // Both layers are cosmetic and share the existing visual clock/rAF. The
  // fixed layout remains authoritative for the hint and for crowded zones.
  const baseCats = visualLayout.cats;
  const body = catMotion.sample(baseCats, positions.stateAt, elapsed * 1000);
  const visualTime = elapsed * 1000;
  const hour = Number(nowInJapan.label.slice(0,2));
  const night = hour < 6 || hour >= 19;
  const parkedIds=new Set(baseCats.filter(cat=>spatialShelter.isActive(cat.id) ||
    spatialPerch.isActive(cat.id)).map(cat=>cat.id));
  const roaming = new Map(spatialMotion.sample(
    baseCats.filter(cat => !spatialTravel.isActive(cat.id) && !parkedIds.has(cat.id)),
    visualTime, { night, rain, parkedIds },
  ).map(cat => [cat.id, cat]));
  const localCats = body.map(pose => {
    const path = roaming.get(pose.id);
    if (!path?.spatial) {
      // A held slot must not cycle legs as if it were advancing.
      if (pose.lockPosition && pose.action === 'walk' && pose.sourceAction !== 'walk') {
        return { ...pose, action: 'still', bob: 0, pace: 0 };
      }
      return pose;
    }
    const bob = path.action === 'walk' ?
      Math.abs(Math.sin(path.gaitPhase * TAU)) * .95 * (path.pace ?? 1) :
      path.action === 'sleep' ? Math.sin(elapsed * .65 + path.sprite) * .4 : 0;
    return { ...pose, ...path, bob };
  });
  const traveled = spatialTravel.sample(localCats, visualTime, { reducedMotion: paused });
  const blockedIds = new Set(traveled.filter(cat => cat.travelCompleted || cat.traveling).map(cat => cat.id));
  const sheltered = spatialShelter.sample(traveled, visualTime, { reducedMotion: paused, blockedIds, rain });
  for (const cat of sheltered) if (cat.sheltering || cat.shelterCompleted) blockedIds.add(cat.id);
  const perched = spatialPerch.sample(sheltered, visualTime, {
    reducedMotion: paused, blockedIds, stateAt: positions.stateAt,
  });
  for (const cat of perched) if (cat.perching || cat.perchCompleted) blockedIds.add(cat.id);
  const uncrowded = spatialCrowd.sample(perched, visualTime, { baseCats, reducedMotion: paused, blockedIds });
  for (const cat of uncrowded) if (cat.crowdMoving || cat.crowdCompleted) blockedIds.add(cat.id);
  const posedCats = spatialLife.sample(uncrowded, visualTime, { reducedMotion: paused, rain, night, blockedIds });
  const actionPosedCats = posedCats.map(cat => paintActionPose(cat, visualTime, paused));
  const visualCats = bodyFacing.sample(actionPosedCats, visualTime, { reducedMotion: paused });
  lastVisualCats = visualCats;
  quietGestures.prune(new Set(visualCats.filter(cat=>!cat.concealed).map(cat=>cat.id)));
  writeVisibility(visibilityCounts(positions, visualCats));
  const drawn = [...visualCats.filter(cat => !cat.concealed), ...cosmeticExits.sample(visualTime, paused)]
    .map(cat => ({cat,geom:depthGroundGeometry(cat,metricCatGeometry(cat))}))
    .filter(({geom}) => geom)
    // Same geometry as the projection: the closer actor must cover the far
    // one, even if a ground step makes their screen baselines misleading.
    .sort((a,b)=>a.geom.px.pxPerM-b.geom.px.pxPerM ||
      a.cat.y-b.cat.y || a.cat.sprite-b.cat.sprite);
  for (const {cat,geom} of drawn) {
    ctx.save();
    if (cat.departure) ctx.globalAlpha = cat.departureAlpha;
    if (cat.layer === 'behindWall') ctx.clip(outsideDistantWall, 'evenodd');
    // Preserve original special-pose clips; ground-only depth clips are additive.
    const maskBits=depthForeground(cat,geom);
    if (maskBits&1) ctx.clip(depthClips[0], 'evenodd');
    if (maskBits&2) ctx.clip(depthClips[1], 'evenodd');
    if (cat.layer === 'street' && cat.x > .80 && cat.occlusion !== 'wall-perch') ctx.clip(outsideGardenWall, 'evenodd');
    if (cat.action === 'crawl' || cat.occlusion === 'under-car') {
      ctx.clip(outsideCar, 'evenodd');
      ctx.clip(outsideCarportPost, 'evenodd');
    }
    drawCat(cat, light, geom);
    ctx.restore();
  }
}

let previousVisibilityKey;
function writeVisibility(counts) {
  const key = counts ? [counts.confirmed, counts.drawn, counts.hidden, counts.undrawn].join('/') : 'unavailable';
  if (key === previousVisibilityKey) return;
  previousVisibilityKey = key;
  catOcclusionNote.hidden = !counts?.hidden;
  catOcclusionNote.textContent = counts?.hidden ? `（うち${counts.hidden}匹は演出で一時的に物陰）` : '';
  if (!counts) {
    delete catVisibility.dataset.confirmed;
    delete catVisibility.dataset.drawn;
    delete catVisibility.dataset.hidden;
    catVisibility.textContent = '最新の確定状態がないため、画面の内訳は表示していません。';
    return;
  }
  catVisibility.dataset.confirmed = counts.confirmed;
  catVisibility.dataset.drawn = counts.drawn;
  catVisibility.dataset.hidden = counts.hidden;
  catVisibility.textContent = `確定：${counts.confirmed}匹。画面に描画：${counts.drawn}匹。演出で遮蔽：${counts.hidden}匹。` +
    (counts.undrawn ? `画像未準備：${counts.undrawn}匹。` : '');
}

function setCatStatus(snapshot) {
  visualLayout = layoutVisibleCats(snapshot.cats.filter(cat => cat.sprite < spriteCount),{neighborhood:true,previous:visualLayout.cats});
  if (snapshot.status !== 'available') {
    spatialMotion.clear();
    spatialTravel.clear();
    spatialShelter.clear();
    spatialPerch.clear();
    spatialCrowd.clear();
    spatialLife.clear();
    bodyFacing.clear();
    cosmeticExits.clear();
    writeVisibility(null);
    lastVisualCats = [];
  }
  catHint.sync(visualLayout.cats.length === snapshot.cats.length ? snapshot : null);
  if (snapshot.status === 'error') {
    catStatus.textContent = '位置フィードの通信または形式エラー';
    return;
  }
  if (snapshot.status !== 'available') {
    catStatus.textContent = '確認できる新しい保存状態がありません';
    return;
  }
  const asOf = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(snapshot.stateAt));
  const count = snapshot.cats.length;
  catStatus.textContent = '区域代表点・状態確定 ' + asOf + '　' +
    (count ? '観測可能な猫 ' + count + '匹' : '観測可能範囲内に猫はいません') +
    (visualLayout.cats.length < count ? '（画像未取得：表示 ' + visualLayout.cats.length + '匹）' :
      visualLayout.crowded ? '（同じ区域に重なって見える場合があります）' : '');
}

async function updatePositions() {
  if (document.hidden || positionRequest) return;
  positionRequest = readVisibleCats();
  try {
    const next = await positionRequest;
    try {
      const visualTime = elapsed * 1000;
      spatialTravel.advance(positions, next, lastVisualCats.filter(cat => !cat.sheltering && !cat.perching && !cat.crowdMoving),
        visualTime, { reducedMotion: paused });
      cosmeticExits.advance(positions, next, lastVisualCats, visualTime, paused);
    } catch {
      // Presentation must never invalidate an otherwise valid feed snapshot.
      spatialTravel.clear();
      cosmeticExits.clear();
    }
    positions = next;
    setCatStatus(positions);
    ensureExpandedAtlas(positions);
  } catch {
    positions = { status: 'error', expiresAt: 0, stateAt: null, cats: [] };
    setCatStatus(positions);
  } finally {
    positionRequest = undefined;
    if (paused) render();
  }
}

function weather(t) {
  paintRainScene(ctx,t,rain,roadWetness,report,currentLight,W,H,{compact:narrowScene});
}

function render() {
  const minute = nowInJapan.minute;
  if (minute !== gradeMinute) {
    const forecastTime = Date.parse(`${nowInJapan.date}T${nowInJapan.label}:00+09:00`);
    currentLight = sceneLighting(forecastTime, report);
    gradeMinute = minute;
    composePlate(currentLight);
  }
  ctx.setTransform(scale,0,0,canvas.height/H,0,0);
  ctx.drawImage(background,0,0,W,H);
  drawClouds(elapsed,currentLight);
  if (!paused) drawFoliageMotion(ctx,foliage,elapsed,report);
  paintSnowflakes(ctx,snow,currentLight,elapsed,W,H,{compact:narrowScene,foreground:false});
  drawVisibleCats(currentLight);
  weather(elapsed);
  paintSnowflakes(ctx,snow,currentLight,elapsed,W,H,{compact:narrowScene});
}

function frame(now) {
  raf = 0;
  if (document.hidden) return;
  const frameInterval = paused ? 250 : narrowScene ? 42 : 32;
  if (now - previousDraw >= frameInterval) {
    const step = !paused && previous ? Math.min(.1,(now-previous)/1000) : 0;
    if (!paused) {
      elapsed += step;
      rain = mix(rain,rainTarget(),1 - Math.exp(-step*2));
    }
    previous = previousDraw = now;
    render();
  }
  raf = requestAnimationFrame(frame);
}

function resume() {
  if (document.hidden || raf) return;
  previous = 0;
  raf = requestAnimationFrame(frame);
}

function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function rainTarget() {
  if (!report || Math.abs(Date.now()+forecastLead-report.forecastAt) >= 45*60000) return 0;
  if (snow.phase === 'snow') return 0;
  if (snow.phase === 'sleet') return Math.min(.45,.12+(report.snowLiquidRainMm ?? 0)*.4);
  const label = weatherLabel(report.code);
  return Math.min(1, (report.rain + report.showers) * 2 + (label === '雨' || label === '雷雨' ? .4 : 0));
}

function updateClock() {
  const previousDate = nowInJapan?.date;
  nowInJapan = japanClock(new Date(report?.forecastAt ?? Date.now()+forecastLead));
  if (nowInJapan.date !== previousDate) refreshSeason();
  clock.textContent = nowInJapan.display + ' 葛飾の4時間後の予報';
  clock.dateTime = nowInJapan.date + 'T' + nowInJapan.label + ':00+09:00';
  if (paused) render();
}

async function updateWeather() {
  if (weatherRequest || document.hidden || Date.now() - lastWeatherAttempt < 60000) return;
  lastWeatherAttempt = Date.now();
  weatherRequest = readWeather();
  try {
    const result = await weatherRequest;
    report = result.report;
    snow = snowScene(report);
    gradeMinute = -1;
    updateClock();
    conditions.textContent = formatForecastStatus(result);
    conditions.dataset.forecastState = result.status;
    if (result.failure) conditions.dataset.forecastFailure = result.failure;
    else delete conditions.dataset.forecastFailure;
    if (report) {
      conditions.dataset.forecastTarget = new Date(report.forecastAt).toISOString();
      conditions.dataset.forecastFetched = new Date(report.fetchedAt).toISOString();
      conditions.dataset.forecastSource = report.source;
    } else {
      delete conditions.dataset.forecastTarget;
      delete conditions.dataset.forecastFetched;
      delete conditions.dataset.forecastSource;
    }
  } finally {
    weatherRequest = undefined;
    gradeMinute = -1;
    if (paused) {
      rain = rainTarget();
      render();
    }
  }
}

async function loadSeason(season) {
  const base = season === 'rainy' ? 'springgreen' : season;
  const [atlas, sky, flowers] = await Promise.all([
    image(`./art/season-${base}-v2.webp`),
    image(`./art/sky-${base}.webp`),
    season === 'rainy' ? image('./art/hydrangea.webp') : null,
  ]);
  return prepareScenery({ atlas, sky, flowers });
}

function prepareScenery(scenery) {
  const { atlas, legacy } = scenery;
  const byBand = band => atlas ? [atlas, H*band] : [legacy[band],0];
  return { ...scenery, byBand, lightPatches:prepareLights(byBand,W,H), matteRoad:prepareMatteRoad(byBand) };
}

function refreshSeason() {
  const season = seasonFor(nowInJapan.date);
  if (season === seasonRequested) return;
  seasonRequested = season;
  loadSeason(season).then(next => {
    if (seasonRequested !== season) return;
    scenery = next;
    foliage = prepareFoliageMotion(next.atlas,H,season);
    gradeMinute = -1;
    if (paused) render();
  }).catch(() => {
    // The current scene stays on screen if a replacement cannot load.
  });
}

async function start() {
  const season = seasonFor(japanClock(new Date(Date.now()+forecastLead)).date);
  seasonRequested = season;
  [scenery, sprites, dryRoad] = await Promise.all([
    loadSeason(season).catch(async () => prepareScenery({
      legacy: await Promise.all(['alley','day','night'].map(name => image(`./art/${name}.webp`))),
    })),
    loadCatAtlas('cats.webp', 3),
    image('./art/dry-road-shadow.webp').catch(() => null),
  ]);
  motion.addEventListener('change', event => {
    paused = event.matches;
    if (paused) { spatialTravel.clear(); spatialShelter.clear(); spatialPerch.clear();
      spatialCrowd.clear(); spatialLife.clear(); cosmeticExits.clear(); quietGestures.clear(); }
    resume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop();
      quietGestures.clear();
    }
    else {
      updateClock();
      updateWeather();
      updatePositions();
      resume();
    }
  });
  if (scenery.atlas) foliage = prepareFoliageMotion(scenery.atlas,H,season);
  updateClock();
  render();
  status.hidden = true;
  resume();
  updateWeather();
  updatePositions();
  setInterval(updatePositions, pollInterval);
  setInterval(updateClock, 1000);
  setInterval(updateWeather, weatherRefreshInterval);
}

start().catch(error => {
  status.textContent = '風景を読み込めませんでした。再読み込みしてください。';
  console.error(error);
});
