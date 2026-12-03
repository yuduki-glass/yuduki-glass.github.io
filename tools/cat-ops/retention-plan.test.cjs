'use strict';
const assert = require('node:assert/strict'), {test} = require('node:test');
const {planRetention}=require('./retention-plan.cjs');
const H=3_600_000, T=Date.parse('2026-12-03T00:00:00Z');
const sha = n => n.toString(16).padStart(64,'0');
function make(n=24) {
 const rows=[];
 for(let i=0;i<n;i++){
  const at=T+i*H, hour=100+i, fileId='row-'+i, sha256=sha(i), prev=rows.at(-1);
  rows.push({fileId, at, hour, sha256, name:'HOUR_'+new Date(at).toISOString()+'.json', verified:true,sizeBytes:150000,
    parent:prev?{fileId:prev.fileId,at:prev.at,hour:prev.hour,sha256:prev.sha256}:null});
 }
 return {checkedAt:rows.at(-1).at+120000, inventoryComplete:true, rows, authoritativeHead:{...rows.at(-1)}};
}
const plan=x => {const r=planRetention(x); assert.equal(r.disposition,'PRESERVE_ALL'); assert.equal(r.mutationCandidates,0); return r;};
test('24 consecutive rows, estimates and no mutations',()=>{const x=make();const r=plan(x);assert.equal(r.verifiedChainRows,24);assert.equal(r.knownBytes,3600000);assert.equal(r.fixedVolume30DayEstimate,108000000);assert.deepEqual(r.findings,[]);});
test('never infer authoritative pointer from newest filename',()=>{const x=make();delete x.authoritativeHead;const r=plan(x);assert.equal(r.verifiedChainRows,0);assert.ok(r.findings.includes('AUTHORITATIVE_HEAD_NOT_VERIFIED'));});
test('same-hour duplicate and uncommitted write are protected',()=>{const x=make(25);x.authoritativeHead=x.rows[23];x.rows.push({...x.rows[12],fileId:'duplicate'});const r=plan(x);assert.ok(r.findings.includes('DUPLICATE_HOUR'));assert.ok(r.findings.includes('UNPUBLISHED_ROWS_PRESERVED'));});
test('ref mismatch or missing hash verification blocks chain trust',()=>{const x=make();x.rows[21].sha256=sha(99);assert.equal(plan(x).verifiedChainRows,2);x.rows[21].sha256=sha(21);x.rows[21].verified=false;assert.ok(plan(x).findings.includes('CHAIN_PAYLOAD_NOT_VERIFIED'));});
test('incomplete inventory, bad name, missing external pin and stale head',()=>{const x=make();x.inventoryComplete=false;x.rows[0].name='not-an-hour.json';x.additionalPins=['missing'];x.checkedAt+=2*H;const r=plan(x);for(const f of ['INVENTORY_INCOMPLETE','INVALID_ROW','PIN_NOT_IN_INVENTORY','HEAD_STALE']) assert.ok(r.findings.includes(f),f);});
test('input order does not change summary and does not mutate input',()=>{const x=make();const y=structuredClone(x);y.rows.reverse();const before=JSON.stringify(x);assert.deepEqual(plan(x),plan(y));assert.equal(JSON.stringify(x),before);});
test('nothing to count or forecast when byte data absent',()=>{const x=make();delete x.rows[0].sizeBytes;const r=plan(x);assert.equal(r.previous24hBytes,null);assert.ok(r.findings.includes('BYTE_SIZE_UNKNOWN'));});