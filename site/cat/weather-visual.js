// Presentation only. The forecast and the canonical LINE input are not changed.
const clamp = n => Math.max(0, Math.min(1, n));
const smooth = (lo, hi, n) => { const x = clamp((n-lo)/(hi-lo)); return x*x*(3-2*x); };
const mix = (a,b,n) => a+(b-a)*n;
const rainCodes = new Set([51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99]);
const snowCodes = new Set([71,73,75,77,85,86]);

export function weatherVisual(report) {
  const code = report?.code;
  const measured = Number.isFinite(report?.cloudCover) ? clamp(report.cloudCover/100) : .38;
  const fog = code === 45 || code === 48;
  const liquid = rainCodes.has(code) || (report?.rain ?? 0)+(report?.showers ?? 0) > 0;
  const snow = snowCodes.has(code);
  // Cloud cover is the continuous input. Code 3 denotes an overcast sky,
  // so a lower coarse-grid fraction must not turn it into a blue scene.
  const minimum = liquid ? .90 : fog ? .94 : snow ? .84 : code===3 ? .88 : code===2 ? .48 : code===1 ? .16 : 0;
  const cover = Math.max(measured, minimum);
  const sheet = smooth(.42,.88,cover);
  const direct = 1-smooth(.18,.94,cover);
  return { cover, sheet, direct, diffuse: 1-direct, liquid, fog, snow };
}

function field(x,y) {
  return .43*Math.sin(x*7.9+y*3.6+1.3*Math.sin(x*5.4-y*2.1))+.27*Math.sin(x*18.1-y*7.1+.5+Math.cos(x*12+y*4))
    +.16*Math.sin(x*38.6+y*19.4+.9)+.08*Math.cos(x*66+y*36);
}

export function skyPalette(light, visual, y, variation) {
  const day = light.day;
  const storm = visual.liquid ? .94 : visual.fog ? .12 : visual.snow ? .34 : .32;
  const brightness = mix(1,.81,storm);
  const horizon = Math.pow(y,.68);
  const noon = [mix(161,218,horizon),mix(171,221,horizon),mix(186,228,horizon)];
  const night = [mix(24,51,horizon),mix(30,59,horizon),mix(43,74,horizon)];
  const low = light.dawn + light.dusk;
  return noon.map((c,i)=> Math.round(mix(night[i],c*brightness,day) +
    variation*(visual.fog ? 8 : 24)*(.38+day*.62) + low*[16,7,2][i]));
}

export function createCloudSheet(width,height) {
  const texture=document.createElement('canvas');
  texture.width=256; texture.height=64;
  const paint=texture.getContext('2d');
  const layer=document.createElement('canvas');
  layer.width=width; layer.height=height;
  const mask=layer.getContext('2d');
  const density=Array.from({length:256*64},(_,i)=>field((i%256)/255,(i>>8)/63));
  return (ctx,light,skyMask) => {
    if (!skyMask || light.visual.cover < .13) return;
    const v=light.visual;
    const data=paint.createImageData(256,64);
    const brokenOpacity = smooth(.18,.77,v.cover)*.92;
    const rows = Array.from({length:64},(_,y)=>skyPalette(light,v,y/63,0));
    const noiseScale=(v.fog ? 8 : 24)*(.38+light.day*.62);
    for(let i=0;i<density.length;i++){
      const n=density[i];
      const cloudBank = 1-smooth(-.26,.38,n+(.58-v.cover)*1.35);
      const alpha = v.sheet+(1-v.sheet)*brokenOpacity*cloudBank;
      const rgb=rows[i>>8], tint=n*noiseScale;
      const off=i*4;
      data.data[off]=rgb[0]+tint; data.data[off+1]=rgb[1]+tint;
      data.data[off+2]=rgb[2]+tint; data.data[off+3]=255*alpha;
    }
    paint.putImageData(data,0,0);
    mask.clearRect(0,0,width,height);
    mask.drawImage(texture,0,0,width,height);
    mask.globalCompositeOperation='destination-in';
    mask.drawImage(skyMask,0,0,width,height);
    mask.globalCompositeOperation='source-over';
    ctx.drawImage(layer,0,0);
  };
}

// Relight only the light/shade contrast encoded in the daytime reference,
// keeping edges, textures and material hues. Blend back by skylight density.
export function makeDiffusePlate(image,y,width,height) {
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,y,width,height,0,0,width,height);
  const pixels=ctx.getImageData(0,0,width,height);
  const a=pixels.data;
  for(let i=0;i<a.length;i+=4){
    const r=a[i],g=a[i+1],b=a[i+2], l=(r*.22+g*.68+b*.10)/255;
    const warm=clamp((r-b)/75);
    const shadeLift=28*4*l*(1-l)*(1-l);
    const highlight=36*l*l*(.44+.56*warm);
    const gain=shadeLift-highlight;
    const saturation=1-.11*l;
    const mean=l*255;
    a[i]=mean+(r-mean)*saturation+gain-5*warm*l;
    a[i+1]=mean+(g-mean)*saturation+gain;
    a[i+2]=mean+(b-mean)*saturation+gain+3*l;
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}
