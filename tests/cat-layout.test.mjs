import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

async function moduleFrom(path) {
  const source = await readFile(new URL(path, import.meta.url));
  return import('data:text/javascript;base64,' + source.toString('base64'));
}
const { layoutVisibleCats, placementAllowed } = await moduleFrom('../site/cat/cat-layout.js');
const { createCatMotion } = await moduleFrom('../site/cat/cat-motion.js');

const fixture = (sprite, zone) => ({ sprite, zone, layer: 'street', action: 'walk',
  x: zone === 'LOT' ? .45 : .57, y: zone === 'LOT' ? .665 : .76 });

for (const zone of ['LOT', 'ALLEY']) {
  test(zone + ' retains its canonical singleton', () => {
    const cat = fixture(0, zone);
    const [one] = layoutVisibleCats([cat]).cats;
    assert.deepEqual([one.x, one.y], [cat.x, cat.y]);
    assert.deepEqual([one.anchorX, one.anchorY], [cat.x, cat.y]);
  });
  test(zone + ' keeps all ten distinct, in bounds, and deterministically ordered', () => {
    const cats = Array.from({length: 10}, (_, i) => Object.freeze(fixture(i, zone)));
    const layout = layoutVisibleCats(cats);
    assert.equal(layout.cats.length, 10);
    assert.equal(new Set(layout.cats.map(cat => cat.sprite)).size, 10);
    assert.equal(new Set(layout.cats.map(cat => [cat.x, cat.y].join(','))).size, 10);
    assert.ok(layout.cats.every(cat => placementAllowed(cats[cat.sprite], cat.x, cat.y)));
    assert.deepEqual(layout, layoutVisibleCats([...cats].reverse()));
  });
  test(zone + ' does not make up travel between snapshots', () => {
    const engine = createCatMotion();
    const prior = layoutVisibleCats([fixture(0, zone), fixture(1, zone)]);
    const next = layoutVisibleCats([fixture(0, zone === 'LOT' ? 'ALLEY' : 'LOT')]);
    engine.sample(prior.cats, 'previous', 10);
    const [sample] = engine.sample(next.cats, 'next', 50);
    assert.equal(sample.anchorX, next.cats[0].x);
    assert.ok(Math.abs(sample.x - next.cats[0].x) <= .00301);
    assert.equal(sample.y, next.cats[0].y);
  });
}
test('unverified anchors cannot gain guessed offsets', () => {
  const cats = [fixture(0, 'LOT'), fixture(1, 'LOT')].map(cat => ({ ...cat, zone: null }));
  const layout = layoutVisibleCats(cats);
  assert.ok(layout.cats.every(cat => cat.x === .45 && cat.y === .665));
  assert.equal(layout.crowded, true);
});
test('independent near and far areas are not wrongly reported as crowded', () => {
  assert.equal(layoutVisibleCats([fixture(0, 'LOT'), fixture(5, 'ALLEY')]).crowded, false);
});
