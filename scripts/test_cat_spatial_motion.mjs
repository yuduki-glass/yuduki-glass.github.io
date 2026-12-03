import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpatialMotion, stageOneRoutes } from '../site/cat/spatial-motion.mjs';

import { placementAllowed } from '../site/cat/cat-layout.js';
const cat = (id, zone = 'ALLEY') => ({
  id, zone, sprite: +id - 1, layer: 'street', action: 'still', sourceAction: 'still',
  x: zone === 'ALLEY' ? .57 : .45, y: zone === 'ALLEY' ? .76 : .665, facing: -1,
});
const sample = (motion, c, t) => motion.sample([c], t)[0];
const distance = (a, b) => Math.hypot((a.x-b.x)*1672, (a.y-b.y)*941);
const near = (a, b) => distance(a, b) < 1e-6;
const along = (p, a, b) => distance(p, a) + distance(p, b) - distance(a, b) < 1e-5;
const equalMotion = (a, b) => assert.deepEqual(
  [a.action,a.facing,a.x,a.y,a.gaitPhase], [b.action,b.facing,b.x,b.y,b.gaitPhase],
);

test('walks, pauses and rests on the surveyed loop; no acceleration jump or waypoint skip', () => {
  for (const zone of ['ALLEY','LOT']) {
    const c = Object.freeze(cat('01', zone));
    const motion = createSpatialMotion();
    const routes = stageOneRoutes(c);
    let previous, maxDistance = 0, walkSteps = 0;
    const states = new Set();
    for (let t = 0; t <= 80000; t += 20) {
      const p = sample(motion, c, t);
      assert.ok(p.spatial);
      assert.ok(routes.some(route => route.some((a,i) => along(p, a, route[(i+1)%route.length]))), 'left surveyed route');
      assert.ok(p.gaitPhase >= 0 && p.gaitPhase < 1);
      assert.ok(p.pace >= 0 && p.pace <= 1);
      if (p.action !== 'walk') assert.equal(p.pace, 0);
      if (previous) {
        const move = distance(previous,p);
        assert.ok(move < 1.6, 'unexpected frame-to-frame jump/speed');
        if (previous.action === 'walk' && p.action === 'walk' && p.pace > .1 && previous.pace > .1) {
          assert.ok(move > 0);
          assert.ok((p.gaitPhase-previous.gaitPhase+1)%1 > 0);
          assert.ok((p.gaitPhase-previous.gaitPhase+1)%1 < .1, 'unexpected gait speed');
          walkSteps++;
        }
      }
      maxDistance = Math.max(maxDistance, distance(c,p));
      previous = p;
      states.add(p.action);
    }
    assert.ok(maxDistance > (zone === 'ALLEY' ? 220 : 60));
    assert.ok(walkSteps > 100);
    assert.ok(states.has('walk') && states.has('look') && states.has('sniff'));
    assert.ok(states.has('sleep') || states.has('sit'));
  }
});

test('same ID+zone and anchor retain the program through hourly state refreshes and ordering', () => {
  const c = cat('01'), d = cat('02','LOT');
  const a = createSpatialMotion(), b = createSpatialMotion();
  a.sample([c,d],0);
  b.sample([d,c],0);
  for (const t of [2400,3700,4850,6100,18500]) {
    const f = a.sample([c,d],t);
    const g = b.sample([{...d,stateAt:t}, {...c,stateAt:t}],t);
    equalMotion(f[0],g[1]); equalMotion(f[1],g[0]);
  }
  const prior = a.sample([c,d],19000)[0];
  const parked = {...d,lockPosition:true};
  assert.strictEqual(a.sample([c,parked],19000)[1],parked);
  equalMotion(prior,a.sample([c,parked],19000)[0]);
  // A true zone change remains an observation cut, not an invented journey.
  const switched = a.sample([cat('01','LOT'),parked],19200)[0];
  assert.ok(near(switched,cat('01','LOT')));
});

test('different IDs tend to differ in route, starting pause, speed and gait', () => {
  const a = cat('01'), b = cat('02');
  const m = createSpatialMotion();
  m.sample([a,b],0);
  const pair = m.sample([a,b],3700);
  assert.notEqual(pair[0].gaitPhase,pair[1].gaitPhase);
  assert.ok([3700,4800,5700,6900,8000].some(t => {
    const f = m.sample([a,b],t);
    return distance(f[0],f[1]) > 1;
  }));
});

test('neither unsupported nor explicit records become invented spatial motion', () => {
  const c = cat('02','LOT');
  const controls = [
    {...c,zone:null}, {...c,zone:'HIDEOUT'}, {...c,lockPosition:true},
    {...c,layer:'wall'}, {...c,x:c.x+.021}, {...c,sourceAction:'sleep'},
    {...c,sourceAction:'crawl'}, {...c,sourceAction:'walk'},
  ];
  const m = createSpatialMotion();
  for (const p of controls) {
    assert.equal(stageOneRoutes(p).length,0);
    assert.strictEqual(sample(m,p,6000),p);
  }
});

test('anchor is used at start and re-entry; invalid providers remain safe', () => {
  const c = cat('03');
  const m = createSpatialMotion();
  assert.ok(near(sample(m,c,10),c));
  assert.ok(!near(sample(m,c,3700),c));
  m.sample([],3800);
  assert.ok(near(sample(m,c,3900),c));
  const bad = createSpatialMotion({getRoutes:()=>[[[NaN,.76],[.6,.76]],[[.8,.76],[.9,.76]]]});
  assert.strictEqual(sample(bad,c,0),c);
  const closed = createSpatialMotion({getRoutes:()=>[[[.57,.76],[.62,.76],[.57,.76]]]});
  assert.ok(sample(closed,c,0).spatial);
  const freeze = sample(closed,c,3500);
  equalMotion(freeze,sample(closed,c,3000));
});

test('each segment, including loop closure, stays in the existing placement envelope with footing clearance', () => {
  for (const zone of ['ALLEY','LOT']) {
    const c = cat('01',zone);
    for (const route of stageOneRoutes(c).slice(0, 2)) {
      for (const [i,a] of route.entries()) {
        const b = route[(i+1)%route.length];
        for (let step = 0; step <= 20; step++) {
          const t = step/20, x = a.x*(1-t) + b.x*t, y = a.y*(1-t) + b.y*t;
          for (const dx of [-.01,0,.01]) for (const dy of [-.004,0,.004]) {
            assert.ok(placementAllowed(c,x+dx,y+dy), `${zone} segment ${i} leaves ground envelope`);
          }
        }
      }
    }
  }
});

test('alternatives reach the surveyed far lane or car-side apron, not unknown rear paths', () => {
  const road = [[1175,562],[1230,565],[1290,681],[1324,753],[1411,838],[1570,941],[310,941],[511,798],[666,684],[863,614],[1016,581]];
  const inside = (x,y,poly) => poly.reduce((v,[a,b],i) => {
    const [c,d]=poly[(i+poly.length-1)%poly.length];
    return (b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a ? !v : v;
  },false);
  for (const zone of ['ALLEY','LOT']) {
    const c=cat('01',zone), route=stageOneRoutes(c).at(-1);
    for (const [i,a] of route.entries()) {
      const b=route[(i+1)%route.length];
      for(let k=0;k<=24;k++){
        const x=a.x+(b.x-a.x)*k/24,y=a.y+(b.y-a.y)*k/24;
        assert.ok(zone==='ALLEY'?inside(x*1672,y*941,road):placementAllowed(c,x,y));
      }
    }
  }
});
