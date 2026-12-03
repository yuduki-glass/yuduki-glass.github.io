export const pollInterval = 5 * 60_000;
const maxResponseValidity = 10 * 60_000;
const maxStateAge = 7 * 60 * 60_000;
const spriteById = new Map([['01', 0], ['02', 1], ['03', 2]]);
const actions = new Set(['still', 'walk', 'sit', 'sleep', 'sniff', 'crawl', 'groom']);
const layers = new Set(['street', 'wall', 'behindWall']);

export function decodeSnapshot(snapshot, now = Date.now()) {
  if (!snapshot || snapshot.version !== 2) throw new Error('Invalid cat snapshot');
  if (snapshot.status === 'unavailable') {
    return { status: 'unavailable', stateAt: snapshot.stateAt ?? null, expiresAt: 0, cats: [] };
  }
  if (snapshot.status !== 'available') throw new Error('Invalid cat snapshot status');

  const { stateAt, readAt, validUntil, cats } = snapshot;
  const stateTime = Date.parse(stateAt);
  const readTime = Date.parse(readAt);
  const expiresAt = Date.parse(validUntil);
  if (!Array.isArray(cats) || cats.length > 3 ||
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
    if (!spriteById.has(id) ||
        ![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
        ![-1, 1].includes(facing) || !actions.has(action) || !layers.has(layer)) {
      throw new Error('Invalid visible cat row');
    }
    if (seen.has(id)) continue;
    seen.add(id);
    mapped.push({
      sprite: spriteById.get(id), x, y, facing, action: action === 'walk' ? 'still' : action,
      sourceAction: action, layer,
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
