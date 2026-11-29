import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../site/cat/cat-motion.js', import.meta.url), 'utf8');
const { createCatMotion } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const cats = [
  { sprite: 0, x: .42, y: .72, facing: 1, action: 'still', sourceAction: 'still', layer: 'street' },
  { sprite: 1, x: .61, y: .70, facing: -1, action: 'still', sourceAction: 'still', layer: 'street' },
  { sprite: 2, x: .81, y: .74, facing: 1, action: 'still', sourceAction: 'still', layer: 'street' },
];
const original = JSON.stringify(cats);
const first = createCatMotion();
const second = createCatMotion();
const actions = new Set();
let firstDistinctAt = Infinity;
let frameA;
let frameB;
let matchingActivePairCount = 0;

for (let i = 0; i <= 18_000; i++) {
  const now = i * 16;
  frameA = first.sample(cats, '2026-11-29T05:00:00+09:00', now);
  frameB = second.sample(cats, '2026-11-29T05:00:00+09:00', now);
  if (i % 60 === 0) {
    for (const cat of frameA) actions.add(cat.action);
    for (let a = 0; a < frameA.length; a++) {
      for (let b = a + 1; b < frameA.length; b++) {
        const rest = ['still', 'sleep', 'lie'];
        if (!rest.includes(frameA[a].action) && frameA[a].action === frameA[b].action) matchingActivePairCount++;
      }
    }
    if (firstDistinctAt === Infinity && frameA.some(cat => !['still', 'stand', 'look'].includes(cat.action))) {
      firstDistinctAt = now / 1000;
    }
  }
}

assert.deepEqual(frameA, frameB, 'fixed input and seed must reproduce the same visual choreography');
assert.equal(JSON.stringify(cats), original, 'visual choreography must not mutate the feed snapshot');
assert.ok(actions.size >= 7, `expected varied actions over five minutes; got ${[...actions]}`);
assert.ok(firstDistinctAt <= 35, `expected a visible posture or movement within 35 seconds; got ${firstDistinctAt}`);
assert.equal(matchingActivePairCount, 0, 'cats should not synchronize on the same active motion in the fixed test run');
for (let i = 0; i < cats.length; i++) {
  assert.ok(Math.abs(frameA[i].x - cats[i].x) <= .0031, 'walking offset must stay within the local region bound');
  assert.equal(frameA[i].layer, cats[i].layer, 'visual motion must preserve the confirmed layer');
}

for (const lockedAction of ['sleep', 'sit', 'sniff', 'crawl', 'groom', 'walk']) {
  const motion = createCatMotion();
  const cat = { ...cats[0], action: lockedAction, sourceAction: lockedAction };
  for (let i = 0; i < 400; i++) {
    const shown = motion.sample([cat], 'fixed', i * 16)[0];
    assert.equal(shown.action, lockedAction, `explicit ${lockedAction} must remain consistent`);
  }
}

console.log(JSON.stringify({ pass: true, variedActions: [...actions], firstDistinctAtSeconds: firstDistinctAt, matchingActivePairCount, feedUnchanged: true, regionBound: .003, explicitActionsPreserved: true }));
