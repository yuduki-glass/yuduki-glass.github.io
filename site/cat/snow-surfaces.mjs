// Snow deposition masks traced on the 1672 × 941 neighborhood plate;
// coordinates below are in half-resolution authoring space.
const surfaces = [
  ['roof', .22, 2.8, [[203,82],[245,58],[329,48],[374,57],[416,77],[401,80],[328,80],[257,83]]],
  ['roof', .3, 3.1, [[774,80],[818,58],[836,48],[836,56],[813,68],[777,85]]],
  ['roof', .24, 2.5, [[660,217],[682,198],[703,194],[717,200],[716,218],[678,219]]],
  ['roof', .4, 3, [[490,198],[544,197],[550,208],[481,210]]],
  // The carport's top receives snow, but its underside and parking bay do not.
  ['roof', .3, 2.9, [[163,145],[352,127],[412,176],[397,173],[351,138],[163,153]]],
  ['wall', .16, 1.35, [[418,227],[443,226],[465,232],[464,235],[439,231],[418,231]]],
  ['wall', .16, 1.4, [[714,261],[751,257],[835,264],[835,268],[747,265],[713,267]]],
  ['wall', .28, 1.6, [[0,384],[49,373],[57,375],[56,380],[0,396]]],
  ['wall', .26, 1.8, [[119,347],[166,330],[182,335],[180,339],[118,356]]],
  ['plant', .14, 2, [[23,328],[34,313],[45,305],[56,310],[65,314],[86,300],[100,286],[114,298],[122,315],[114,328],[90,322],[61,332],[34,334]]],
  ['plant', .36, 3, [[650,258],[670,246],[684,250],[698,266],[690,273],[680,269],[667,268],[655,276]]],
  ['plant', .35, 3.4, [[804,226],[815,214],[826,222],[835,218],[835,249],[810,245]]],
  ['plant', .18, 2.3, [[277,366],[288,350],[301,331],[308,343],[313,356],[302,367]]],
  ['grass', .16, 2.8, [[733,417],[760,412],[786,425],[813,431],[835,430],[835,452],[816,443],[799,436],[769,428]]],
  ['grass', .17, 3.1, [[82,462],[113,443],[152,426],[195,405],[183,418],[134,446],[97,469]]],
  ['car', 1.1, 6.7, [[349,246],[364,246],[379,249],[392,257],[394,262],[380,259],[362,254],[354,252]]],
  ['edge', .75, 4.8, [[144,470],[245,395],[318,359],[390,319],[434,306],[456,300],[419,318],[362,346],[305,374],[222,426],[170,470]]],
  ['edge', .8, 4.8, [[624,330],[670,382],[722,421],[797,470],[824,470],[766,427],[714,410],[671,374],[630,331]]],
  ['asphalt', 3.3, 13, [[477,299],[609,296],[632,338],[666,375],[727,425],[795,470],[170,470],[243,417],[321,375],[397,332]]],
  ['parking', 1.9, 8.5, [[299,340],[323,322],[391,311],[415,304],[400,316],[351,335],[305,354]]],
];
const clamp=(x)=>Math.max(0, Math.min(1,x));
const unit = (seed) => {
  let n = Math.imul(seed ^ 0x68bc21eb, 0x27d4eb2d);
  n = Math.imul(n ^ n >>> 15, 0x85ebca6b);
  return ((n ^ n >>> 16) >>> 0) / 4294967296;
};
const authored = surfaces.map(([name,start,full,points],index)=>{
  const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0]));
  const minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));
  const count=Math.ceil(Math.min(165, 12 + (maxX-minX)*(maxY-minY)/200));
  const patches=Array.from({length:count},(_,i)=>{
    const seed=2001+index*513+i*17, x=minX+unit(seed)*(maxX-minX), y=minY+unit(seed+1)*(maxY-minY);
    const perspective=.33+.67*y/471, r=(.6+unit(seed+2)*5.1)*perspective;
    return {x,y,r,oval: .35+unit(seed+3)*.38, grade:unit(seed+4), tone:unit(seed+5)};
  });
  return {name,start,full,points,patches};
});

export function snowSurfaceCoverage(depthCm, temperature, start, full, name) {
  if (!Number.isFinite(depthCm) || depthCm <= 0) return 0;
  const warm = Number.isFinite(temperature) ? clamp(temperature/7) : 0;
  const retention = name === 'asphalt' || name === 'parking' ? 1-.4*warm :
    name === 'edge' || name === 'car' ? 1-.23*warm : 1-.11*warm;
  const layer=clamp((depthCm*retention-start)/(full-start));
  return layer*layer*(3-2*layer);
}

// Compose once with the existing backdrop pass, before foliage and cats.
// No pixels are drawn for missing or explicitly zero depth.
export function paintSnowSurfaces(ctx, scene, light) {
  if (!Number.isFinite(scene?.depthCm) || scene.depthCm <= 0) return;
  const day=clamp(Number.isFinite(light?.day) ? light.day : .75);
  const dusk=clamp(Number.isFinite(light?.dusk) ? light.dusk : 0);
  const rgb=[Math.round(119+109*day+24*dusk), Math.round(146+91*day+8*dusk), Math.round(180+66*day-7*dusk)];
  ctx.save();
  ctx.scale(2,2);
  for (const {name,start,full,points,patches} of authored) {
    const a=snowSurfaceCoverage(scene.depthCm,scene.temperature,start,full,name);
    if (!a) continue;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for(const p of points.slice(1)) ctx.lineTo(...p);
    ctx.closePath();
    ctx.clip();
    const loose=['plant','grass','edge','parking','asphalt'].includes(name);
    const strength=name==='car' ? .43 : name==='roof' ? .68 : .61;
    if (!loose) {
      ctx.fillStyle=`rgba(${rgb.join(',')},${strength*a})`;
      ctx.fill();
    }
    for(const {x,y,r,oval,grade,tone} of patches){
      if(grade>a*.9+.07) continue;
      const alpha=clamp((loose ? .26 : .11)+tone*.32)*Math.min(1,a*2+.18);
      ctx.fillStyle=`rgba(${rgb.map(c=>Math.min(255,c+8)).join(',')},${alpha})`;
      ctx.beginPath();
      if (name==='asphalt' || name==='edge' || name==='parking') {
        // Crumbled windrows and wet traces instead of oval islands. Each patch
        // follows the ground foreshortening and still stays inside its mask.
        const length=r*(1.1+a)*(name==='asphalt' ? 1.35 : 2.0);
        const width=r*oval*(.42+a*.54);
        ctx.globalAlpha=name==='asphalt' ? .46 : .82;
        ctx.moveTo(x-length,y+width*.28);
        ctx.lineTo(x-length*.66,y-width*.28);
        ctx.lineTo(x-length*.30,y-width*(.72+tone*.3));
        ctx.lineTo(x+length*.21,y-width*.50);
        ctx.lineTo(x+length*.78,y-width*.65);
        ctx.lineTo(x+length,y+width*.20);
        ctx.lineTo(x+length*.36,y+width*.57);
        ctx.lineTo(x+length*.10,y+width*(.76+tone*.43));
        ctx.lineTo(x-length*.53,y+width*.57);
        ctx.closePath();
      } else ctx.ellipse(x,y,r*(.65+a),r*oval,0,0,2*Math.PI);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}
