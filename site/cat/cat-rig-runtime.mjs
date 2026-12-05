// Fetch only the frame's individual/action atlas. The caller owns legacy
// fallback; this module never hides a cat while a sprite is loading.
const SLUG=/^[a-z0-9][a-z0-9_-]{0,31}$/i;
const VERSION=/^[a-z0-9][a-z0-9._-]{0,63}$/i;
const ID=/^(?:0[1-9]|10)$/;
const MIB=1024*1024;
const lowActions=new Set(['crawl','crouch','lie','sleep','loaf','settle']);
const airActions=new Set(['jump','land']);
const neutralAir=['crouch','land'];
const neutralCrawl=['crouch','lie'];
const neutralLow=['lie','sit','stand'];
const neutralUpright=['stand','sit'];
function retainsShape(wanted,seen){
  if(airActions.has(wanted))return airActions.has(seen)||seen==='crouch';
  if(wanted==='crawl')return lowActions.has(seen)&&seen!=='settle';
  return !airActions.has(seen);
}
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const between=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
const fail=message=>{throw new TypeError(`Invalid cat rig manifest: ${message}`);};

function names(input,label,min,max){
  if(!Array.isArray(input)||!between(input.length,min,max)||
      input.some(name=>typeof name!=='string'||!SLUG.test(name))||
      new Set(input).size!==input.length)fail(label);
  return [...input];
}

function versionURL(raw,base,version){
  if(typeof raw!=='string'||raw.length>360)fail('atlas URL');
  let url;
  try{url=new URL(raw,base);}catch{fail('atlas URL');}
  if(!['https:','http:'].includes(url.protocol)||url.origin!==base.origin||
      !url.pathname.startsWith(base.pathname)||!url.pathname.endsWith('.webp')||
      url.username||url.password||url.hash)fail('atlas URL must be a same-directory same-origin WebP');
  const args=[...url.searchParams];
  if(args.length>1||(args.length===1&&(args[0][0]!=='v'||args[0][1]!==version)))fail('atlas URL version');
  url.searchParams.set('v',version);
  return url.href;
}

function compile(manifest,baseURL){
  if(!object(manifest)||typeof manifest.version!=='string'||!VERSION.test(manifest.version))fail('version');
  const {version,cell,cats}=manifest;
  if(!Array.isArray(cell)||cell.length!==2||
      !cell.every(n=>between(n,1,512)))fail('cell dimensions');
  const [sw,sh]=cell;
  const directions=names(manifest.directions,'directions',1,16);
  const directionIndex=new Map(directions.map((name,i)=>[name,i]));
  if(!object(cats)||!between(Object.keys(cats).length,1,10))fail('individuals');
  let base;
  try{base=new URL('./',baseURL);}catch{fail('base URL');}
  const individuals=new Map(), assetSpecs=new Map();
  for(const [id,cat] of Object.entries(cats)){
    if(!ID.test(id)||!object(cat)||!object(cat.groups)||!object(cat.actions))fail('individual entry');
    const groups=new Map(), actions=new Map();
    names(Object.keys(cat.groups),'individual groups',1,128);
    names(Object.keys(cat.actions),'individual actions',1,45);
    for(const [name,group] of Object.entries(cat.groups)){
      if(!object(group)||!between(group.columns,1,64)||!between(group.rows,1,128))fail('atlas grid');
      const localDirections=group.directions===undefined?directions:
        names(group.directions,'atlas directions',1,directions.length);
      if(localDirections.some(name=>!directionIndex.has(name)))fail('atlas has an unknown direction');
      const {columns,rows,framesPerDirection=columns}=group;
      const total=columns*rows;
      const width=sw*columns,height=sh*rows;
      if(width>8192||height>8192||!between(framesPerDirection,1,total)||
          framesPerDirection*localDirections.length>total)fail('atlas grid coverage');
      const url=versionURL(group.url,base,version), old=assetSpecs.get(url);
      const localKey=localDirections.join(',');
      if(old&&(old.columns!==columns||old.rows!==rows||
          old.framesPerDirection!==framesPerDirection||old.localKey!==localKey))
        fail('inconsistent shared atlas grid or directions');
      const spec=old||Object.freeze({url,columns,rows,framesPerDirection,width,height,
        bytes:width*height*4,localKey,
        directionIndex:new Map(localDirections.map((name,index)=>[name,index]))});
      assetSpecs.set(url,spec);
      groups.set(name,spec);
    }
    const clipOf=action=>{
      if(!object(action)||action.byDirection!==undefined)fail('action mapping');
      const clips=[];
      if(Array.isArray(action.frames)){
        // A split action can keep its most recent *matching* frame while a
        // different group loads. Not needed by the initial single-atlas clips.
        if(action.group!==undefined||!between(action.frames.length,1,120))fail('action frames');
        for(const frame of action.frames){
          if(!object(frame))fail('action frame');
          const {group,index}=frame,asset=groups.get(group);
          if(!asset||!between(index,0,asset.framesPerDirection-1))fail('action frame index');
          clips.push({asset,index});
        }
      }else{
        const {group,first=0,count}=action,asset=groups.get(group);
        if(!asset||!between(first,0,asset.framesPerDirection-1)||
            !between(count,1,Math.min(120,asset.framesPerDirection-first)))fail('action frame range');
        for(let i=0;i<count;i++)clips.push({asset,index:first+i});
      }
      return clips;
    };
    for(const [name,action] of Object.entries(cat.actions)){
      if(!object(action))fail('action mapping');
      const byDirection=new Map();
      if(action.byDirection!==undefined){
        if(!object(action.byDirection)||action.group!==undefined||action.frames!==undefined||
            action.first!==undefined||action.count!==undefined||
            !between(Object.keys(action.byDirection).length,1,directions.length))fail('action directions');
        for(const [angle,config] of Object.entries(action.byDirection)){
          const clips=clipOf(config);
          if(!directionIndex.has(angle)||clips.some(({asset})=>!asset.directionIndex.has(angle)))
            fail('action direction not present in its atlas');
          byDirection.set(angle,clips);
        }
      }else{
        const clips=clipOf(action);
        for(const angle of directions)if(clips.every(({asset})=>asset.directionIndex.has(angle)))
          byDirection.set(angle,clips);
        if(!byDirection.size)fail('action has no common atlas direction');
      }
      actions.set(name,byDirection);
    }
    individuals.set(id,actions);
  }

  return function lookup(input,useDefaultDirection=false){
    if(!object(input))return null;
    const {id,action,frame=0}=input;
    if(typeof id!=='string'||typeof action!=='string'||!between(frame,0,Number.MAX_SAFE_INTEGER))
      return null;
    const clipAngles=individuals.get(id)?.get(action);
    if(!clipAngles)return null;
    const direction=input.direction??(useDefaultDirection?
      directions.find(angle=>clipAngles.has(angle)):undefined);
    const clip=clipAngles.get(direction);
    if(!clip)return null;
    const {asset,index}=clip[Math.min(frame,clip.length-1)];
    const angle=asset.directionIndex.get(direction);
    const at=angle*asset.framesPerDirection+index;
    return {id,action,direction,frame:Math.min(frame,clip.length-1),asset,clipLength:clip.length,
      sx:(at%asset.columns)*sw,sy:Math.floor(at/asset.columns)*sh,sw,sh};
  };
}

