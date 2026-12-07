import { weatherVisual } from './weather-visual.js?v=32';
// Same location as the forecast. Angles are in degrees, azimuth clockwise from north.
export const forecastSite = Object.freeze({ latitude: 35.74, longitude: 139.85 });
const rad = Math.PI / 180;
const dayMs = 86400000;
const clamp = n => Math.max(0, Math.min(1, n));
const fade = (from, to, value) => {
  const t = clamp((value-from)/(to-from));
  return t*t*(3-2*t);
};

export function solarPosition(timestamp, { latitude, longitude } = forecastSite) {
  // Solar coordinates from mean longitude and anomaly, with local sidereal rotation.
  const days = timestamp/dayMs - 10957.5;
  const mean = (280.46 + .9856474*days) % 360 * rad;
  const anomaly = (357.528 + .9856003*days) % 360 * rad;
  const ecliptic = mean + (1.915*Math.sin(anomaly) + .02*Math.sin(2*anomaly))*rad;
  const obliquity = (23.439 - .0000004*days)*rad;
  const ascension = Math.atan2(Math.cos(obliquity)*Math.sin(ecliptic), Math.cos(ecliptic));
  const declination = Math.asin(Math.sin(obliquity)*Math.sin(ecliptic));
  const hour = ((280.46061837 + 360.98564736629*days + longitude) % 360)*rad - ascension;
  const lat = latitude*rad;
  const altitude = Math.asin(Math.sin(lat)*Math.sin(declination) + Math.cos(lat)*Math.cos(declination)*Math.cos(hour));
  const azimuth = Math.atan2(Math.sin(hour), Math.cos(hour)*Math.sin(lat) - Math.tan(declination)*Math.cos(lat)) + Math.PI;
  return { altitude: altitude/rad, azimuth: azimuth/rad };
}

// Minutes in JST. Each house has its own evening and morning routine.
const houses = [
  [16*60+15, 22*60+37, 5*60+42, 7*60+22],
  [16*60+40, 23*60+44, 4*60+53, 6*60+42],
  [17*60+5, 23*60+10, 5*60+21, 7*60+5],
  [16*60+30, 22*60+13, 6*60+4, 7*60+38],
];

export function sceneLighting(timestamp, weather) {
  const { altitude, azimuth } = solarPosition(timestamp);
  const minute = ((Math.floor(timestamp/60000)+540)%1440+1440)%1440;
  const visual = weatherVisual(weather);
  const cloudCover = visual.cover;
  const skyInColor = .16 + .84*visual.direct;
  const twilight = fade(-14,-3,altitude)*(1-fade(1,14,altitude));
  const morning = azimuth < 180;
  const lightFrom = Math.sin((azimuth-270)*rad);
  const daylight = fade(-9,12,altitude);
  const street = (1-fade(-7,-1,altitude));
  const homesDarkness = 1-fade(-5,11,altitude);
  const sources = houses.map(([on, off, wake, leave], index) => {
    const evening = fade(on,on+35,minute) * (1-fade(off,off+17,minute));
    const early = fade(wake,wake+18,minute) * (1-fade(leave-23,leave,minute));
    return Math.max(evening,early)*homesDarkness*(1-index*.045);
  });
  const late = fade(22*60+45,23*60+30,minute)*(1-fade(28*60+15,29*60,minute));
  const predawn = 1-fade(4*60+15,5*60,minute);
  sources.push(street, street*(1-Math.max(late,predawn)*.86));
  return {
    cloudCover, visual,
    day: daylight,
    night: 1-daylight,
    dawn: morning ? twilight*skyInColor : 0,
    dusk: morning ? 0 : twilight*skyInColor,
    lightFrom,
    lowSun: 1-fade(0,55,altitude),
    sources,
  };
}

const sources = [
  // The foreground panes, plaster, planters, curb and car share the same source.
  [[152,354,155,217,.98],[174,416,187,237,.93],[205,599,227,198,.85],
    [143,713,191,106,.86],[350,721,199,91,.68],[758,504,107,95,.67]],
  [[1056,445,39,35,.99],[1062,469,51,42,.65]],
  [[1198,457,42,37,.99],[1205,481,62,47,.65],[1110,514,24,24,.83]],
  [[1411,350,28,35,.98]],
  // The security lamp stays on after bedtime, including its pavement reflection.
  [[1204,372,42,49,.96],[1216,430,63,113,.85],[1179,614,109,70,.92],
    [1174,721,105,114,.85]],
  [[1438,378,53,363,.86],[1417,668,76,143,.91],[1251,825,78,132,.94],
    [788,808,101,77,.88]],
];

