import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibilityCounts, createCosmeticExits } from '../site/cat/spatial-visibility.mjs';
const p = (id, fields) => ({ id, x: .45, y: .665, zone: 'LOT', action: 'walk', ...fields });
const snaps = (hour, cats, status = 'available') => ({status,stateAt:`2026-12-03T${hour}:00:00.000Z`,cats});
test('concealed does not remove a confirmed cat, duplicates and exiting sprites are not counted', () => {
  assert.deepEqual(visibilityCounts(snaps('14',[p('01'),p('02'),p('03')]),
    [p('01',{concealed:true}),p('02'),p('02'),p('04',{departure:true})]),
    {confirmed:3,drawn:1,hidden:1,undrawn:1});
  assert.deepEqual(visibilityCounts(snaps('14',[]),[]), {confirmed:0,drawn:0,hidden:0,undrawn:0});
  assert.equal(visibilityCounts(snaps('14',[],'error'),[]),null);
});
test('short dissolve only on a confirmed consecutive disappearance; no journey or linger', () => {
  const ex=createCosmeticExits();
  const c=p('02');
  ex.advance(snaps('13',[c]),snaps('14',[]),[c],100);
  assert.equal(ex.sample(100)[0].x,c.x);
  assert.ok(ex.sample(300)[0].departureAlpha<1);
  assert.deepEqual(ex.sample(720),[]);
  for(const [src,dst,pose,reduce] of [
    [snaps('13',[c]),snaps('15',[]),c,false],
    [snaps('13',[c]),snaps('14',[],'error'),c,false],
    [snaps('13',[c]),snaps('14',[]),{...c,concealed:true},false],
    [snaps('13',[c]),snaps('14',[]),c,true],
  ]){
    ex.advance(src,dst,[pose],900,reduce); assert.deepEqual(ex.sample(901),[]);
  }
});
