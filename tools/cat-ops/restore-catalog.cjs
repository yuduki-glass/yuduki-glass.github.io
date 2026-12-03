'use strict';
const {createHash}=require('node:crypto');
const HOUR=3600000;
const NAME=/^HOUR_(\d{4}-\d\d-\d\dT\d\d:00:00\.000Z)\.json$/;
const HEX=/^[a-f0-9]{64}$/;
const iso=t=>new Date(t).toISOString();
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
function stable(x) {
 if (x===null || typeof x!=='object') return JSON.stringify(x);
 if (Array.isArray(x)) return '['+x.map(stable).join(',')+']';
 return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
}
function ref(x) {
 return x && typeof x.fileId==='string' && x.fileId.length>0 &&
  Number.isSafeInteger(x.at) && x.at%HOUR===0 && Math.abs(x.at)<=8640000000000000 &&
  Number.isSafeInteger(x.hour) && x.hour>=0 && typeof x.sha256==='string' && HEX.test(x.sha256);
}
function same(a,b) { return ref(a)&&ref(b)&&['fileId','at','hour','sha256'].every(k=>a[k]===b[k]); }
function check(input) {
 try {
  const {fileId,name,raw}=input;
  const x=JSON.parse(raw);
  if (!ref({...x,fileId}) || !NAME.test(name) || 'HOUR_'+iso(x.at)+'.json'!==name ||
      !Number.isSafeInteger(x.generation) || x.generation<0 || !(x.parent===null||ref(x.parent))) return {error:'BAD_ENVELOPE'};
  const p=JSON.parse(x.packed);
  if(p.format!=='CWL_G12_CHECKPOINT'||p.hashAlgorithm!=='SHA-256'||
     typeof p.payload!=='string'||hash(p.payload)!==p.hash) return {error:'BAD_PACK_HASH'};
  const c=JSON.parse(p.payload);
  if (hash(stable(c))!==x.sha256) return {error:'BAD_CHECKPOINT_HASH'};
  if (c.lastHour!==x.hour || c.state?.hour!==x.hour || c.generation!==x.generation ||
     Object.keys(c.state?.world?.cats??{}).sort().join(',')!==
       Array.from({length:10},(_,i)=>'個体'+String(i+1).padStart(2,'0')).join(','))
     return {error:'BAD_CHECKPOINT_SHAPE'};
  return {row:{fileId,at:x.at,hour:x.hour,generation:x.generation,sha256:x.sha256,parent:x.parent}};
 } catch { return {error:'UNREADABLE_CHECKPOINT'}; }
}
function summarize(input, checks) {
 if (!input || !Array.isArray(checks)||!Array.isArray(input.files)||checks.length!==input.files.length)
   throw Error('Invalid catalog inventory');
 const byId=new Map(), byHour=new Map(), bad=new Map(), duplicates=new Set();
 for(const result of checks) {
  if(result.error){bad.set(result.error,1+(bad.get(result.error)??0));continue;}
  const r=result.row;
  if(byId.has(r.fileId))duplicates.add(r.fileId);
  byId.set(r.fileId,r);
  byHour.set(r.at,1+(byHour.get(r.at)??0));
 }
 const ordered=Array.from(byId.values()).sort((a,b)=>a.at-b.at||a.fileId.localeCompare(b.fileId));
 const hasPointer=ref(input.authoritativeHead);
 // Only an operator-verified live pointer can establish an authoritative chain.
 // Latest unique row supports a qualification preview, never an automatic restore.
 const candidate=hasPointer?input.authoritativeHead:ordered.at(-1);
 const chain=[];let problem=null, roots=0, cursor=candidate;
 while(cursor) {
  const row=byId.get(cursor.fileId);
  if (!same(row,cursor)||duplicates.has(cursor.fileId)||byHour.get(cursor.at)!==1) {
   problem='UNVERIFIED_OR_AMBIGUOUS_LINK';break;
  }
  chain.push(row);
  if (row.parent===null){roots++;break;}
  if (row.parent.at!==row.at-HOUR||row.parent.hour!==row.hour-1) {
   problem='NON_HOURLY_LINK';break;
  }
  cursor=row.parent;
 }
 const isoOr=(x)=>x?iso(x.at):null;
 return {
  mode:'report-only', filesSeen:checks.length, integrityCheckedRows:checks.filter(x=>!x.error).length,
  errors:Object.fromEntries([...bad].sort(([a],[b])=>a.localeCompare(b))),
  duplicateFileIds:duplicates.size, duplicateHours:[...byHour.values()].filter(n=>n>1).length,
  chainSource:hasPointer?'supplied-authoritative-pointer':candidate?'latest-file-preview':'none',
  chainHeadAt:isoOr(chain[0]),chainRootAt:roots?isoOr(chain.at(-1)):null,
  linkedRows:chain.length, brokenLink:problem, inventoryComplete:input.inventoryComplete===true,
  outsideCandidateChain:Math.max(0,checks.length-chain.length),
  qualification:!hasPointer?'PREVIEW_ONLY':input.inventoryComplete===true&&roots===1&&
     !problem&&!bad.size&&!duplicates.size&&![...byHour.values()].some(n=>n>1)
     ?'ELIGIBLE_FOR_ISOLATED_RESTORE_TEST':'BLOCKED',
  automaticRestore:false, disposition:'PRESERVE_ALL'
 };
}
function catalog(input){return summarize(input,input.files.map(check));}
module.exports={catalog,check,summarize,stable,hash};
if(require.main===module){
 try { process.stdout.write(JSON.stringify(catalog(JSON.parse(require('node:fs').readFileSync(0,'utf8'))),null,2)+'\n'); }
 catch(e){process.stderr.write('Invalid catalog input.\n');process.exitCode=2;}
}