// Prepare the unlit pixels once for each loaded plate. The original lit plate
// supplies the source and bounce light with the exact same dimmer value.
export function prepareLights(sourceForBand, width, height) {
  return [0, 2].map(band => {
    const [image, y] = sourceForBand(band);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image,0,y,width,height,0,0,width,height);
    return sources.map(regions => {
      const left = Math.max(0, Math.floor(Math.min(...regions.map(([x,,rx]) => x-rx))));
      const top = Math.max(0, Math.floor(Math.min(...regions.map(([,y,,ry]) => y-ry))));
      const right = Math.min(width, Math.ceil(Math.max(...regions.map(([x,,rx]) => x+rx))));
      const bottom = Math.min(height, Math.ceil(Math.max(...regions.map(([,y,,ry]) => y+ry))));
      const w = right-left, h = bottom-top;
      const pixels = ctx.getImageData(left,top,w,h);
      const strength = new Float32Array(w*h);
      for (const [cx,cy,rx,ry,intensity] of regions) {
        const x0 = Math.max(left,Math.floor(cx-rx)), y0 = Math.max(top,Math.floor(cy-ry));
        const x1 = Math.min(right,Math.ceil(cx+rx)), y1 = Math.min(bottom,Math.ceil(cy+ry));
        for (let y = y0; y < y1; y++) {
          const vertical = ((y-cy)/ry)**2;
          for (let x = x0; x < x1; x++) {
            const distance = ((x-cx)/rx)**2 + vertical;
            const i = (y-top)*w + x-left;
            strength[i] = Math.max(strength[i], intensity*(1-fade(.32,1,distance)));
          }
        }
      }
      const { data } = pixels;
      for (let i = 0; i < strength.length; i++) {
        const p = i*4;
        const [r,g,b] = [data[p],data[p+1],data[p+2]];
        const warm = fade(8,52,r-b) * fade(2,45,g-b);
        data[p] = Math.min(r, b*.65+9);
        data[p+1] = Math.min(g, b*.72+10);
        data[p+2] = b*.82 + 6;
        data[p+3] = 255*warm*strength[i];
      }
      const patch = document.createElement('canvas');
      patch.width = w;
      patch.height = h;
      patch.getContext('2d').putImageData(pixels,0,0);
      return { patch, left, top };
    });
  });
}

const emitters = [[152,354],[1056,445],[1198,457],[1411,350],[1204,372],[1438,378]];
// Soft shade from the carport and the foreground wall in scene coordinates.
const shelter = [[628,588,220,118,.72],[1490,723,155,250,.57]];

export function catLighting(x, y, light, weather) {
  const { liquid: rain, diffuse } = light.visual;
  const twilight = light.dawn + light.dusk;
  let shade = 0;
  for (const [cx,cy,rx,ry,amount] of shelter) {
    shade = Math.max(shade, amount*(1-fade(.04,1,((x-cx)/rx)**2+((y-cy)/ry)**2)));
  }
  let local = 0, localDirection = 0;
  sources.forEach((regions, index) => {
    const dimmer = light.sources[index];
    if (!dimmer) return;
    let footprint = 0;
    for (const [cx,cy,rx,ry,intensity] of regions) {
      footprint = Math.max(footprint, intensity*(1-fade(.18,1,((x-cx)/rx)**2+((y-cy)/ry)**2)));
    }
    const [sx,sy] = emitters[index];
    const distance = Math.hypot(sx-x, sy-y);
    const contribution = dimmer*footprint/(1+(distance/480)**2)*(1-.45*shade);
    local += contribution;
    localDirection += contribution*(sx-x)/Math.max(1,distance);
  });
  local = clamp(local);
  const sun = light.day*(1-diffuse)*(1-shade);
  const directional = light.lightFrom*(sun*.14 + twilight*.12) + localDirection*.30;
  // Shelter blocks directional light more than broad skylight. Keep indirect
  // night illumination on upward surfaces, including in the carport.
  const ambient = (.28+.56*light.day+.11*twilight)*(1-shade*(.20+.23*sun));
  const skyFill = light.night*(1-.32*shade)*(1-.35*diffuse);
  return {
    exposure: (ambient+local*.19+skyFill*.095)*(rain ? .78 : 1-.14*diffuse),
    saturation: .63+.27*light.day-.18*diffuse,
    contrast: 1-.12*diffuse*light.day,
    cool: light.night*(1-.8*local)*.24+diffuse*.045,
    warm: twilight*.27+local*.37,
    skyFill,
    skyAccess: 1-.57*shade,
    directional,
    shadowFrom: light.lightFrom*sun*light.lowSun*15 + localDirection*9,
    cast: sun*.16 + local*.10,
    contact: .25-.08*diffuse,
  };
}

// The 3D sprites already contain directional and occlusion shading. The broad
// daylight from a cloudy sky still reaches exposed fur, even when the warm
// sunset band or direct sunlight is weak. Do not apply it to deep night.
export function rigCoatGrade(light,day,visual,underCar=false) {
  const baseExposure=light.exposure/(1.12+(.83-1.12)*day);
  const baselineSaturation=light.saturation+day*.08;
  const openSky=light.skyAccess??1;
  const broadSky=visual.diffuse*fade(.07,.42,day)*openSky*(underCar?.32:1);
  return {
    brightness:baseExposure+broadSky*(.05+.19*(1-day)),
    saturation:Math.min(1,baselineSaturation+broadSky*(.045+.24*(1-day))),
    contrast:light.contrast,
  };
}
