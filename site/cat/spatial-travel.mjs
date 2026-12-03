// Presentation-only travel between two separately confirmed observations.
// No route is evidence of what happened between the two checkpoints.
import { stageOneRoutes } from './spatial-motion.mjs?v=5';

const WIDTH = 1672, HEIGHT = 941;
const HOUR = 60 * 60 * 1000;
const TAU = 2 * Math.PI;
const MAX_DURATION = 30000;
const validTime = value => typeof value === 'string' ? Date.parse(value) : NaN;
const key = cat => cat?.id == null ? null : String(cat.id);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const point = ([x, y]) => Object.freeze({ x, y });
const close = (a, b, tolerance = .02) => a && b && distance(a, b) <= tolerance;
const distance = (a, b) => Math.hypot((b.x - a.x) * WIDTH, (b.y - a.y) * HEIGHT);
const connector = [
  [.450,.665], [.462,.681], [.485,.688], [.513,.707], [.546,.735], [.570,.760],
].map(point);
const fromLot = Object.freeze(connector);
const toLot = Object.freeze([...connector].reverse());
const underCar = Object.freeze([
  [.450,.665], [.455,.660], [.459,.653], [.459,.646],
].map(point));

export function stageTwoRoute(from, to) {
  const route = from?.zone === 'LOT' && to?.zone === 'ALLEY' ? fromLot :
    from?.zone === 'ALLEY' && to?.zone === 'LOT' ? toLot : null;
  if (!route || from.layer !== 'street' || to.layer !== 'street' ||
      !close(from, route[0]) || !close(to, route.at(-1))) return null;
  return route;
}

function progressOnSegment(p, a, b) {
  const dx = (b.x - a.x) * WIDTH, dy = (b.y - a.y) * HEIGHT;
  return clamp(((p.x - a.x) * WIDTH * dx + (p.y - a.y) * HEIGHT * dy) /
               (dx * dx + dy * dy), 0, 1);
}

function onRouteApproach(from, pose, anchor, getLocalRoutes) {
  if (close(pose, anchor)) return [pose, anchor];
  if (!pose.spatial) return null;
  const surveyed = getLocalRoutes(from);
  let best;
  for (const route of surveyed) {
    for (let i = 0; i < route.length; i++) {
      const a = route[i], b = route[(i + 1) % route.length];
      const t = progressOnSegment(pose, a, b);
      const p = { x: a.x + (b.x - a.x)*t, y: a.y + (b.y - a.y)*t };
      if (!close(pose, p, .24)) continue;
      for(const [heading,stops] of [[1,route.slice(i+1)],[-1,route.slice(1,i+1).reverse()]]){
        const points=[pose,p,...stops,anchor];
        let cost=points.slice(1).reduce((sum,node,j)=>sum+distance(node,points[j]),0);
        if(pose.action==='walk'&&Math.abs(b.x-a.x)>.003&&heading*Math.sign(b.x-a.x)!==pose.facing)cost+=65;
        if(!best||cost<best.cost)best={points,cost};
      }
    }
  }
  return best?.points ?? null;
}

function chooseUnderCar({id, from, stateMs}) {
  // Stable among rereads, sparse across future legitimate LOT departures.
  return from.zone === 'LOT' && (Number(id) + Math.trunc(stateMs / HOUR)) % 3 === 0;
}

function scheduleTravel({pose, from, to, route, approach, takeUnderCar}) {
  const stages = [];
  let t = 0, cycle = Number.isFinite(pose.gaitPhase) ? pose.gaitPhase : 0;
  let facing = pose.facing === 1 ? 1 : -1;
  const add = (duration, data) => {
    stages.push({ start: t, end: t + duration, cycle, facing, ...data });
    t += duration;
  };
  const legs = (points, crawling = false) => {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i+1];
      const d = distance(a,b);
      if (d < .04) continue;
      if (Math.abs(b.x-a.x) > .003) facing = Math.sign(b.x-a.x);
      const depth = .52 + .55*clamp(((a.y+b.y)/2 - .59) / .29, 0, 1);
      const travelSpeed = (crawling ? 18 : 39) * (.68 + .38 * depth);
      const cycles = d/(49*depth);
      add(clamp(d/travelSpeed,.29,4.1)*1000,
        { a,b,cycles, action: crawling ? 'crawl' : 'walk', crawling });
      cycle += cycles;
    }
  };

  // Preserve the first previously painted pose, including facing and gait.
  add(130,{a:pose,action:pose.action ?? 'still',preserve:true});
  legs(approach);
  const start = route[0], end = route.at(-1);
  if (takeUnderCar && from.zone === 'LOT') {
    legs(underCar,true);
    add(430,{a:underCar.at(-1),action:'crawl',crawling:true});
    legs([...underCar].reverse(),true);
    add(280,{a:start,action:'look'});
  }
  legs(route);
  add(210,{a:end,action:'look',facing:to.facing === 1 ? 1 : -1});
  return t <= MAX_DURATION ? { stages, duration:t, end, facing:to.facing === 1 ? 1 : -1 } : null;
}

