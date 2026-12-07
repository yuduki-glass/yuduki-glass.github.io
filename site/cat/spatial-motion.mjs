import { residentRhythm } from './resident-rhythm.mjs?v=35-quiet';
// Cosmetic motion inside surveyed public areas. No feed changes, history, or I/O.
const WORLD = Object.freeze({ width: 1672, height: 941 });
const TAU = 2 * Math.PI;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(value, hi));
const same = (a, b) => Math.abs(a.x - b.x) < 1e-5 && Math.abs(a.y - b.y) < 1e-5;
const point = ([x, y]) => Object.freeze({ x, y });
const polygonRoute = (vertices) => {
  const forward = vertices.map(point);
  return Object.freeze([
    Object.freeze(forward),
    Object.freeze([forward[0], ...forward.slice(1).reverse()]),
  ]);
};

// Ground-level feet paths surveyed against the background layers. The parent
// layout only calls these legal for one cat on the canonical anchor per zone.
// Reverse loops travel the same ground, not a second unsurveyed shortcut.
const outAndBack = vertices => {
  const forward = vertices.map(point);
  return Object.freeze([...forward, ...forward.slice(1, -1).reverse()]);
};
const PATHS = Object.freeze({
  ALLEY: Object.freeze([...polygonRoute([
    [.570, .760], [.620, .748], [.670, .729], [.707, .709], [.718, .729],
    [.686, .761], [.635, .792], [.581, .797],
  ]), outAndBack([
    [.570,.760],[.628,.726],[.674,.692],[.699,.667],[.715,.645],[.722,.633],
  ])]),
  LOT: Object.freeze([...polygonRoute([
    [.450, .665], [.465, .676], [.485, .682], [.484, .695],
    [.474, .701], [.457, .689], [.450, .676],
  ]), outAndBack([
    [.450,.665],[.460,.677],[.474,.684],[.480,.676],[.474,.672],
  ])]),
});

const groundedActions = new Set(['still', undefined, null]);

export function stageOneRoutes(cat) {
  if (cat.lockPosition || cat.layer !== 'street' ||
      !groundedActions.has(cat.sourceAction ?? cat.action)) return [];
  const routes = Object.hasOwn(PATHS, cat.zone) ? PATHS[cat.zone] : undefined;
  return routes && same(routes[0][0], cat) ? routes : [];
}


// Labels are on the fixed art plate, not a reconstruction of engine locations.
// All loops start at the existing surveyed contact point. The far mouth ends
// before the turn disappears behind buildings. Near curb rests sit on asphalt.
const NEIGHBORHOOD = Object.freeze({
  ALLEY:Object.freeze([
    Object.freeze([[.570,.760],[.530,.800],[.495,.833],[.454,.868],[.421,.904],
      [.523,.916],[.654,.888],[.746,.846],[.766,.805],[.678,.779]].map(point)),
    Object.freeze([[.570,.760],[.621,.733],[.670,.708],[.715,.678],[.721,.649],
      [.729,.627],[.742,.643],[.739,.672],[.721,.704],[.663,.748],[.608,.781]].map(point)),
    Object.freeze([[.570,.760],[.616,.767],[.677,.778],[.741,.788],[.775,.804],
      [.772,.768],[.763,.729],[.747,.708],[.695,.728],[.626,.746]].map(point)),
  ]),
  LOT:Object.freeze([
    Object.freeze([[.450,.665],[.461,.674],[.478,.679],[.493,.682],[.502,.676],
      [.493,.670],[.479,.670],[.467,.673]].map(point)),
    Object.freeze([[.450,.665],[.459,.679],[.475,.691],[.482,.694],[.471,.702],
      [.445,.712],[.443,.695],[.448,.679]].map(point)),
  ]),
});
export const neighborhoodLoops=NEIGHBORHOOD;
export function neighborhoodRoutes(cat) {
  if(!stageOneRoutes(cat).length)return [];
  return NEIGHBORHOOD[cat.zone];
}

function seeded(key) {
  let state = 2166136261;
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 16777619);
  state >>>= 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function normalizeRoute(route, cat) {
  if (!Array.isArray(route) || route.length < 2 || route.length > 24) return null;
  const points = route.map(value => Array.isArray(value) ? { x: value[0], y: value[1] } : value);
  if (points.some(p => !p || ![p.x, p.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1))
      || !same(points[0], cat)) return null;
  // Providers may explicitly close the route or leave closure implicit.
  if (same(points[0], points.at(-1))) points.pop();
  if (points.length < 2 || points.some((p, i) => same(p, points[(i + 1) % points.length]))) return null;
  return points;
}

