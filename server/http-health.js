// Probe each exit explicitly through the engine; never fall back to the host route.
import {gatewayHealthUrls} from './gateway-health-policy.js';
export const httpHealthUrls=gatewayHealthUrls;

export function createHttpHealth(request, {now=Date.now, interval=60000, timeout=4000, report=()=>{}, urls=httpHealthUrls, transport=()=>({state:'ready'}),fingerprint=null,sharedSource=null,sharedRequest=null,sharedCurrent=null}={}) {
  let generation=0, timer=null, controller=null, entries=new Map();
  const failures=new Map();
  function emit(event){try{report(event);}catch{}}
  function event(profile,url,failed,reason) {
    const key=`${profile.id}:${url}`, previous=failures.get(key), time=now();
    if(failed){
      if(!previous || time-previous.loggedAt>=900000){
        failures.set(key,{loggedAt:time});
        emit({profileId:profile.id,endpoint:new URL(url).hostname,failed:true,reason});
      }
    }else if(previous){
      failures.delete(key);
      emit({profileId:profile.id,endpoint:new URL(url).hostname,failed:false,reason:'ok'});
    }
  }
  async function probe(entry,version) {
    const valid=()=>generation===version && entries.get(entry.profile.id)===entry;
    const connection=transport(entry.profile);
    if(connection.state!=='ready'){
      entry.waitedForTransport=true;entry.newlyReadySince=null;
      entry.metric={httpStatus:connection.state==='failed'?'error':'checking',ping:null,httpEndpoint:null,httpHistory:entry.history.slice()};
      entry.nextAt=0;
      return;
    }
    if(entry.waitedForTransport && !entry.newlyReadySince)entry.newlyReadySince=now();
    if(!sharedSource && entry.nextAt>now())return;
    const primary=sharedSource?await Promise.resolve().then(()=>sharedSource(entry.profile,{newlyReadySince:entry.newlyReadySince})).catch(()=>({state:'checking'})):null;
    if(!valid())return;
    if(sharedSource){
      if(!['ok','error'].includes(primary.state)){entry.metric={httpStatus:'checking',ping:null,httpEndpoint:null,httpHistory:entry.history.slice()};return;}
      if(entry.completedPrimaryAt===primary.time){entry.metric=entry.completedMetric;return;}
      entry.primaryAt=primary.time;entry.expiresAt=primary.expiresAt;
      if(primary.state==='error')entry.metric={httpStatus:'checking',ping:null,httpEndpoint:null,httpHistory:entry.history.slice()};
    }
    const probeTimeout=connection.timeout || timeout;
    let result={httpStatus:'error',ping:null,httpEndpoint:null};
    if(primary){event(entry.profile,urls[0],primary.state==='error','unreachable');if(primary.state==='ok')result={httpStatus:'ok',ping:primary.delay,httpEndpoint:new URL(urls[0]).hostname};}
    for(const url of primary?(primary.state==='ok'?[]:urls.slice(1)):urls){
      if(!valid())return;
      try{
        const data=await (primary && sharedRequest?sharedRequest(entry.profile,primary,url,probeTimeout):request(`${primary?.requestPath || '/proxies/'+encodeURIComponent(entry.tag)+'/delay'}?timeout=${probeTimeout}&url=${encodeURIComponent(url)}`,{timeout:probeTimeout+1500,signal:controller.signal}));
        if(!valid())return;
        if(transport(entry.profile).state!=='ready'){entry.nextAt=0;return;}
        if(!Number.isFinite(data?.delay) || data.delay<=0)throw Error('invalid-delay');
        event(entry.profile,url,false);
        result={httpStatus:'ok',ping:data.delay,httpEndpoint:new URL(url).hostname};
        break;
      }catch(error){
        if(!valid())return;
        if(transport(entry.profile).state!=='ready'){entry.nextAt=0;return;}
        const reason=error?.name==='TimeoutError' || error?.status===504?'timeout':'unreachable';
        event(entry.profile,url,true,reason);
      }
    }
    if(!valid())return;
    const measuredAt=new Date(primary?.state==='ok'?primary.time:now()).toISOString();
    entry.history.push({time:measuredAt,delay:result.ping});
    entry.history=entry.history.slice(-24);
    entry.metric={...result,measuredAt,httpHistory:entry.history.slice()};
    if(primary){entry.completedPrimaryAt=primary.time;entry.completedMetric=entry.metric;}
    entry.nextAt=now()+interval;
  }
  async function round(version) {
    const queue=[...entries.values()];
    await Promise.all(Array.from({length:Math.min(2,queue.length)},async()=>{
      while(queue.length && generation===version)await probe(queue.shift(),version);
    }));
    if(generation===version){timer=setTimeout(()=>round(version),Math.min(interval,1000));timer.unref?.();}
  }
  return {
    start(profiles){
      clearTimeout(timer);controller?.abort();controller=new AbortController();const version=++generation;
      const previous=entries;entries=new Map();
      for(const profile of profiles){
        if(entries.has(profile.id) || profile.enabled===false || profile.engine==='block')continue;
        const old=previous.get(profile.id),key=fingerprint?.(profile),keep=fingerprint && old?.key===key;
        entries.set(profile.id,{...(keep?{primaryAt:old.primaryAt,completedPrimaryAt:old.completedPrimaryAt,completedMetric:old.completedMetric,expiresAt:old.expiresAt,waitedForTransport:old.waitedForTransport,newlyReadySince:old.newlyReadySince}:{}),profile,key,nextAt:fingerprint && old?.key===key?old.nextAt:0,tag:profile.engine==='direct'?'DIRECT':`p-${profile.id.slice(0,8)}-grp`,history:fingerprint && old?.key!==key?[]:old?.history || [],metric:(fingerprint && old?.key!==key?null:old?.metric) || {httpStatus:'checking',ping:null,httpHistory:[]}});
      }
      for(const key of failures.keys())if(!entries.has(key.split(':')[0]))failures.delete(key);
      return round(version);
    },
    get(profile){
      if(profile.enabled===false)return {httpStatus:'disabled',ping:null,httpHistory:[],httpEndpoint:null};
      const entry=entries.get(profile.id);
      const connection=transport(profile),metric=entry?.metric || {httpStatus:'unmeasured',ping:null,httpHistory:[],httpEndpoint:null};
      if(connection.state!=='ready')return {...metric,httpStatus:connection.state==='failed'?'error':'checking',ping:null,httpEndpoint:null};
      const checking={httpStatus:'checking',ping:null,httpHistory:entry?.history.slice() || [],httpEndpoint:null};
      if(fingerprint && entry?.key!==fingerprint(profile))return checking;
      if(sharedCurrent){
        const current=sharedCurrent(profile);
        if(current.state==='ok'){const measuredAt=new Date(current.time).toISOString();return {httpStatus:'ok',ping:current.delay,httpEndpoint:new URL(current.url).hostname,measuredAt,httpHistory:[...(entry?.history || []).filter(sample=>sample.time!==measuredAt),{time:measuredAt,delay:current.delay}].slice(-24)};}
        return current.state==='error' && entry?.completedPrimaryAt===current.time?entry.completedMetric:checking;
      }
      if(sharedSource && entry?.expiresAt && now()>entry.expiresAt)return checking;
      return metric;
    },
    stop(){++generation;controller?.abort();clearTimeout(timer);timer=null;entries.clear();failures.clear();},
  };
}
