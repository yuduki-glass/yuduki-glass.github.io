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

function program(points, cat, random) {
  const schedule = [];
  let time = 0, cycles = 0, facing = cat.facing === 1 ? 1 : -1;
  const speed = 32 + random() * 13; // scene pixels per second at nominal depth
  const phaseOffset = random();
  const add = (duration, stage) => {
    schedule.push({ ...stage, start: time, end: time + duration });
    time += duration;
  };
  add(.9 + random() * 1.8, { location: points[0], action: 'look', facing, cycles });
  for (const [i, location] of points.entries()) {
    const target = points[(i + 1) % points.length];
    const dx = target.x - location.x;
    if (Math.abs(dx) > .003) facing = Math.sign(dx);
    const distance = Math.hypot(dx * WORLD.width, (target.y - location.y) * WORLD.height);
    const depthScale = .52 + .55 * clamp(((location.y + target.y) / 2 - .59) / .29, 0, 1);
    const duration = clamp(distance / (speed * (.65 + .4 * depthScale)), 1.05, 8);
    const segmentCycles = distance / (49 * depthScale);
    add(duration, { location, target, action: 'walk', facing, cycles, segmentCycles });
    cycles += segmentCycles;
    if (i === points.length - 1) {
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
    bob: Math.abs(stride) * 1.15,
  };
}

export function createSpatialMotion({ getRoutes = stageOneRoutes } = {}) {
  const actors = new Map();
  let time = 0;
  return {
    sample(cats, nowMs) {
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
          const selected = candidates[Math.floor(random() * candidates.length)];
          actor = {
            ...program(selected, cat, random), zone: cat.zone,
            anchor: { x: cat.x, y: cat.y }, startMs: time,
          };
          actors.set(key, actor);
        }
        return evaluate(actor, time, cat);
      });
      for (const key of actors.keys()) if (!present.has(key)) actors.delete(key);
      return visual;
    },
  };
}
