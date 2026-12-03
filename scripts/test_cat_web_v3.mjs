import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { decodeSnapshot } from '../site/cat/positions.js';

const src = await readFile(new URL('../integrations/apps-script/CAT_WEB_POSITION_V3_CANDIDATE.gs', import.meta.url), 'utf8');
const project = vm.runInNewContext(src + '\ncatWebProjectPositionsV3_;');
// No Drive, Properties, fetch, LINE client, lock, or writer in the test sandbox.
const iso = '2026-12-03T05:00:00.000Z';
const now = Date.parse('2026-12-03T05:15:00.000Z');
const slot = (zoneFn) => ({
  record: { observationKey: iso, event: { selectedIds: ['個体01'] } },
  checkpoint: { state: { world: { cats: Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [
      '個体' + String(i + 1).padStart(2, '0'),
      { location: zoneFn(i), hunger: 19, memory: 'private', lastAction: 'PRIVATE' },
    ])) } } },
});
const plain = (x) => JSON.parse(JSON.stringify(x));
for (const zone of ['LOT', 'ALLEY']) {
  const input = slot(() => zone);
  const original = JSON.stringify(input);
  const result = plain(project(input, now));
  const browser = decodeSnapshot(result, now);
  assert.equal(browser.cats.length, 10);
  assert.deepEqual(browser.cats.map(x => x.sprite), [0,1,2,3,4,5,6,7,8,9]);
  assert.ok(browser.cats.every(x => x.zone === zone && x.sourceAction === 'still'));
  assert.equal(JSON.stringify(input), original);
  for (const item of result.cats) {
    assert.deepEqual(Object.keys(item).sort(),
      ['action','facing','id','layer','positionPrecision','visible','x','y','zone']);
  }
  assert.throws(() => decodeSnapshot({ ...result, cats: [result.cats[0], result.cats[0]] }, now), /Duplicate public cat ID/);
  assert.throws(() => decodeSnapshot({ ...result, cats: [{ ...result.cats[0], zone: 'SHELTER' }] }, now), /Invalid public cat zone/);
  assert.throws(() => decodeSnapshot({ ...result, cats: [{ ...result.cats[0], y: .999 }] }, now), /Invalid public cat zone/);
}
const mixed = plain(project(slot(i => ['ALLEY', 'LOT', 'SHELTER'][i % 3]), now));
assert.equal(decodeSnapshot(mixed, now).cats.length, 7);
assert.deepEqual(plain(project(slot(() => 'SHELTER'), now)).cats, []);
assert.equal(project(slot(() => 'SHELTER'), now).status, 'available');
assert.equal(project(slot(() => 'ALLEY'), now + 8*3600_000).status, 'unavailable');
const partial = slot(() => 'LOT');
delete partial.checkpoint.state.world.cats['個体10'];
assert.equal(project(partial, now).status, 'unavailable');
console.log('Web v3 projection → browser: 10/10 on both zones, private fields withheld, mixed/zero/stale/missing cases OK');
