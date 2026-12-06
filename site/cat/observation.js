import rigManifest from './rig-manifest.mjs?v=31-tone-r6';
import {createCatRigRuntime,loadRigBitmap} from './cat-rig-runtime.mjs?v=31-bitmap';
import {createRigPose,wallPadPixels} from './rig-pose.mjs?v=31-candidate';
import { sceneLighting, prepareLights, catLighting } from './lighting.js?v=32';
import { createCloudSheet, makeDiffusePlate, skyPalette } from './weather-visual.js?v=32';
import { matteRoadTop, prepareMatteRoad, roadMoisture } from './puddles.js?v=2';
import { createCloudLayer, seasonFor } from './seasons.js?v=32';
import { readVisibleCats, pollInterval } from './positions.js?v=5';
import { createCatHint } from './cat-hint.js?v=1';
import { createCatMotion } from './cat-motion.js?v=28';
import { createSpatialMotion, neighborhoodRoutes } from './spatial-motion.mjs?v=5';
import { createSpatialTravel } from './spatial-travel.mjs?v=4';
import { createSpatialShelter } from './spatial-shelter.mjs?v=3';
import { createSpatialPerch } from './spatial-perch.mjs?v=4-rig-test';
import { createCrowdMotion } from './spatial-crowd.mjs?v=2';
import { createSpatialLife } from './spatial-life.mjs?v=2';
import { createCosmeticExits, visibilityCounts } from './spatial-visibility.mjs?v=1';
import { layoutVisibleCats } from './cat-layout.js?v=3';
import { createBodyFacing } from './body-facing.mjs?v=1';
import { createWeatherReader, forecastLead, formatForecastStatus, japanClock, weatherLabel, weatherRefreshInterval } from './conditions.js?v=14';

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
let catDisplayScale = 1;
let narrowScene = false;
new ResizeObserver(([entry]) => {
  // Recover some silhouette detail when the whole scene fits a narrow screen.
  catDisplayScale = mix(1.08, 1, clamp((entry.contentRect.width - 360) / 360));
  narrowScene = entry.contentRect.width < 520;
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
let lastWeatherAttempt = 0;
let weatherRequest;
const readWeather = createWeatherReader();
let nowInJapan;
let rain = 0;
let paused = motion.matches;
let currentLight;
const clouds = createCloudLayer();
const paintCloudSheet = createCloudSheet(W,340);
const catMotion = createCatMotion({ quiet:true });
const bodyFacing = createBodyFacing();
const directionGroups = Object.freeze(['front','front-right','back-right','back','back-left','front-left','left','right']);
let directionalAtlas, directionalRequest, lastDirectionalAttempt = -Infinity;
const spatialMotion = createSpatialMotion({ getRoutes: neighborhoodRoutes, quiet:true, neighborhood:true });
const spatialTravel = createSpatialTravel({ getLocalRoutes:neighborhoodRoutes });
const spatialShelter = createSpatialShelter({ quiet:true });
const spatialPerch = createSpatialPerch({ quiet:true, neighborhood:true });
const spatialLife = createSpatialLife({ quiet:true });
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

function ensureDirectionalAtlas(snapshot) {
  if ((rigOn&&snapshot.cats.length&&snapshot.cats.every(cat=>Object.hasOwn(rigManifest.cats,cat.id))) ||
      directionalAtlas || directionalRequest || !snapshot.cats.length ||
      Date.now() - lastDirectionalAttempt < pollInterval) return;
  lastDirectionalAttempt = Date.now();
  directionalRequest = image('./art/cats-directions.webp?v=1').then(atlas => {
    if (atlas.naturalWidth !== 15 * 128 || atlas.naturalHeight !== 100 * 10 * directionGroups.length) return;
    directionalAtlas = atlas;
    shadedFrames.clear();
    if (paused) render();
  }).catch(() => {
    // A failed optional atlas never changes the positions or prevents the legacy sprites drawing.
  }).finally(() => { directionalRequest = undefined; });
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

// Sample leaf tips and flower heads while keeping trunks, pots and walls fixed.
const leafClusters = [
  [290,42,60,29], [436,30,63,25], [540,54,41,31], [641,37,53,29],
  [741,26,53,21], [870,47,48,31], [920,101,55,54], [841,103,30,29],
  [385,288,49,47], [444,248,52,42], [512,285,53,44],
  [408,409,51,38], [544,493,40,39],
  [879,341,37,31], [921,370,35,26], [960,324,28,23],
  [1490,483,42,33], [1544,423,55,44], [1621,398,47,57],
  [133,611,73,63], [39,636,36,44], [32,797,31,57],
  [203,899,39,41], [310,852,48,49], [1557,733,51,56], [1621,811,48,53],
];

function prepareFoliage(atlas) {
  const sample = document.createElement('canvas');
  const pixels = sample.getContext('2d', { willReadFrequently: true });
  return leafClusters.map(([cx,cy,rx,ry], index) => {
    const x = cx-rx, y = cy-ry, w = rx*2, h = ry*2;
    sample.width = w;
    sample.height = h;
    pixels.drawImage(atlas,x,y+H,w,h,0,0,w,h);
    const image = pixels.getImageData(0,0,w,h);
    for (let row=0; row<h; row++) {
      for (let col=0; col<w; col++) {
        const p = (row*w+col)*4;
        const [r,g,b] = image.data.subarray(p,p+3);
        const chroma = Math.max(r,g)-b;
        const edge = 1 - ((col-rx)/rx)**2 - ((row-ry)/ry)**2;
        const leaf = r+g > 92 && b < Math.max(r,g)*.81;
        image.data[p+3] = leaf ? Math.round(255 * clamp(edge*2) * clamp((chroma-20)/29)) : 0;
      }
    }
    const matte = document.createElement('canvas');
    matte.width = w;
    matte.height = h;
    matte.getContext('2d').putImageData(image,0,0);
    const layer = document.createElement('canvas');
    layer.width = w;
    layer.height = h;
    return { x,y,w,h,matte,layer,phase:index*2.39 };
  });
}

function refreshLeafLayers() {
  for (const { x,y,w,h,matte,layer } of foliage) {
    const g = layer.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0,0,w,h);
    g.drawImage(background,x*scale,y*canvas.height/H,w*scale,h*canvas.height/H,0,0,w,h);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(matte,0,0);
  }
}

function drawFoliage(t) {
  const speed = report?.windSpeed ?? 5;
  const wind = clamp(speed / 22);
  // A visible baseline breeze with stronger motion as forecast wind increases.
  const strength = 7 + wind*13;
  const forecastDirection = -Math.sin((report?.windDirection ?? 250)*Math.PI/180);
  const direction = forecastDirection < 0 ? -1 : 1;
  for (const { x,y,w,h,layer,phase } of foliage) {
    const hanging = y < 120;
    const anchorY = hanging ? 0 : h;
    const across = direction > 0 ? x : W-x;
    const localTime = t-across/670;
    // Two slow waves vary the length and spacing of the gusts.
    const gust = smooth(clamp(.48 + .37*Math.sin(localTime*.82)
      + .24*Math.sin(localTime*1.38+1.1)));
    const bend = Math.sin(localTime*2.05+phase);
    const flutter = Math.sin(localTime*4.1+phase)*.13;
    const sway = strength*(direction*gust*.67 + (bend+flutter)*(.34+gust*.28));
    const lift = Math.sin(localTime*2.05+phase-.85)*strength*(.10+gust*.09);
    ctx.save();
    ctx.translate(x+w/2,y+anchorY);
    // Leaf tips travel farther than the base, with a slight rise and fall.
    const sign = hanging ? 1 : -1;
    ctx.transform(1,0,sign*sway/h,1+sign*lift/h,0,0);
    ctx.drawImage(layer,-w/2,-anchorY);
    ctx.restore();
  }
}

function paintRainRoad(light, wetness) {
  plate.save();
  plate.clip(rainRoad);
  // Recolor baked blue puddle reflections toward the same overcast skylight.
  if (light.visual.diffuse > .05) {
    plate.globalCompositeOperation = 'color';
    plate.globalAlpha = wetness*light.visual.diffuse*.73;
    plate.fillStyle = `rgb(${skyPalette(light,light.visual,.64,0).join(',')})`;
    plate.fillRect(0,565,W,H-565);
    plate.globalCompositeOperation = 'source-over';
  }
  plate.globalAlpha = wetness;
  const sheen = plate.createLinearGradient(0,565,0,H);
  const daylight = 1-light.night*.64;
  const reflected = skyPalette(light,light.visual,.64,0).join(',');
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
    glint.addColorStop(0,'rgba(171,195,215,0)');
    glint.addColorStop(.47,`rgba(196,218,234,${(.15+depth*.22)*daylight})`);
    glint.addColorStop(1,'rgba(171,195,215,0)');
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
  const wetness = roadMoisture(report);
  const gloss = smooth(wetness);
  const { flowers, byBand, lightPatches, matteRoad } = scenery;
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
  refreshLeafLayers();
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

const catFrame = document.createElement('canvas');
catFrame.width = 128;
catFrame.height = 100;
const catPaint = catFrame.getContext('2d');

// The dense v3 view shades each distinct pose at a given light state once,
// rather than running the filters on the large scene canvas every frame.
const shadedFrames = new Map();
const lightFilter = light => `saturate(${light.saturation}) contrast(${light.contrast}) brightness(${light.exposure})`;
function paintCatFrame(id, frame, facing, illumination, angleRow) {
  catPaint.clearRect(0,0,128,100);
  const atlas = angleRow < 0 ? sprites : directionalAtlas;
  const row = angleRow < 0 ? id : angleRow*10 + id;
  catPaint.drawImage(atlas,frame*128,row*100,128,100,0,0,128,100);
  catPaint.save();
  catPaint.globalCompositeOperation = 'source-atop';
  const direction = illumination.directional*facing;
  const shading = catPaint.createLinearGradient(direction < 0 ? 128 : 0,100,direction < 0 ? 0 : 128,0);
  shading.addColorStop(0, `rgba(35,55,90,${illumination.cool + Math.abs(direction)*.55})`);
  shading.addColorStop(1, `rgba(207,141,84,${illumination.warm})`);
  catPaint.fillStyle = shading;
  catPaint.fillRect(0,0,128,100);
  const skyReflection = catPaint.createLinearGradient(0,0,0,100);
  skyReflection.addColorStop(0, `rgba(113,132,163,${illumination.skyFill*.54})`);
  skyReflection.addColorStop(1,'rgba(113,132,163,0)');
  catPaint.fillStyle = skyReflection;
  catPaint.fillRect(0,0,128,100);
  catPaint.restore();
}
function bufferedCatFrame(id, frame, facing, illumination, filter, angleRow) {
  const key = [id, frame, facing, angleRow, illumination.directional, illumination.cool,
    illumination.warm, illumination.skyFill, filter].join('|');
  if (shadedFrames.has(key)) {
    const asset = shadedFrames.get(key);
    shadedFrames.delete(key);
    shadedFrames.set(key, asset);
    return asset;
  }
  const asset = document.createElement('canvas');
  asset.width = 128;
  asset.height = 100;
  const draw = asset.getContext('2d');
  if (!draw || !('filter' in draw)) return null;
  paintCatFrame(id, frame, facing, illumination, angleRow);
  draw.filter = filter;
  draw.drawImage(catFrame, 0, 0);
  shadedFrames.set(key, asset);
  if (shadedFrames.size > 64) shadedFrames.delete(shadedFrames.keys().next().value);
  return asset;
}


const rigOn=!new URL(location.href).searchParams.has('legacy');
const hasRig=id=>rigOn&&Object.hasOwn(rigManifest.cats,id);

const rigAssets=createCatRigRuntime(rigManifest,{baseURL:new URL('./art/rig/',import.meta.url),maxEntries:30,
  maxPending:2,loadImage:loadRigBitmap,keepIdentity:true,maxDecodedBytes:36*1024*1024,maxPendingBytes:27*1024*1024,onReady:()=>{if(paused&&background)render();}});
const rigPose=createRigPose({frameCount:rigAssets.frameCount,bridgeRest:true});
// One bounded small lighting buffer per supported ID, not per atlas or pose.
const rigPaintBank = new Map();
const quantizeTint = value => Math.round(value*128)/128;
function paintRig(id,sprite,light,day){
  // The neutral 3D sprite already contains form shading. Use the legacy
  // scene's light comparatively: a clear day in open ground is near 1,
  // shade/rain still attenuate it, and night is not daylight-normalized.
  let bank=rigPaintBank.get(id);
  if(!bank){
    const canvas=document.createElement('canvas');
    canvas.width=rigManifest.cell[0];canvas.height=rigManifest.cell[1];
    const graded=document.createElement('canvas');
    graded.width=canvas.width;graded.height=canvas.height;
    bank={canvas,graded,paint:canvas.getContext('2d'),grade:graded.getContext('2d'),url:'',key:''};
    rigPaintBank.set(id,bank);
  }
  const {canvas:buffer,paint:rigPaint}=bank;
  const w=buffer.width,h=buffer.height;
  const d=quantizeTint(light.directional),cool=quantizeTint(light.cool),
    warm=quantizeTint(light.warm),fill=quantizeTint(light.skyFill);
  const relativeExposure=light.exposure/mix(1.12,.83,day);
  const brightness=quantizeTint(relativeExposure),
    saturation=quantizeTint(light.saturation+day*.08),
    contrast=quantizeTint(light.contrast);
  const key=[sprite.sx,sprite.sy,d,cool,warm,fill,brightness,saturation,contrast].join('/');
  if(bank.url===sprite.url&&bank.key===key)return bank.graded;
  rigPaint.clearRect(0,0,w,h);
  rigPaint.drawImage(sprite.image,sprite.sx,sprite.sy,sprite.sw,sprite.sh,0,0,w,h);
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

const poses = { still: 8, stand: 8, sit: 9, sleep: 10, lie: 10, sniff: 11, crawl: 11, groom: 12, lick: 12, yawn: 8, crouch: 11, jump: 4, leap: 4, land: 11 };
function drawCat(cat, light) {
  const id = cat.sprite;
  const x = cat.x * W;
  const groundY = cat.y * H;
  const lift = cat.perching ? clamp(cat.liftPx || 0, 0, 180) : 0;
  const pad = hasRig(cat.id)?wallPadPixels(cat):0;
  const y = groundY - lift - pad;
  const shadowY = cat.perching ? groundY - clamp(cat.shadowLiftPx || 0, 0, lift)-(cat.onWall?pad:0) : groundY;
  const depth = cat.perching ? clamp(((cat.depthY ?? cat.y) - .59) / .29) :
    cat.layer === 'wall' ? .79 : clamp((cat.y - .59) / .29);
  const size = mix(.52, 1.07, depth) * (id === 2 ? 1.15 : 1) * catDisplayScale;
  const walk = cat.action === 'walk' || cat.action === 'trot';
  const crawl = cat.action === 'crawl';
  const grooming = cat.action === 'groom' && elapsed % 3.7 < 2.8;
  const walkFrame = (cat.spatial || cat.traveling) ? Math.min(7, Math.floor((cat.gaitPhase || 0) * 8)) : Math.floor(elapsed*8.6) % 8;
  const lifeFrame = Number.isInteger(cat.lifeFrame) && cat.lifeFrame >= 8 && cat.lifeFrame <= 12 ? cat.lifeFrame : null;
  const angleRow = directionalAtlas ? directionGroups.indexOf(cat.bodyDirection) : -1;
  const artFacing = angleRow < 0 ? cat.facing : 1;
  const glanceFrame = angleRow >= 0 && !walk && cat.glance ? (cat.glance < 0 ? 13 : 14) : null;
  const frame = walk ? walkFrame : glanceFrame ?? lifeFrame ?? (grooming ? poses.groom :
    cat.action === 'groom' ? poses.sit : cat.action === 'lick' ? poses.lick :
    cat.action === 'look' ? poses.still : cat.action === 'stretch' ? poses.sniff : (poses[cat.action] ?? poses.still));
  const bob = cat.bob || 0;
  const height = size*(crawl ? 83 : 100) + bob;
  const illumination = catLighting(x, y, light, report);
  if (cat.occlusion === 'under-car') {
    illumination.exposure *= clamp(cat.exposureScale ?? .68, .46, 1);
    illumination.skyFill *= .38;
  }
  const alpha = crawl ? .83 : 1;

  ctx.save();
  ctx.translate(Math.round(x), Math.round(shadowY));
  ctx.scale(size, size);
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
  ctx.scale(1,.108+soft*.025);
  const contact=ctx.createRadialGradient(0,0,37*(.77-.45*soft),0,0,37);
  contact.addColorStop(0,`rgba(12,15,22,${illumination.contact * shadowWeight})`);
  contact.addColorStop(1,'rgba(12,15,22,0)');
  ctx.fillStyle=contact;
  ctx.fillRect(-37,-37,74,74);
  ctx.restore();
  ctx.restore();

  const request=hasRig(cat.id)?rigPose.sample(cat,x,y,elapsed*1000,size):null;
  const sprite=request?rigAssets.getFrame(request):null;
  // Start only the immediate constrained next pose. All other banks remain
  // demand-loaded, and holding a pose never changes the cat's location.
  if(request){
    const upcoming=cat.shelterPhase==='settle'?'crawl':
      cat.perchPhase?.startsWith('crouch')?'jump':
      cat.airborne?'land':null;
    if(upcoming)void rigAssets.prefetch({id:cat.id,action:upcoming,direction:request.direction});
  }
  if(sprite){
    ctx.save();
    ctx.translate(x,y);
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    const rigFrame=paintRig(cat.id,sprite,illumination,light.day);
    ctx.globalAlpha *= alpha;
    ctx.filter='none';
    // Fixed orthographic ground marker; jump height is supplied only by the existing scene.
    const fit=.81/.65;
    ctx.drawImage(rigFrame,-64*size*fit,-(['lie','sleep','crawl','settle'].includes(sprite.action)?94:['sit','groom','yawn'].includes(sprite.action)?103:115)/150*100*size*fit,128*size*fit,100*size*fit);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(Math.round(x),Math.round(y+bob));
  ctx.scale(artFacing,1);
  if (cat.action === 'jump' || cat.action === 'leap') ctx.scale(1.035, .98);
  if (cat.action === 'crouch' || cat.action === 'land') ctx.scale(1.03, .93);
  const paw = cat.life ? clamp(cat.pawLift ?? 0, 0, 1) : 0;
  // New glance art changes the head, not the posture or position of the body.
  ctx.transform(1,angleRow < 0 ? (cat.head || 0)+paw*.012 : paw*.009,angleRow < 0 ? cat.tail || 0 : 0,1+(cat.breath || 0)+(angleRow < 0 ? cat.ear || 0 : 0),0,0);
  if (cat.life) {
    if (cat.bodyRoll) ctx.rotate(clamp(cat.bodyRoll,-.09,.09));
    ctx.scale(clamp(cat.bodyScaleX ?? 1, .91, 1.10),
      clamp((cat.bodyScaleY ?? 1) - clamp(cat.legTuck ?? 0, 0, 1)*.018, .88, 1.10));
  }
  if (cat.action === 'stretch') ctx.scale(1.07,.96);
  if (cat.action === 'yawn') ctx.scale(1.025,.97);
  ctx.imageSmoothingEnabled = false;
  const filter = lightFilter(illumination);
  const dense = visualLayout.cats.length > 3;
  const lit = dense ? bufferedCatFrame(id, frame, artFacing, illumination, filter, angleRow) : null;
  if (!lit) {
    paintCatFrame(id, frame, artFacing, illumination, angleRow);
    ctx.filter = filter;
  }
  ctx.globalAlpha *= alpha;
  ctx.drawImage(lit || catFrame,-64*size,-height+2,128*size,height);
  const yawning = cat.action === 'yawn' || cat.lifePhase === 'wake-yawn';
  const mouth = yawning ? clamp(cat.jawOpen ?? 1) :
    cat.life && cat.lifeFrame === 12 ? clamp(cat.tongue ?? 0) : 0;
  const muzzle = angleRow < 0 ? null : ({
    front:[64,42], 'front-right':[93,40], 'front-left':[35,40], left:[24,34], right:[104,34],
  })[cat.bodyDirection];
  if (mouth > .12 && (angleRow < 0 || (yawning && muzzle))) {
    ctx.fillStyle = yawning ? `rgba(66,28,32,${.83*mouth})` : `rgba(157,89,86,${.72*mouth})`;
    ctx.beginPath();
    const mx=muzzle ? (muzzle[0]-64)*size : (yawning ? 49 : 37)*size;
    const my=muzzle ? (muzzle[1]/100-1)*height+2 : (yawning ? -74 : -42)*size+2;
    ctx.ellipse(mx,my,1.8*size,(.8 + 2*mouth)*size,0,0,TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawVisibleCats(light) {
  if (positions.expiresAt <= Date.now()) {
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
  const visualCats = bodyFacing.sample(posedCats, visualTime, { reducedMotion: paused });
  lastVisualCats = visualCats;
  writeVisibility(visibilityCounts(positions, visualCats));
  const drawn = [...visualCats.filter(cat => !cat.concealed), ...cosmeticExits.sample(visualTime, paused)]
    .sort((a, b) => a.y - b.y || a.sprite - b.sprite);
  for (const cat of drawn) {
    ctx.save();
    if (cat.departure) ctx.globalAlpha = cat.departureAlpha;
    if (cat.layer === 'behindWall') ctx.clip(outsideDistantWall, 'evenodd');
    if (cat.layer === 'street' && cat.x > .80 && cat.occlusion !== 'wall-perch') ctx.clip(outsideGardenWall, 'evenodd');
    if (cat.action === 'crawl' || cat.occlusion === 'under-car') {
      ctx.clip(outsideCar, 'evenodd');
      ctx.clip(outsideCarportPost, 'evenodd');
    }
    drawCat(cat, light);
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
    ensureDirectionalAtlas(positions);
  } catch {
    positions = { status: 'error', expiresAt: 0, stateAt: null, cats: [] };
    setCatStatus(positions);
  } finally {
    positionRequest = undefined;
    if (paused) render();
  }
}

function weather(t) {
  if (rain < .01) return;
  ctx.save();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = `rgba(219,230,237,${.18+rain*.37})`;
  ctx.beginPath();
  for (let i=0; i<240; i++) {
    const velocity = 310+(i*213 % 275);
    const y = (i*1337 + t*velocity) % (H+60)-30;
    const x = (i*1379 + Math.floor((i*1337+t*velocity)/(H+60))*143+y*.14) % (W+40);
    ctx.moveTo(x,y);
    ctx.lineTo(x+3,y+12+(i%8));
  }
  ctx.stroke();
  ctx.clip(rainRoad);
  ctx.lineWidth = 1.2;
  for (let i=0; i<38; i++) {
    const x = 540+(i*271)%980;
    const y = 592+(i*137)%349;
    const cycle = (t*1.4+i*.381)%1;
    const width = 1 + cycle*(y-520)*.017;
    ctx.strokeStyle = `rgba(209,220,230,${(1-cycle)*rain*.31})`;
    ctx.beginPath();
    ctx.moveTo(x-width,y);
    ctx.lineTo(x+width,y);
    ctx.stroke();
  }
  ctx.restore();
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
  if (!paused) drawFoliage(elapsed);
  drawVisibleCats(currentLight);
  weather(elapsed);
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
    foliage = prepareFoliage(next.atlas);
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
      spatialCrowd.clear(); spatialLife.clear(); cosmeticExits.clear(); }
    resume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else {
      updateClock();
      updateWeather();
      updatePositions();
      resume();
    }
  });
  if (scenery.atlas) foliage = prepareFoliage(scenery.atlas);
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
