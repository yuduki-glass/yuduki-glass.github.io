/**
 * Candidate Web projection only. Do not deploy with or replace the legacy
 * pointer reader. With the authenticated project, connect only to the
 * existing verified hourly adapter; never call from LINE or the writer.
 */
const CAT_WEB_V3_ZONES = Object.freeze({
  ALLEY: Object.freeze([0.57, 0.76]),
  LOT: Object.freeze([0.45, 0.665]),
});

function catWebProjectPositionsV3_(slot, now) {
  if (!Number.isFinite(now)) throw new Error('Invalid read timestamp');
  const stateMs = Date.parse(slot?.record?.observationKey);
  const stateAt = Number.isFinite(stateMs) ? new Date(stateMs).toISOString() : null;
  const statusBase = {
    version: 3, stateAt, readAt: new Date(now).toISOString(),
    validUntil: new Date(now + 10 * 60 * 1000).toISOString(),
    positionPrecision: 'zone-anchor',
    visibilityRule: 'OBS52_ZONE_SNAPSHOT_VISIBILITY_RELEASE_1',
  };
  const unavailable = () => ({ ...statusBase, status: 'unavailable', cats: [] });
  const world = slot?.checkpoint?.state?.world?.cats;
  if (!world || stateAt === null || stateMs > now || now - stateMs > 7 * 60 * 60 * 1000) {
    return unavailable();
  }
  const cats = [];
  for (let index = 1; index <= 10; index++) {
    const id = String(index).padStart(2, '0');
    const sourceKey = '個体' + id;
    if (!Object.prototype.hasOwnProperty.call(world, sourceKey) ||
        typeof world[sourceKey]?.location !== 'string' || !world[sourceKey].location) {
      // An incomplete checkpoint is not a confirmed absence.
      return unavailable();
    }
    const zone = world[sourceKey].location;
    if (!Object.prototype.hasOwnProperty.call(CAT_WEB_V3_ZONES, zone)) continue;
    const [x, y] = CAT_WEB_V3_ZONES[zone];
    cats.push({ id, zone, visible: true, x, y, facing: -1,
      action: 'still', layer: 'street', positionPrecision: 'zone-anchor' });
  }
  return { ...statusBase, status: 'available', cats };
}
