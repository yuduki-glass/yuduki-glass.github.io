import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../site/cat/positions.js', import.meta.url), 'utf8');
const { decodeSnapshot } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const stateAt = '2026-12-03T05:00:00.000Z';
const readAt = '2026-12-03T05:10:44.437Z';
const validUntil = '2026-12-03T05:20:44.437Z';
const fresh = Date.parse(readAt);
const entry = { id: '02', visible: true, x: .45, y: .665, facing: -1, action: 'still', layer: 'street', positionPrecision: 'zone-anchor' };
const fixture = { version: 2, status: 'available', stateAt, readAt, validUntil };
const decode = (cats) => decodeSnapshot({ ...fixture, cats }, fresh);

assert.equal(decode([]).status, 'available', 'normal zero must not be confused with unavailable');
assert.deepEqual(decode([]).cats, []);
assert.deepEqual(decodeSnapshot({ version: 2, status: 'unavailable', stateAt, cats: [entry] }, fresh), {
  status: 'unavailable', stateAt, expiresAt: 0, cats: [],
}, 'an unavailable state must never draw cats, even if rows are present');
const one = decode([entry]);
assert.equal(one.stateAt, stateAt);
assert.equal(one.cats.length, 1);
assert.equal(one.cats[0].sprite, 1);
assert.equal(one.cats[0].x, .45);
assert.equal(one.cats[0].y, .665);
assert.equal(decode([entry, entry]).cats.length, 1, 'duplicate ID must not inflate visible count');
assert.equal(decode([{ ...entry, visible: false }]).cats.length, 0);
assert.throws(() => decode([{ ...entry, id: 'unknown' }]), /Invalid visible cat row/);
assert.throws(() => decode([entry, { ...entry, id: '03', x: 1.01 }]), /Invalid visible cat row/);
assert.throws(() => decode([{}]), /Invalid cat visibility flag/);
assert.throws(() => decodeSnapshot({ ...fixture, cats: [entry] }, Date.parse(validUntil)));
assert.throws(() => decodeSnapshot({ ...fixture, cats: [entry], stateAt: '2026-12-03T06:00:00.000Z' }, fresh));
console.log('Cat position contract: normal zero, unavailable, count, identity, bounds and freshness OK');
