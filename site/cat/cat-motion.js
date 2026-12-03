const TAU = Math.PI * 2;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const seedOf = value => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0 || 1;
};

// Cosmetic state only. It never mutates the feed snapshot or persists to storage.
export function createCatMotion({ quiet = false } = {}) {
  const actors = new Map();
  let lastFrame = 0;

  function actorFor(cat, stateAt) {
    const key = String(cat.sprite);
    let actor = actors.get(key);
    if (!actor) {
      const seed = seedOf(`${key}:${stateAt || 'unknown'}`);
      let n = seed;
      const random = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
      actor = {
        x: cat.x, y: cat.y, targetX: cat.x, targetY: cat.y,
        stateAt, lockPosition: cat.lockPosition,
        phase: random() * TAU, random, action: 'still', remaining: 5 + random() * 9,
        facing: cat.facing, sourceAction: cat.sourceAction || cat.action,
      };
      actors.set(key, actor);
    }
    // A new confirmed snapshot is a discrete observation, not a filmed route.
    if (actor.stateAt !== stateAt || cat.lockPosition || actor.lockPosition) {
      actor.x = cat.x;
      actor.y = cat.y;
    }
    actor.stateAt = stateAt;
    actor.lockPosition = cat.lockPosition;
    actor.targetX = cat.x;
    actor.targetY = cat.y;
    actor.sourceAction = cat.sourceAction || cat.action;
    actor.facing = cat.facing;
    return actor;
  }

  function choose(actor, others) {
    const candidates = [
      ['still', 12], ['sit', 19], ['look', 4], ['groom', 19],
      ['sniff', 16], ['stretch', 5], ['walk', 10], ['sleep', 9],
      ['stand', 3], ['lie', 3], ['lick', 6], ['yawn', 2],
    ];
    const occupied = new Set(others.map(other => other.action));
    const weighted = candidates.map(([name, weight]) => [name,
      weight * (occupied.has(name) ? .22 : 1) * (name === actor.action ? .18 : 1)]);
    let draw = actor.random() * weighted.reduce((sum, row) => sum + row[1], 0);
    for (const [name, weight] of weighted) { draw -= weight; if (draw <= 0) return name; }
    return 'still';
  }

  function step(actor, dt, others) {
    actor.x += (actor.targetX - actor.x) * (1 - Math.exp(-dt / 1.4));
    actor.y += (actor.targetY - actor.y) * (1 - Math.exp(-dt / 1.4));
    actor.phase += dt;
    const source = actor.sourceAction;
    // Explicit engine actions bind the visible posture; only their fine motion is local.
    const explicit = ['sleep', 'sit', 'sniff', 'crawl', 'groom', 'walk'].includes(source);
    if (explicit) {
      actor.action = source === 'crawl' ? 'crawl' : source;
      actor.remaining = 0;
    } else if (quiet) {
      actor.action = 'still';
    } else {
      actor.remaining -= dt;
      if (actor.remaining <= 0) {
        actor.action = actor.random() < .18 ? 'still' : choose(actor, others);
        actor.remaining = actor.action === 'sleep' || actor.action === 'lie' ? 18 + actor.random() * 55 :
          actor.action === 'still' ? 8 + actor.random() * 24 :
          actor.action === 'walk' ? 2 + actor.random() * 5 : 2 + actor.random() * 9;
      }
    }
    const a = actor.action;
    const walking = a === 'walk';
    const breath = Math.sin(actor.phase * .72) * .012;
    const stride = Math.sin(actor.phase * 7.2);
    // Keep displacement inside the confirmed region's representative area.
    const localOffset = walking && !actor.lockPosition ? Math.sin(actor.phase * .42) * .003 : 0;
    return {
      x: clamp(actor.x + localOffset, 0, 1), y: clamp(actor.y, 0, 1), action: a,
      stride, breath, bob: walking ? Math.abs(stride) * 1.25 :
        a === 'sleep' || a === 'lie' ? Math.sin(actor.phase * .8) * .55 : Math.sin(actor.phase * 1.7) * .2,
      head: a === 'look' ? Math.sin(actor.phase * 1.1) * .035 : Math.sin(actor.phase * .27) * .012,
      tail: Math.sin(actor.phase * (a === 'sleep' ? .55 : 1.3)) * .035,
      ear: Math.sin(actor.phase * .73) > .98 ? .018 : 0,
    };
  }

  return {
    sample(cats, stateAt, now) {
      const t = now ?? performance.now();
      const dt = lastFrame ? clamp((t - lastFrame) / 1000, 0, .08) : 0;
      lastFrame = t;
      const list = cats.map(cat => ({ cat, actor: actorFor(cat, stateAt) }));
      return list.map(({ cat, actor }, index) => {
        const others = list.filter((_, otherIndex) => otherIndex !== index).map(row => row.actor);
        return { ...cat, ...step(actor, dt, others) };
      });
    },
  };
}