function program(points, cat, random, quiet, night, rain, neighborhood=false,natural=false) {
  const schedule = [];
  let time = 0, cycles = 0, facing = cat.facing === 1 ? 1 : -1;
  const style=quiet&&neighborhood&&natural?residentRhythm(cat.id,night,rain):null;
  const speed = (32 + random() * 13)*(style?.pace??1); // scene pixels per second at nominal depth
  const phaseOffset = random();
  const add = (duration, stage) => {
    schedule.push({ ...stage, start: time, end: time + duration });
    time += duration;
  };
  const hold = (seconds, location, phase) =>
    add(seconds, { location, action: phase === 'sit' || phase === 'loaf' ? 'sit' :
      phase === 'sleep' || phase === 'lie' ? phase : phase === 'look' ? 'look' : 'still', rhythmPhase: phase, facing, cycles });
  const sleeper = Number(cat.id) % 3 === 0 || ((night || rain>.6) && Number(cat.id)%4===1);
  if (quiet) hold(sleeper ? 900 + random() * 1800 : 120 + random() * 780,
    points[0], sleeper ? 'sleep' : 'sit');
  if (quiet && sleeper) {
    hold(2.7, points[0], 'wake');
    if(!style||random()<style.yawn)hold(style?2+random()*.5:2, points[0], 'wake-yawn');
    if(!style||random()<style.stretch)hold(2.6, points[0], 'wake-stretch');
    hold(2, points[0], 'rise');
  }
  if(neighborhood) hold(20+random()*65,points[0],'look');
  else if(!quiet || !sleeper) add(.9 + random() * 1.8, { location: points[0], action: 'look', facing, cycles });
  for (const [i, location] of points.entries()) {
    const target = points[(i + 1) % points.length];
    const dx = target.x - location.x;
    if (Math.abs(dx) > .003) facing = Math.sign(dx);
    const distance = Math.hypot(dx * WORLD.width, (target.y - location.y) * WORLD.height);
    const depthScale = .52 + .55 * clamp(((location.y + target.y) / 2 - .59) / .29, 0, 1);
    const legTempo=style ? .88+.22*random() : 1;
    const duration = clamp(distance / (speed * (.65 + .4 * depthScale)*legTempo), 1.05, 8);
    const segmentCycles = distance / (49 * depthScale);
    add(duration, { location, target, action: 'walk', facing, cycles, segmentCycles });
    cycles += segmentCycles;
    if (quiet) {
      if (i === points.length - 1) {
        if(neighborhood) hold(20+random()*30,target,'look');
        if (random() < (style?.wash??.65)) {
          hold(10 + random()*8, target, 'forepaw-lick');
          hold(13 + random()*15, target, 'face-wash');
          hold(30 + random()*115, target, 'groom');
          hold((120 + random()*480)*(style?.rest??1), target, 'sit');
        }
        hold(20 + random() * 100, target, 'look');
      } else if (i === Math.floor(points.length/2)-(neighborhood ? 1 : 0)) {
        const phase = ['sit','loaf','lie'][Number(cat.id)%3] ?? 'sit';
        hold((phase === 'sit' ? 120 + random()*780 : 300 + random()*900)+(neighborhood?64:0),target,phase);
      } else if (i % 3 === 1) {
        hold(3 + random()*12, target, 'sniff');
      } else {
        // A continuous outing can contain several adjacent legs.
        const pause=5+random()*20;
        if(!neighborhood || i%2===0)hold(pause,target,style&&random()>style.look?'stand':'look');
      }
    } else if (i === points.length - 1) {
      const posture = random() < .58 ? 'sit' : 'sleep';
      const usualRest = 10 + random() * 13;
      // Some individuals use a less active routine. The pause remains a
      // fixed seeded trait of the Web vignette, not a social-engine trait.
      const longRest = random() < (posture === 'sleep' ? .50 : .13);
      add(longRest ? 96 + random() * 108 : usualRest, { location: target, action: posture, facing, cycles });
    } else {
      const posture = i % 3 === 1 ? 'sniff' : 'look';
      add(.52 + random() * 1.08, { location: target, action: posture, facing, cycles });
    }
  }
  return { schedule, time, cycles, phaseOffset };
}