function nativeLoader(url,{signal}){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.decoding='async';
    let settled=false;
    const finish=(error)=>{
      if(settled)return;
      settled=true;
      image.onload=null;image.onerror=null;
      signal.removeEventListener('abort',abort);
      if(error)reject(error);else resolve(image);
    };
    const abort=()=>{
      finish(new DOMException('Obsolete cat rig request','AbortError'));
      image.removeAttribute('src');
    };
    if(signal.aborted){abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    image.onerror=()=>finish(new Error('Cat rig atlas failed to load'));
    image.onload=async()=>{
      try{
        if(typeof image.decode==='function')await image.decode();
        finish();
      }catch(error){finish(error);}
    };
    image.src=url;
  });
}

function discard(image){
  // ImageBitmap owns explicitly closeable native memory. HTMLImageElement
  // remains the compatible fallback when bitmap APIs are not available.
  try { image?.close?.(); } catch {}
}

export async function loadRigBitmap(url,{signal}){
  if(typeof createImageBitmap!=='function')return nativeLoader(url,{signal});
  const response=await fetch(url,{signal,credentials:'same-origin'});
  if(!response.ok)throw new Error('Cat rig atlas failed to load');
  const blob=await response.blob();
  try{return await createImageBitmap(blob);}
  catch(error){
    if(signal.aborted)throw error;
    // A browser that exposes the API can still have an unsupported decoder.
    return nativeLoader(url,{signal});
  }
}

function positive(n,fallback,maximum){
  return between(n,1,maximum)?n:fallback;
}

