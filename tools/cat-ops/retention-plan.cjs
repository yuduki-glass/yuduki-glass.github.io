'use strict';
/** Pure checkpoint inventory audit. Never mutates a file or calls Drive/GAS. */
const HOUR = 3_600_000;
const NAME = /^HOUR_(\d{4}-\d\d-\d\dT\d\d:00:00\.000Z)\.json$/u;
const SHA = /^[a-f0-9]{64}$/u;
function isoHour(value) {
  return Number.isSafeInteger(value) && value % HOUR === 0 && Number.isFinite(new Date(value).getTime());
}
function validRef(r) {
  return r && typeof r.fileId === 'string' && r.fileId.length > 0 &&
    isoHour(r.at) && Number.isSafeInteger(r.hour) && r.hour >= 0 &&
    typeof r.sha256 === 'string' && SHA.test(r.sha256);
}
function sameRef(a, b) {
  return a && b && a.fileId === b.fileId && a.at === b.at && a.hour === b.hour && a.sha256 === b.sha256;
}
function planRetention(input) {
  if (!input || !Array.isArray(input.rows) || !Number.isSafeInteger(input.checkedAt) ||
      !Number.isFinite(new Date(input.checkedAt).getTime())) throw new TypeError('Invalid or missing inventory/checkedAt');
  const {rows, checkedAt, authoritativeHead, inventoryComplete, additionalPins = []} = input;
  if (!Array.isArray(additionalPins) || additionalPins.some(x => typeof x !== 'string')) throw new TypeError('Invalid additionalPins');
  const findings = new Set(), byId = new Map(), byAt = new Map(), chain = new Set();
  const pins = new Set(additionalPins);
  let knownBytes = 0, byteSamples = 0, invalidRows = 0, chainBytes = 0;
  const duplicateIds = new Set();
  if (inventoryComplete !== true) findings.add('INVENTORY_INCOMPLETE');
  if (!validRef(authoritativeHead)) findings.add('AUTHORITATIVE_HEAD_NOT_VERIFIED');
  for (const r of rows) {
    if (Number.isSafeInteger(r?.sizeBytes) && r.sizeBytes >= 0) { knownBytes += r.sizeBytes; byteSamples++; }
    else findings.add('BYTE_SIZE_UNKNOWN');
    const named = typeof r?.name === 'string' && NAME.exec(r.name);
    if (!validRef(r) || !named || new Date(r.at).toISOString() !== named[1] ||
        (r.parent != null && !validRef(r.parent))) {
      invalidRows++; findings.add('INVALID_ROW'); continue;
    }
    if (byId.has(r.fileId)) { duplicateIds.add(r.fileId); findings.add('DUPLICATE_FILE_ID'); }
    else byId.set(r.fileId, r);
    if (byAt.has(r.at)) findings.add('DUPLICATE_HOUR');
    else byAt.set(r.at, r.fileId);
    if (r.at > checkedAt) findings.add('FUTURE_ROW');
  }
  for (const id of duplicateIds) byId.delete(id);
  if (validRef(authoritativeHead)) {
    let ref = authoritativeHead;
    if (ref.at > checkedAt) findings.add('HEAD_IN_FUTURE');
    else if (checkedAt - ref.at >= 2 * HOUR) findings.add('HEAD_STALE');
    while (ref) {
      const r = byId.get(ref.fileId);
      if (!sameRef(r, ref)) { findings.add('CHAIN_REFERENCE_MISSING_OR_MISMATCHED'); break; }
      if (r.verified !== true) { findings.add('CHAIN_PAYLOAD_NOT_VERIFIED'); break; }
      if (chain.has(r.fileId)) { findings.add('CHAIN_CYCLE'); break; }
      chain.add(r.fileId);
      if (Number.isSafeInteger(r.sizeBytes) && r.sizeBytes >= 0) chainBytes += r.sizeBytes;
      if (r.parent == null) break;
      if (r.parent.at !== r.at - HOUR || r.parent.hour !== r.hour - 1) {
        findings.add('CHAIN_NOT_HOURLY'); break;
      }
      ref = r.parent;
    }
  }
  for (const id of pins) if (!byId.has(id)) findings.add('PIN_NOT_IN_INVENTORY');
  for (const r of byId.values()) {
    if (chain.has(r.fileId)) continue;
    if (validRef(authoritativeHead) && r.at > authoritativeHead.at) findings.add('UNPUBLISHED_ROWS_PRESERVED');
    else findings.add('OFF_CHAIN_ROWS_PRESERVED');
  }
  const ordered = [...byId.values()].sort((a,b) => a.at - b.at || (a.fileId < b.fileId ? -1 : a.fileId > b.fileId ? 1 : 0));
  const newest = ordered.at(-1) ?? null;
  const lastDay = ordered.filter(r => chain.has(r.fileId) && validRef(authoritativeHead) && r.at > authoritativeHead.at - 24 * HOUR);
  const dayEstimate = lastDay.length === 24 && lastDay.every(r => Number.isSafeInteger(r.sizeBytes) && r.sizeBytes >= 0)
    ? lastDay.reduce((sum, r) => sum + r.sizeBytes, 0) : null;
  return {
    mode: 'report-only',
    checkedAt: new Date(checkedAt).toISOString(),
    inventoryComplete: inventoryComplete === true,
    authoritativeHeadAt: validRef(authoritativeHead) ? new Date(authoritativeHead.at).toISOString() : null,
    latestInventoryAt: newest ? new Date(newest.at).toISOString() : null,
    filesScanned: rows.length,
    invalidRows,
    byteSamples,
    knownBytes,
    verifiedChainRows: chain.size,
    verifiedChainBytes: chainBytes,
    previous24hBytes: dayEstimate,
    fixedVolume30DayEstimate: dayEstimate == null ? null : dayEstimate * 30,
    externalPins: pins.size,
    findings: [...findings].sort(),
    disposition: 'PRESERVE_ALL',
    mutationCandidates: 0
  };
}
module.exports = {planRetention, HOUR};
if (require.main === module) {
  try { process.stdout.write(JSON.stringify(planRetention(JSON.parse(require('node:fs').readFileSync(0, 'utf8'))), null, 2) + '\n'); }
  catch (error) { process.stderr.write(String(error.message) + '\n'); process.exitCode = 2; }
}
