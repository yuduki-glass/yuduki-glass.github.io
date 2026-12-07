import {metricFootprint} from './metric-size.mjs?v=33-metric';

// Ground-footpoint envelopes traced in normalized coordinates on the fixed
// camera plate. These are renderer guides, not engine zone boundaries.
// Make no placement guesses for a new feed zone/anchor/layer.
const envelopes = {
  ALLEY: {
    anchor: [.57, .76],
    polygon: [[.50,.755],[.61,.683],[.73,.639],[.763,.663],[.797,.724],
      [.829,.807],[.787,.862],[.482,.861]],
    slots: [[.625,.715],[.52,.80],[.67,.775],[.73,.702],[.77,.785],
      [.62,.837],[.72,.836],[.80,.815],[.51,.846],[.69,.675],
      [.72,.652],[.63,.755],[.56,.833],[.77,.742],[.59,.79]],
  },
  LOT: {
    anchor: [.45,.665],
    polygon: [[.431,.656],[.485,.649],[.528,.649],[.513,.686],
      [.467,.722],[.431,.718]],
    slots: [[.492,.670],[.463,.702],[.435,.697],[.512,.658],
      [.480,.686],[.452,.683],[.467,.659],[.497,.685],[.462,.711],
      [.507,.674],[.444,.709],[.477,.699],[.440,.675]],
  },
};

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function inPolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function placementAllowed(cat, x, y) {
  if (x === cat.x && y === cat.y) return true;
  const area = envelopes[cat.zone];
  return cat.layer === 'street' && !!area &&
    Math.abs(cat.x - area.anchor[0]) < 1e-6 && Math.abs(cat.y - area.anchor[1]) < 1e-6 &&
    inPolygon(x, y, area.polygon);
}

function spriteRect(cat, x, y) {
  return metricFootprint(cat,{x,y})??[x-.055,y-.12,x+.055,y+.01];
}

function overlap(a, b) {
  return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
}

const scenicRest = {
  ALLEY:[[.450,.860],[.513,.817],[.625,.73],[.723,.651],[.774,.731],[.779,.80],[.706,.84],[.540,.905]],
  LOT:[[.490,.672],[.510,.664],[.472,.702],[.435,.705],[.450,.677],[.499,.685]],
};
const scenicAlley=[[.42,.846],[.513,.785],[.59,.700],[.728,.626],[.764,.617],
  [.804,.725],[.833,.812],[.755,.876],[.563,.925],[.443,.909]];
const samePin=(a,b)=>Math.abs(a.x-b.x)<1e-6&&Math.abs(a.y-b.y)<1e-6;
function scenicAllowed(cat,x,y) {
  const a=envelopes[cat.zone]?.anchor;
  return cat.zone==='ALLEY'&&cat.layer==='street'&&a&&
    Math.abs(cat.x-a[0])<1e-6&&Math.abs(cat.y-a[1])<1e-6&&inPolygon(x,y,scenicAlley);
}

// Visual-only reading of overlap. Strongly penalize covering most of a smaller
// cat, not harmless outer alpha padding or an incidental crossing silhouette.
function overlapCost(a,b){
  const width=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]));
  const height=Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
  const smaller=Math.min((a[2]-a[0])*(a[3]-a[1]),(b[2]-b[0])*(b[3]-b[1]));
  const portion=smaller?width*height/smaller:0;
  return portion**3*4 + width*height*70;
}
function optimizePresent(items){
  // A handful of passes at snapshot time only, never per frame. Do not move
  // surviving actors after a refresh, or reposition explicit observations.
  const entries=items.filter(p=>p.canOptimize&&!p.pinned);
  if(!entries.length)return;
  for(let pass=0;pass<3;pass++){
    let moved=false;
    for(const p of entries){
      const cost=(x,y,rect)=>items.reduce((sum,q)=>q===p?sum:sum+
        (x===q.cat.x&&y===q.cat.y?1000:overlapCost(rect,q.rect)),0)+
        .045*Math.hypot(x-p.cat.anchorX,y-p.cat.anchorY);
      let best={score:cost(p.cat.x,p.cat.y,p.rect),x:p.cat.x,y:p.cat.y,rect:p.rect};
      for(const point of p.valid){
        const [x,y]=point,rect=spriteRect(p.cat,x,y),score=cost(x,y,rect);
        if(score<best.score-.0001)best={score,x,y,rect};
      }
      if(best.x===p.cat.x&&best.y===p.cat.y)continue;
      p.cat.x=best.x;p.cat.y=best.y;p.rect=best.rect;moved=true;
    }
    if(!moved)break;
  }
}

export function layoutVisibleCats(cats,{neighborhood=false,previous=[]}={}) {
  const counts = new Map();
  const anchorKey = cat => `${cat.x},${cat.y},${cat.layer}`;
  for (const cat of cats) counts.set(anchorKey(cat), (counts.get(anchorKey(cat)) || 0) + 1);
  const placed = [];
  const old=new Map(previous.map(c=>[c.id,c]));
  const ordered = [...cats].sort((a, b) => {
    const aOther = Number(counts.get(anchorKey(a)) > 1), bOther = Number(counts.get(anchorKey(b)) > 1);
    return aOther - bOther || a.sprite - b.sprite;
  });
  for (const cat of ordered) {
    const crowded = counts.get(anchorKey(cat)) > 1;
    const spots=crowded&&neighborhood ? scenicRest[cat.zone]??[] : [];
    const stable=old.get(cat.id);
    const stay=stable&&cat.zone===stable.zone&&cat.layer===stable.layer&&
      samePin({x:stable.anchorX,y:stable.anchorY},cat)&&stable.lockPosition===crowded;
    const index=(cat.sprite*3+1)%Math.max(1,spots.length);
    const preference=spots[index];
    const candidates = [[cat.x, cat.y], ...spots,
      ...(crowded ? envelopes[cat.zone]?.slots || [] : []), ...(stay ? [[stable.x,stable.y]] : [])];
    let best;
    const valid=[];
    for (const [x, y] of candidates) {
      if (!placementAllowed(cat, x, y) && !(neighborhood&&scenicAllowed(cat,x,y))) continue;
      valid.push([x,y]);
      const rect = spriteRect(cat, x, y);
      const score = placed.reduce((sum, p) => sum + overlap(rect, p.rect) * 3000 +
        (x === p.cat.x && y === p.cat.y ? 1000 : 0), 0) +
        (preference ? Math.hypot(x-preference[0],y-preference[1])*.04 :
        Math.hypot(x-cat.x,y-cat.y)*.015) -
        (stay && x===stable.x&&y===stable.y ? .04 : 0);
      if (!best || score < best.score) best = { score, rect, x, y };
    }
    const pinned=Boolean(stay&&neighborhood&&crowded&&valid.some(([x,y])=>x===stable.x&&y===stable.y));
    if(pinned) best={x:stable.x,y:stable.y,rect:spriteRect(cat,stable.x,stable.y)};
    placed.push({ rect: best.rect,valid,pinned,canOptimize:neighborhood&&crowded&&valid.length>1, cat: { ...cat,
      x: best.x, y: best.y, lockPosition: crowded, anchorX: cat.x, anchorY: cat.y } });
  }
  if(neighborhood)optimizePresent(placed);
  return {
    cats: placed.map(p => p.cat).sort((a, b) => a.y - b.y || a.sprite - b.sprite),
    crowded: placed.some((a, i) => placed.slice(i + 1).some(b => overlap(a.rect, b.rect) > .00008)),
  };
}