// One verified immutable manifest version per runtime. If the application
// changes rendition or scene, call clear() or construct a new runtime.
export function createCatRigRuntime(manifest,{
  baseURL=import.meta.url, loadImage=nativeLoader, now=()=>Date.now(),
  maxEntries=12,maxPending=4,maxDecodedBytes=32*MIB,maxPendingBytes=maxDecodedBytes,
  maxFailures=36,retryDelayMs=45000,onReady,keepIdentity=false,
}={}){
  const lookup=compile(manifest,baseURL);
  maxEntries=positive(maxEntries,12,100);
  maxPending=positive(maxPending,4,16);
  maxDecodedBytes=positive(maxDecodedBytes,32*MIB,192*MIB);
  maxPendingBytes=positive(maxPendingBytes,maxDecodedBytes,192*MIB);
  maxFailures=positive(maxFailures,36,100);
  retryDelayMs=positive(retryDelayMs,45000,3600000);
  const ready=new Map(),pending=new Map(),failures=new Map(),last=new Map();
  let generation=0,decodedBytes=0,pendingBytes=0;

  const touch=(url,entry)=>{ready.delete(url);ready.set(url,entry);};
  const evict=()=>{
    while(ready.size>maxEntries||decodedBytes>maxDecodedBytes){
      const pinned=keepIdentity?new Set([...last.values()].map(f=>f.asset.url)):null;
      const [url,entry]=[...ready].find(([u])=>!pinned?.has(u))??ready.entries().next().value;
      ready.delete(url);decodedBytes-=entry.asset.bytes;discard(entry.image);
    }
  };
  const failed=url=>{
    failures.delete(url);
    failures.set(url,now()+retryDelayMs);
    while(failures.size>maxFailures)failures.delete(failures.keys().next().value);
  };

  function start(asset){
    const {url,bytes}=asset;
    if(ready.has(url))return Promise.resolve(true);
    if(pending.has(url))return pending.get(url).promise;
    const retry=failures.get(url);
    if(retry!==undefined&&now()<retry)return Promise.resolve(false);
    if(bytes>maxDecodedBytes||bytes>maxPendingBytes||pending.size>=maxPending||
        pendingBytes+bytes>maxPendingBytes)return Promise.resolve(false);
    failures.delete(url);
    const controller=new AbortController(), token={controller,asset,generation,promise:null};
    const current=()=>token.generation===generation&&pending.get(url)===token;
    const release=()=>{pending.delete(url);pendingBytes-=bytes;};
    token.promise=Promise.resolve()
      .then(()=>controller.signal.aborted?null:loadImage(url,{signal:controller.signal}))
      .then(image=>{
        if(!current()){discard(image);return false;}
        release();
        const width=image?.naturalWidth??image?.width;
        const height=image?.naturalHeight??image?.height;
        if(width!==asset.width||height!==asset.height){discard(image);failed(url);return false;}
        ready.set(url,{asset,image});decodedBytes+=bytes;evict();
        // A notification is only advisory; callbacks cannot corrupt cache.
        try{onReady?.(url);}catch{}
        return ready.has(url);
      },()=>{
        if(current()){release();failed(url);}
        return false;
      });
    pending.set(url,token);pendingBytes+=bytes;
    return token.promise;
  }

  function frameOf(request,entry,exact){
    return Object.freeze({image:entry.image,sx:request.sx,sy:request.sy,sw:request.sw,sh:request.sh,
      id:request.id,action:request.action,direction:request.direction,frame:request.frame,
      clipLength:request.clipLength,exact,url:request.asset.url});
  }

  return {
    getFrame(input){
      const request=lookup(input);
      if(!request)return null;
      const {id,action,direction,asset}=request;
      const current=ready.get(asset.url);
      if(current){
        touch(asset.url,current);
        last.set(id,request);
        return frameOf(request,current,true);
      }
      void start(asset);
      const earlier=last.get(id);
      const identical=earlier?.action===action&&earlier.direction===direction;
      if(identical&&ready.has(earlier.asset.url)){
        const previous=ready.get(earlier.asset.url);
        touch(earlier.asset.url,previous);
        return frameOf(earlier,previous,false);
      }
      if(!keepIdentity)return null;
      // A constrained scene (under-car or airborne) cannot use an upright
      // stand just because its bank is ready. Prefer a related body outline.
      if(earlier&&retainsShape(action,earlier.action)&&ready.has(earlier.asset.url)){
        const previous=ready.get(earlier.asset.url);touch(earlier.asset.url,previous);
        return frameOf(earlier,previous,false);
      }
      const names=airActions.has(action)?neutralAir:action==='crawl'?neutralCrawl:lowActions.has(action)?neutralLow:neutralUpright;
      let warm=null;
      for(const fallbackAction of names){
        const fallback=lookup({id,action:fallbackAction,direction});
        if(!fallback)continue;
        const entry=ready.get(fallback.asset.url);
        if(entry){
          touch(fallback.asset.url,entry);last.set(id,fallback);
          return frameOf(fallback,entry,false);
        }
        if(fallbackAction!==action)warm??=fallback;
      }
      if(warm)void start(warm.asset);
      return null;
    },
    prefetch(input){
      const request=lookup(input,true);
      return request?start(request.asset):Promise.resolve(false);
    },
    frameCount(input){
      return lookup(input)?.clipLength??0;
    },
    clear(){
      generation++;
      for(const token of pending.values())token.controller.abort();
      for(const entry of ready.values())discard(entry.image);
      ready.clear();pending.clear();failures.clear();last.clear();
      decodedBytes=0;pendingBytes=0;
    },
    stats(){
      return Object.freeze({ready:ready.size,pending:pending.size,failed:failures.size,
        decodedBytes,pendingBytes,last:last.size});
    },
  };
}
