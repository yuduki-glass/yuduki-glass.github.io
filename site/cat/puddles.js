import { solarPosition } from './lighting.js?v=1';

const hourMs = 3600000;
const clamp = (n,min=0,max=1) => Math.max(min,Math.min(max,n));

function dryingHours({ temperature=15, humidity=70, windSpeed=6, cloudCover=50 }, at) {
  const sun = clamp(solarPosition(at).altitude/45)*(1-clamp(cloudCover/100)*.8);
  return clamp(.43 + clamp((100-humidity)/100)*.85 +
    clamp((temperature-10)/30,-.25,.65) + clamp(windSpeed/35,0,.75) + .95*sun, .28, 3);
}

// Visual estimate using completed precipitation intervals and a proportional
// estimate for the elapsed part of the forecast hour containing the target.
export function roadMoisture(report) {
  if (!report) return 0;
  let water = 0;
  for (const { end, amount, ...weather } of report.roadHours) {
    const fraction = clamp((report.forecastAt-(end-hourMs))/hourMs);
    if (fraction <= 0) continue;
    const evaporation = .35 * dryingHours(weather, end-hourMs/2)*fraction;
    water = Math.max(0,water*Math.exp(-evaporation)-.025*fraction);
    if (amount > 0) water = Math.min(1.7,water + .81*Math.sqrt(amount*fraction));
  }
  return clamp(water);
}

// These areas contain highlights painted into the reference plates.
// Coordinates use the original plate, including its perspective.
const stripTop = 563, stripWidth = 1672, stripHeight = 378;
const regions = [
  [1174,621,148,80], [1170,704,167,115], [1251,822,131,143],
  [782,857,124,103], [1058,896,120,73], [1234,704,36,170],
];

export function prepareMatteRoad(byBand) {
  return [0,1,2].map(band => {
    const [image, y] = byBand(band);
    const patch = document.createElement('canvas');
    patch.width = stripWidth;
    patch.height = stripHeight;
    const ctx = patch.getContext('2d', { willReadFrequently:true });
    ctx.drawImage(image,0,y+stripTop,stripWidth,stripHeight,0,0,stripWidth,stripHeight);
    const pixels = ctx.getImageData(0,0,stripWidth,stripHeight);
    const { data } = pixels;
    for (let row=0; row<stripHeight; row++) {
      const py = row+stripTop;
      for (let x=650; x<1420; x++) {
        // Keep the manhole's original metal rim and small highlights.
        if (((x-759)/90)**2+((py-770)/26)**2 < 1) continue;
        let influence = 0;
        for (const [cx,cy,rx,ry] of regions) {
          const edge = clamp(1-((x-cx)/rx)**2-((py-cy)/ry)**2);
          influence = Math.max(influence,clamp(edge*2.2));
        }
        const i = (row*stripWidth+x)*4;
        const r=data[i], g=data[i+1], b=data[i+2];
        const warm = clamp((r-b-(band===2?5:12))/(band===2?29:50));
        const glare = clamp((r*.32+g*.56+b*.12-(band===1?146:band===0?104:49))/(band===2?55:85));
        const removal = band===1 ? glare*.55 : Math.max(warm*.99,glare*.9);
        const neutral = band===2 ? Math.min(72,b*.67+13) : Math.min(150,b*.77+39);
        data[i] = Math.min(r,neutral+(band===0?28:band===2?10:4));
        data[i+1] = Math.min(g,neutral+4);
        data[i+2] = Math.min(b,neutral+13);
        data[i+3] = 255*influence*removal;
      }
      data.fill(0,row*stripWidth*4,(row*stripWidth+650)*4);
      data.fill(0,(row*stripWidth+1420)*4,(row+1)*stripWidth*4);
    }
    ctx.putImageData(pixels,0,0);
    return patch;
  });
}

export const matteRoadTop = stripTop;