function evaluate(travel, age, cat) {
  const stage = travel.stages.find(part => age < part.end);
  if (!stage) {
    return { ...cat, ...travel.end, facing:travel.facing, action:'still',
      spatial:true, traveling:false, travelCompleted:true, gaitPhase:0, pace:0, bob:0 };
  }
  const u = clamp((age-stage.start)/(stage.end-stage.start),0,1);
  const s = u*u*(3-2*u), pace = stage.b ? 4*u*(1-u) : 0;
  const gaitPhase = (stage.cycle +(stage.cycles ?? 0)*s)%1;
  return { ...cat,
    x: stage.b ? stage.a.x + (stage.b.x-stage.a.x)*s : stage.a.x,
    y: stage.b ? stage.a.y + (stage.b.y-stage.a.y)*s : stage.a.y,
    facing:stage.facing, action:stage.action, layer:stage.preserve ? stage.a.layer ?? cat.layer : 'street',
    spatial:true, traveling:true, gaitPhase, pace,
    bob: stage.preserve ? stage.a.bob ?? 0 : Math.abs(Math.sin(gaitPhase*TAU))*pace*(stage.crawling ? .45 : 1.15),
    ...(stage.crawling ? {occlusion:'under-car',exposureScale:.84} : {}),
  };
}

const isAvailable = snapshot => snapshot?.status === 'available' && Array.isArray(snapshot.cats);
const eligibleAction = cat => (cat.sourceAction ?? cat.action ?? 'still') === 'still';

export function createSpatialTravel({ getRoute = stageTwoRoute, selectUnderCar = chooseUnderCar, getLocalRoutes = stageOneRoutes } = {}) {
  const active = new Map();
  let lastAccepted = NaN, time=0;
  return {
    clear() {active.clear();lastAccepted=NaN;},
    isActive(id) {return active.has(String(id));},

    advance(previous, next, visiblePoses, nowMs, {reducedMotion = false} = {}) {
      if (Number.isFinite(nowMs)) time=Math.max(time,nowMs);
      if (reducedMotion || !isAvailable(next)) {
        active.clear();
        lastAccepted=NaN;
        return;
      }
      const stateMs=validTime(next.stateAt);
      if (!Number.isFinite(stateMs)) {
        active.clear();
        lastAccepted=NaN;
        return;
      }
      if (lastAccepted === stateMs) {
        const present = new Map(next.cats.map(cat => [key(cat),cat]));
        for (const [id,travel] of active) if (present.get(id)?.zone !== travel.targetZone) active.delete(id);
        return;
      }
      const previousAccepted=lastAccepted;
      lastAccepted=stateMs;
      active.clear();
      if (!isAvailable(previous) || !Array.isArray(visiblePoses)) return;
      const previousMs=validTime(previous.stateAt);
      if (stateMs-previousMs !== HOUR ||
          (Number.isFinite(previousAccepted) && previousAccepted !== previousMs)) return;

      const oldById = new Map(previous.cats.map(cat=>[key(cat),cat]));
      const poses = new Map(visiblePoses.map(cat=>[key(cat),cat]));
      const candidates=[];
      for (const to of next.cats) {
        const id=key(to),from=oldById.get(id),pose=poses.get(id);
        if (!id || !from || !pose || pose.zone !== from.zone ||
            pose.traveling || pose.lockPosition || from.lockPosition || to.lockPosition ||
            !eligibleAction(from) || !eligibleAction(to)) continue;
        const route=getRoute(from,to);
        if (!route || route.length < 2) continue;
        candidates.push({id,pose,from,to,route});
      }
      // This single connector is not reserved for multiple simultaneous cats.
      if (candidates.length !== 1) return;
      const candidate=candidates[0];
      const {id,pose,from,to,route}=candidate;
      const routeZones = new Set([from.zone,to.zone]);
      const crowded = [...previous.cats,...next.cats].some(c=>key(c)!==id && routeZones.has(c.zone));
      if (crowded) return;
      const approach=onRouteApproach(from,pose,route[0],getLocalRoutes);
      if (!approach) return;
      const travel=scheduleTravel({...candidate,approach,
        takeUnderCar:selectUnderCar({...candidate,stateMs})});
      if (travel) active.set(id,{...travel,startMs:time,targetZone:to.zone});
    },

    sample(cats, nowMs, {reducedMotion = false} = {}) {
      if (Number.isFinite(nowMs)) time=Math.max(time,nowMs);
      if (reducedMotion) {active.clear();return cats;}
      const remaining=new Set();
      const result=cats.map(cat=>{
        const id=key(cat),travel=active.get(id);
        if (!travel || cat.zone !== travel.targetZone) return cat;
        const age=time-travel.startMs;
        if (age < travel.duration) remaining.add(id);
        return evaluate(travel,age,cat);
      });
      for (const id of active.keys()) if (!remaining.has(id)) active.delete(id);
      return result;
    },
  };
}
