'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const {catalog,hash,stable}=require('./restore-catalog.cjs');
const H=3600000,T=Date.parse('2026-12-03T00:00:00Z');
function build(n=3){
 const files=[], refs=[];
 for(let i=0;i<n;i++){
  const hour=10+i,at=T+i*H,generation=i;
  const c={generation,lastHour:hour,state:{hour,world:{cats:Object.fromEntries(Array.from({length:10},(_,j)=>['個体'+String(j+1).padStart(2,'0'),{}]))}}};
  const payload=JSON.stringify(c),fileId='private-test-'+i,sha256=hash(stable(c));
  let x={at,hour,generation,sha256,parent:refs.at(-1)??null,packed:JSON.stringify({format:'CWL_G12_CHECKPOINT',hashAlgorithm:'SHA-256',hash:hash(payload),payload})};
  files.push({fileId,name:'HOUR_'+new Date(at).toISOString()+'.json',raw:JSON.stringify(x)});
  refs.push({fileId,at,hour,sha256});
 }
 return {files,authoritativeHead:refs.at(-1),inventoryComplete:true};
}
test('verified complete chain is eligible only for isolated restore test',()=>{
 const c=catalog(build());assert.equal(c.qualification,'ELIGIBLE_FOR_ISOLATED_RESTORE_TEST');assert.equal(c.linkedRows,3);
 assert.equal(c.disposition,'PRESERVE_ALL');assert.equal(c.automaticRestore,false);
 assert.equal(JSON.stringify(c).includes('private-test'),false);
});
test('latest preview is not a production pointer',()=>{const x=build();delete x.authoritativeHead;const c=catalog(x);assert.equal(c.linkedRows,3);assert.equal(c.qualification,'PREVIEW_ONLY');});
test('corrupt inner payload is rejected',()=>{const x=build();const row=JSON.parse(x.files[1].raw);const p=JSON.parse(row.packed);p.payload+=' ';row.packed=JSON.stringify(p);x.files[1].raw=JSON.stringify(row);assert.equal(catalog(x).errors.BAD_PACK_HASH,1);});
test('forged envelope digest is rejected',()=>{const x=build();const row=JSON.parse(x.files[1].raw);row.sha256='f'.repeat(64);x.files[1].raw=JSON.stringify(row);assert.equal(catalog(x).errors.BAD_CHECKPOINT_HASH,1);});
test('gaps, duplicate hours and partial scans cannot qualify',()=>{
 const a=build();a.files.splice(1,1);assert.equal(catalog(a).qualification,'BLOCKED');assert.ok(catalog(a).brokenLink);
 const b=build();b.files.push({...b.files[2],fileId:'duplicate'});assert.equal(catalog(b).duplicateHours,1);assert.equal(catalog(b).qualification,'BLOCKED');
 const c=build();c.inventoryComplete=false;assert.equal(catalog(c).qualification,'BLOCKED');
});
test('different inventory ordering does not affect clean audit',()=>{let x=build(),y=structuredClone(x);y.files.reverse();assert.deepEqual(catalog(x),catalog(y));});
