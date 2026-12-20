// The public feed's legacy "still" says nothing about the last recorded action.
const observedActions = new Set(['REST', 'EXPLORE', 'FORAGE']);
export function validatedRenderAction(value) {
  return observedActions.has(value) ? value : null;
}

const MOVING = new Set(['walk', 'trot', 'crawl', 'jump', 'leap', 'land']);
const PALETTES = {
  UNKNOWN: ['stand', 'sit', 'stand', 'look'],
  REST: ['sit', 'loaf', 'groom', 'lie', 'sleep', 'sit'],
  EXPLORE: ['look', 'stand', 'sniff', 'look', 'stand'],
  FORAGE: ['sniff', 'look', 'sniff', 'stand', 'sniff'],
};
const REST_FRAME = { sit: 9, groom: 12, loaf: 10, lie: 10, sleep: 10 };
const FLOOR = new Set(['loaf', 'lie', 'sleep']);
const time = n => Number.isFinite(n) ? Math.max(0, n) : 0;
const mod = (n,k) => ((n%k)+k)%k;

// Select only the visual pose. Do not change coordinates, visibility, routes,
// contact, movement, or the observed action, even on weather transitions.
export function paintActionPose(cat, visualTimeMs, reducedMotion = false) {
  if (cat.departure || cat.airborne || cat.traveling || cat.sheltering ||
      cat.perching || cat.crowdMoving || cat.concealed || MOVING.has(cat.action)) return cat;
  const observed = validatedRenderAction(cat.renderAction);
  // Preserve explicit actions from legacy snapshots; the current v3 producer sends still.
  if (!observed && cat.sourceAction && cat.sourceAction !== 'still') return cat;
  const id = Number(cat.id);
  if (!Number.isInteger(id) || id < 1 || id > 10) return cat;
  const group = observed ?? 'UNKNOWN';
  const palette = PALETTES[group];
  // A different long visual interval per cat. Reduced motion gets one stable pose.
  const dwell = group === 'REST' || group === 'UNKNOWN'
    ? 102_000 + id * 11_000 : 42_000 + id * 7_000;
  const offset = Math.floor((reducedMotion ? 0 : time(visualTimeMs)) / dwell);
  const index = mod(id * 7 + offset, palette.length);
  const action = palette[index];
  const floor = FLOOR.has(action);
  return {
    ...cat,
    // The rig also accepts these aliases; scrub the discarded cosmetic phase
    // so a previous curl cannot override a new standing/sniffing intent.
    action, lifePhase: action, lifeFrame: REST_FRAME[action] ?? undefined,
    lifeProgress: action === 'lie' && !reducedMotion ? (time(visualTimeMs) % dwell) / dwell : 1, sleepProgress: undefined, glance: action === 'look',
    bob: floor || action === 'sit' ? 0 : (cat.life ? 0 : cat.bob),
  };
}
