// Counts and optional final dissolve are presentation only. No inferred route.
const HOUR = 3600000;
const EXIT_MS = 620;
const valid = s => s?.status === 'available' && Array.isArray(s.cats);

export function visibilityCounts(snapshot, poses) {
  if (!valid(snapshot)) return null;
  const allowed = new Set(snapshot.cats.map(c => c.id));
  const seen = new Set();
  let drawn = 0, hidden = 0;
  for (const cat of poses) {
    if (!allowed.has(cat.id) || seen.has(cat.id) || cat.departure) continue;
    seen.add(cat.id);
    if (cat.concealed === true) hidden++;
    else drawn++;
  }
  return { confirmed: allowed.size, drawn, hidden, undrawn: allowed.size - drawn - hidden };
}

export function createCosmeticExits() {
  let exits = [];
  return {
    clear() { exits = []; },
    advance(previous, next, poses, now, reduced = false) {
      if (reduced || !valid(next)) { exits = []; return; }
      const nowById = new Set(next.cats.map(c => c.id));
      exits = exits.filter(c => !nowById.has(c.id));
      if (!valid(previous) || Date.parse(next.stateAt) - Date.parse(previous.stateAt) !== HOUR) return;
      const formerly = new Set(previous.cats.map(c => c.id));
      exits = poses.filter(c => formerly.has(c.id) && !nowById.has(c.id) &&
        !c.concealed && !c.sheltering && !c.traveling && !c.perching)
        .slice(0, 10).map(c => ({ ...c, previousAction: c.action, action: 'still',
          departure: true, departedAt: now, bob: 0 }));
    },
    sample(now, reduced = false) {
      if (reduced) { exits = []; return exits; }
      exits = exits.filter(c => now >= c.departedAt && now - c.departedAt < EXIT_MS);
      return exits.map(c => ({ ...c, departureAlpha: (1 - (now - c.departedAt) / EXIT_MS) ** 2 }));
    },
  };
}