function evaluate(actor, nowMs, cat) {
  const age = Math.max(0, nowMs - actor.startMs) / 1000;
  const turn = Math.floor(age / actor.time);
  const t = age - turn * actor.time;
  const stage = actor.schedule.find(segment => t < segment.end) ?? actor.schedule.at(-1);
  const u = clamp((t - stage.start) / (stage.end - stage.start), 0, 1);
  // Zero velocity on both ends, so gait accelerates and decelerates with feet.
  const progress = u * u * (3 - 2 * u);
  const pace = stage.target ? 4 * u * (1 - u) : 0;
  const phase = actor.phaseOffset + turn * actor.cycles + stage.cycles + (stage.segmentCycles ?? 0) * progress;
  const gaitPhase = phase % 1;
  const stride = Math.sin(gaitPhase * TAU) * pace;
  return {
    ...cat, spatial: true, walking: Boolean(stage.target),
    x: stage.target ? stage.location.x + (stage.target.x - stage.location.x) * progress : stage.location.x,
    y: stage.target ? stage.location.y + (stage.target.y - stage.location.y) * progress : stage.location.y,
    facing: stage.facing, action: stage.action, gaitPhase, pace, stride,
    ...(stage.rhythmPhase ? {rhythmPhase:stage.rhythmPhase, rhythmProgress:u} : {}),
    bob: Math.abs(stride) * 1.15,
  };
}

export function createSpatialMotion({ getRoutes = stageOneRoutes, quiet = false, neighborhood = false, natural=false } = {}) {
  const actors = new Map(), seen = new Set();
  let time = 0;
  return {
    clear(){actors.clear();seen.clear();},
    sample(cats, nowMs, {night=false,rain=0,parkedIds} = {}) {
      if (Number.isFinite(nowMs)) time = Math.max(time, nowMs);
      const present = new Set();
      const visual = cats.map(cat => {
        const id = cat.id ?? cat.sprite;
        if (id === undefined || id === null) return cat;
        const key = String(id);
        const routes = getRoutes(cat);
        if (!Array.isArray(routes) || routes.length === 0 || cat.lockPosition) {
          actors.delete(key);
          return cat;
        }
        present.add(key);
        let actor = actors.get(key);
        if (!actor || actor.zone !== cat.zone || !same(actor.anchor, cat)) {
          const random = seeded(`${key}:${cat.zone}`);
          const candidates = routes.slice(0, 4).map(route => normalizeRoute(route, cat)).filter(Boolean);
          if (!candidates.length) {
            actors.delete(key);
            return cat;
          }
          // Use a surveyed closed loop rather than reversing at a dead end.
          const choices = quiet && getRoutes === stageOneRoutes ? candidates.slice(0,2) : candidates;
          const preferred = neighborhood ? (Number(key)+Math.floor(random()*choices.length)) % choices.length :
            Math.floor(random() * choices.length);
          const selected=choices[Number.isInteger(preferred)?preferred:0];
          const itinerary=program(selected,cat,random,quiet,night,rain,neighborhood,natural);
          if(neighborhood&&choices.length>1){
            // Return to a favored route, but not every time: each alternative
            // is itself a surveyed, grounded path with a full rest interval.
            for(const route of [selected,...choices.filter(r=>r!==selected)]){
              const leg=program(route,cat,random,quiet,night,rain,true,natural);
              for(const st of leg.schedule)itinerary.schedule.push({...st,start:st.start+itinerary.time,
                end:st.end+itinerary.time,cycles:st.cycles+itinerary.cycles});
              itinerary.time+=leg.time;itinerary.cycles+=leg.cycles;
            }
          }
          const signature=key+':'+cat.zone;
          let offset=0;
          // A first view can catch the cat already settled, not all at the arrival pin.
          // Resuming after a vignette or after an in-view roster change starts at its anchor.
          if(neighborhood && /^(0[1-9]|10)$/.test(key) && !seen.has(signature)){
            seen.add(signature);
            if(itinerary.schedule[0].rhythmPhase!=='sleep'){
              // Give the off-anchor start the same initial rest duration (not a truncated dwell).
              const stop=itinerary.schedule.find(st=>st.rhythmPhase &&
                ['sit','loaf','lie'].includes(st.rhythmPhase)&&!same(st.location,cat));
              if(stop){
                const selectedRest=itinerary.schedule[0];
                const extension=Math.max(0,selectedRest.end-(stop.end-stop.start));
                if(extension){
                  for (const st of itinerary.schedule) {
                    if(st.start>stop.start){st.start+=extension;st.end+=extension;}
                  }
                  stop.end+=extension;
                  itinerary.time+=extension;
                }
                offset=stop.start*1000;
              }
            }
          }
          actor = {...itinerary,zone:cat.zone,anchor:{x:cat.x,y:cat.y},startMs:time-offset,lastSample:time};
          actors.set(key, actor);
        }
        actor.lastSample=time;
        return evaluate(actor, time, cat);
      });
      for(const [key,actor] of actors) if(!present.has(key)){
        if(neighborhood&&parkedIds?.has(key)){
          actor.startMs+=Math.max(0,time-actor.lastSample);
          actor.lastSample=time;
        } else actors.delete(key);
      }
      return visual;
    },
  };
}
