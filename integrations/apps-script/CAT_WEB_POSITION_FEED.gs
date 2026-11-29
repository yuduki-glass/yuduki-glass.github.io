/** Read-only projection of the latest committed cat-world checkpoint for the web scene. */
const CAT_WEB_POSITION_CFG = Object.freeze({
  version: 2,
  maxStateAgeMs: 7 * 60 * 60 * 1000,
  responseValidityMs: 10 * 60 * 1000,
  visibleZones: Object.freeze(['ALLEY', 'LOT']),
});

function catWebUnavailable_(now, stateAt) {
  return {
    version: CAT_WEB_POSITION_CFG.version,
    status: 'unavailable',
    stateAt: stateAt || null,
    readAt: new Date(now).toISOString(),
    validUntil: new Date(now + CAT_WEB_POSITION_CFG.responseValidityMs).toISOString(),
    cats: [],
  };
}

function catWebReadCommittedPositionFeed_() {
  const now = Date.now();
  const props = PropertiesService.getScriptProperties();
  const key = CAT_OBS104_CFG.pointer;
  const pointer = props.getProperty(key);
  if (!pointer) return catWebUnavailable_(now);

  const ref = JSON.parse(pointer);
  if (!ref.fileId || !ref.observationKey || !ref.checkpointSha256) {
    return catWebUnavailable_(now);
  }
  const slot = catObs104Read_(DriveApp.getFileById(ref.fileId));
  if (slot.fileId !== ref.fileId ||
      slot.record.observationKey !== ref.observationKey ||
      slot.record.checkpointSha256 !== ref.checkpointSha256 ||
      props.getProperty(key) !== pointer) {
    return catWebUnavailable_(now);
  }
  return catWebProjectPositions_(slot, now);
}

function catWebProjectPositions_(slot, now) {
  const stateAtMs = Date.parse(slot?.record?.observationKey);
  const stateAt = Number.isFinite(stateAtMs) ? new Date(stateAtMs).toISOString() : null;
  const world = slot?.checkpoint?.state?.world?.cats;
  const age = now - stateAtMs;
  if (!world || !Number.isFinite(now) || !Number.isFinite(stateAtMs) ||
      stateAtMs > now || age > CAT_WEB_POSITION_CFG.maxStateAgeMs) {
    return catWebUnavailable_(now, stateAt);
  }

  // OBS52's approved first-release sightline model is zone-only: ALLEY and LOT.
  // Do not use the LINE event's sampled IDs, its event entries, or any random draw.
  const counts = { ALLEY: 0, LOT: 0 };
  const cats = [];
  CAT_OBS4_CFG.ids.slice(0, 3).forEach((sourceId, index) => {
    const zone = world[sourceId]?.location;
    if (!CAT_WEB_POSITION_CFG.visibleZones.includes(zone)) return;
    // The engine stores zones, not sub-zone coordinates; these deterministic anchors are display positions.
    const offset = counts[zone]++;
    const x = zone === 'ALLEY' ? 0.57 + offset * 0.055 : 0.45 + offset * 0.035;
    const y = zone === 'ALLEY' ? 0.76 - offset * 0.035 : 0.665 - offset * 0.008;
    cats.push({
      id: String(index + 1).padStart(2, '0'),
      visible: true,
      x, y, facing: -1, action: 'still', layer: 'street',
      positionPrecision: 'zone-anchor',
    });
  });

  return {
    version: CAT_WEB_POSITION_CFG.version,
    status: 'available',
    stateAt,
    readAt: new Date(now).toISOString(),
    validUntil: new Date(now + CAT_WEB_POSITION_CFG.responseValidityMs).toISOString(),
    positionPrecision: 'zone-anchor',
    visibilityRule: 'OBS52_ZONE_SNAPSHOT_VISIBILITY_RELEASE_1',
    cats,
  };
}

function catWebAssert_(condition, code) {
  if (!condition) throw new Error('CAT_WEB_POSITION_TEST_' + code);
}

function CAT_WEB_POSITION_FEED_TEST() {
  catWebAssert_(ScriptApp.getScriptId() === CAT_OBS48_CFG.scriptId, 'WRONG_PROJECT');
  const now = Date.parse('2026-11-29T09:00:00+09:00');
  const base = {
    record: { observationKey: '2026-11-29T05:00:00+09:00' },
    checkpoint: { state: { world: { cats: {
      '個体01': { location: 'ALLEY' },
      '個体02': { location: 'LOT' },
      '個体03': { location: 'SHELTER' },
    } } } },
  };
  const visible = catWebProjectPositions_(base, now);
  catWebAssert_(visible.status === 'available' && visible.cats.length === 2, 'ZONE_FILTER');
  catWebAssert_(visible.stateAt === '2026-11-28T20:00:00.000Z', 'STATE_TIMESTAMP');
  catWebAssert_(visible.cats[0].action === 'still' &&
    visible.cats.every(cat => cat.positionPrecision === 'zone-anchor'), 'NO_FABRICATED_MOTION');
  const empty = catWebProjectPositions_({
    record: { observationKey: '2026-11-29T05:00:00+09:00' },
    checkpoint: { state: { world: { cats: {
      '個体01': { location: 'FOOD' },
      '個体02': { location: 'SHELTER' },
      '個体03': { location: 'GRASS' },
    } } } },
  }, now);
  catWebAssert_(empty.status === 'available' && empty.cats.length === 0, 'EMPTY_IS_VALID');
  const stale = catWebProjectPositions_(base, now + 8 * 60 * 60 * 1000);
  catWebAssert_(stale.status === 'unavailable' && stale.cats.length === 0, 'STALE_IS_UNAVAILABLE');
  const future = catWebProjectPositions_(base, Date.parse('2026-11-29T04:00:00+09:00'));
  catWebAssert_(future.status === 'unavailable', 'FUTURE_STATE_REJECTED');
  const eventIndependent = catWebProjectPositions_({
    ...base,
    record: { ...base.record, event: { entries: [], selectedIds: [] } },
  }, now);
  catWebAssert_(eventIndependent.status === 'available' &&
    JSON.stringify(eventIndependent.cats) === JSON.stringify(visible.cats), 'LINE_EVENT_INDEPENDENT');
  console.log('CAT_WEB_POSITION_FEED_TEST_PASS ' + JSON.stringify({
    visibleCats: visible.cats.length,
    validEmpty: empty.cats.length === 0,
    staleRejected: stale.status === 'unavailable',
    futureRejected: future.status === 'unavailable',
    lineEventIndependent: true,
    driveWrites: 0,
    propertyWrites: 0,
    actualLineCalls: 0,
  }));
}
