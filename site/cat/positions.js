export const pollInterval = 5 * 60_000;
const maxResponseValidity = 10 * 60_000;
const maxStateAge = 7 * 60 * 60_000;
const spriteById = new Map(Array.from({ length: 10 }, (_, index) =>
  [String(index + 1).padStart(2, '0'), index]));
const zoneAnchors = Object.freeze({
  ALLEY: Object.freeze([.57, .76]),
  LOT: Object.freeze([.45, .665]),
});
const near = (a, b) => Math.abs(a - b) < 1e-8;

function legacyZone(x, y) {
  for (let i = 0; i < 3; i++) {
    if (near(x, .57 + .055*i) && near(y, .76 - .035*i)) return 'ALLEY';
    if (near(x, .45 + .035*i) && near(y, .665 - .008*i)) return 'LOT';
  }
  return null;
}
const actions = new Set(['still', 'walk', 'sit', 'sleep', 'sniff', 'crawl', 'groom']);
const renderActions = new Set(['REST', 'EXPLORE', 'FORAGE']);
const layers = new Set(['street', 'wall', 'behindWall']);

export function decodeSnapshot(snapshot, now = Date.now()) {
  if (!snapshot || ![2, 3].includes(snapshot.version)) throw new Error('Invalid cat snapshot');
  const useZones = snapshot.version === 3;
  if (snapshot.status === 'unavailable') {
    return { status: 'unavailable', stateAt: snapshot.stateAt ?? null, expiresAt: 0, cats: [] };
  }
  if (snapshot.status !== 'available') throw new Error('Invalid cat snapshot status');

  const { stateAt, readAt, validUntil, cats } = snapshot;
  const stateTime = Date.parse(stateAt);
  const readTime = Date.parse(readAt);
  const expiresAt = Date.parse(validUntil);
  if (!Array.isArray(cats) || cats.length > (useZones ? 10 : 3) ||
      (useZones && snapshot.positionPrecision !== 'zone-anchor') ||
      typeof stateAt !== 'string' || typeof readAt !== 'string' || typeof validUntil !== 'string' ||
      !Number.isFinite(stateTime) || !Number.isFinite(readTime) || !Number.isFinite(expiresAt) ||
      stateTime > readTime || readTime > now + 60_000 || expiresAt <= now ||
      expiresAt < readTime || expiresAt - readTime > maxResponseValidity ||
      now - stateTime > maxStateAge) {
    throw new Error('Expired or invalid cat snapshot');
  }

  const mapped = [];
  const seen = new Set();
  for (const cat of cats) {
    if (cat?.visible === false) continue;
    if (cat?.visible !== true) throw new Error('Invalid cat visibility flag');
    const { id, x, y, facing, action, layer } = cat;
    const sprite = spriteById.get(id);
    if (sprite === undefined || (!useZones && sprite > 2) ||
        ![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
        ![-1, 1].includes(facing) || !actions.has(action) || !layers.has(layer)) {
      throw new Error('Invalid visible cat row');
    }
    const zone = useZones ? cat.zone : legacyZone(x, y);
    if (useZones && (!Object.hasOwn(zoneAnchors, zone) ||
        !near(x, zoneAnchors[zone][0]) || !near(y, zoneAnchors[zone][1]))) {
      throw new Error('Invalid public cat zone');
    }
    if (seen.has(id)) {
      if (useZones) throw new Error('Duplicate public cat ID');
      continue;
    }
    seen.add(id);
    mapped.push({
      id, sprite, zone, x, y, facing, action: action === 'walk' ? 'still' : action,
      sourceAction: action, layer,
      ...(useZones && renderActions.has(cat.renderAction) ? { renderAction: cat.renderAction } : {}),
    });
  }
  return { status: 'available', stateAt, expiresAt, cats: mapped.sort((a,b) => a.y - b.y) };
}

export async function readVisibleCats() {
  const configured = document.querySelector('meta[name="cat-position-feed"]')?.content;
  const endpoint = configured || new URL('./positions.json', import.meta.url);
  const response = await fetch(endpoint, {
    credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Cat snapshot is unavailable');
  return decodeSnapshot(await response.json());
}
