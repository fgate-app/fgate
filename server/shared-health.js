import {GroupHealthChecks,groupProbeUrl} from './group-health-checks.js';
// Controller snapshots contain secrets. Only normalized health is exposed to
// the existing telemetry projection; this registry stays inside the supervisor.
export class SharedGatewayHealth {
 constructor(request,{now=Date.now,serialize=fn=>fn(),isCurrent=()=>true,transportState=()=> 'ready',alternateMetric=null,pollMs=1000}={}){Object.assign(this,{request,now,serialize,isCurrent,transportState,alternateMetric,pollMs});this.version=0;this.closed=true;this.entries=new Map();this.plans=[];this.scoped=new GroupHealthChecks(request,{now});}
 configure(plan){this.version++;this.scoped.reset();this.scopedResults=new Map();this.planResults=new Map();this.cached=null;this.pending=null;this.entries=new Map((plan?.entries || []).map(e=>[e.id,e]));this.plans=plan?.groups || [];this.refreshes=new Map();this.supplements=new Map();}
 async read(){
  if(this.cached && this.now()-this.cachedAt<this.pollMs)return this.cached;
  if(this.pending)return this.pending;
  const version=this.version;
  const task=Promise.all([this.request('/proxies'),this.request('/providers/proxies')]).then(([registry,providers])=>{
   const proxies={...registry.proxies},primary=new Map();
   for(const entry of this.entries.values()){
    const proxy=providers.providers?.[entry.provider]?.proxies?.find(p=>p.name===entry.tag);
    if(proxy){proxies[entry.tag]=proxy;primary.set(entry.id,proxy);}
   }
   const value={proxies,primary};if(this.version===version){this.cached=value;this.cachedAt=this.now();}return value;
  }).finally(()=>{if(this.pending===task)this.pending=null;});
  this.pending=task;return task;
 }
 metric(id,data){
  const entry=this.entries.get(id);if(!entry || !this.isCurrent(entry))return {state:'checking'};
  const transport=this.transportState(entry);if(transport!=='ready')return {state:transport==='failed'?'error':'checking'};
  const proxy=data.primary.get(id),state=proxy?.extra?.[entry.url],last=state?.history?.at(-1),time=Date.parse(last?.time || '');
  if(!Number.isFinite(time) || this.now()-time>entry.interval+entry.timeout+this.pollMs*2 || time>this.now()+this.pollMs*2)return {state:'checking'};
  return {local:entry.local===true,state:state?.alive!==false && last.delay>0?'ok':'error',delay:last.delay,time,expiresAt:time+entry.interval+entry.timeout+this.pollMs*2,url:entry.url};
 }
 overall(id,data){
  const primary=this.metric(id,data);if(!this.alternateMetric || primary.state!=='error' || !primary.time)return primary;
  const metric=this.alternateMetric(this.entries.get(id)),time=Date.parse(metric?.measuredAt || '');
  if(time<primary.time || !Number.isFinite(time) || !['ok','error'].includes(metric?.httpStatus))return {state:'checking'};
  return {...primary,state:metric.httpStatus,delay:metric.ping,time};
 }
 current(profile){return this.cached?this.metric(profile.id,this.cached):{state:'checking'};}
 async primary(profile,{newlyReadySince}={}){
  let data=await this.read(),metric=this.metric(profile.id,data);const entry=this.entries.get(profile.id);
  if(entry && metric.state==='error' && newlyReadySince && metric.time<newlyReadySince && this.refreshes.get(profile.id)!==newlyReadySince){
   this.refreshes.set(profile.id,newlyReadySince);await this.request('/providers/proxies/'+encodeURIComponent(entry.provider)+'/healthcheck',{timeout:entry.timeout+1500});this.cached=null;data=await this.read();metric=this.metric(profile.id,data);
  }
  return {...metric,...(entry?{requestPath:'/providers/proxies/'+encodeURIComponent(entry.provider)+'/'+encodeURIComponent(entry.tag)+'/healthcheck'}:{})};
 }
 supplement(profile,primary,url,timeout){
  const entry=this.entries.get(profile.id);if(!entry || !this.isCurrent(entry))return Promise.reject(Error('Gateway health configuration changed.'));
  for(const [key,item]of this.supplements)if(item.expiresAt<this.now())this.supplements.delete(key);
  const key=JSON.stringify([entry.key,entry.provider,primary.time,url,timeout]);
  if(!this.supplements.has(key)){
   const pending=this.request('/providers/proxies/'+encodeURIComponent(entry.provider)+'/'+encodeURIComponent(entry.tag)+'/healthcheck?timeout='+timeout+'&url='+encodeURIComponent(url),{timeout:timeout+1500});
   // A caller can cancel its observation without cancelling another consumer's
   // shared request. Both success and failure are reused for this primary round.
   this.supplements.set(key,{pending,expiresAt:primary.expiresAt || this.now()+entry.interval+entry.timeout});
  }
  return this.supplements.get(key).pending;
 }
 scopedMetric(tag,check,data,byTag){
  if(tag==='REJECT')return {state:'error',reason:'gateway-unavailable'};
  const leaves=[],states=[],trace=[],seen=new Set(),pending=[tag];
  while(pending.length){const name=pending.pop();if(seen.has(name))continue;seen.add(name);const id=byTag.get(name),entry=id && this.entries.get(id);
   if(entry){const transport=this.isCurrent(entry)?this.transportState(entry):'connecting';states.push(transport);trace.push([name,entry.key,transport]);if(transport==='ready')leaves.push(entry);continue;}
   const proxy=data.proxies[name];trace.push([name,proxy?.now,proxy?.all]);if(proxy?.now && proxy.now!=='REJECT')pending.push(proxy.now);else if(proxy?.type?.toLowerCase().replace('-','')==='loadbalance')pending.push(...(proxy.all || []));
  }
  if(!leaves.length)return {state:this.planResults.get(tag)?.state==='error' || states.length && states.every(state=>state==='failed')?'error':'checking',reason:'gateway-unavailable'};
  const leaf=leaves.length===1?leaves[0]:null,url=groupProbeUrl(check),query='?timeout='+check.timeout+'&url='+encodeURIComponent(url);
  const target=tag,key=byTag.has(tag)?leaf?.key:JSON.stringify(trace);
  const path='/proxies/'+encodeURIComponent(tag)+'/delay'+query;
  return {memberIds:leaves.map(entry=>entry.id),local:leaves.every(entry=>entry.local),...this.scoped.observe(target,check,{key,path})};
 }
 checkStatus(id){return this.scopedResults?.get(id) || null;}
 async synchronize(){
  const version=this.version;
  await this.serialize(async()=>{
   if(this.closed || version!==this.version)return;
   const data=await this.read();if(this.closed || version!==this.version)return;
   const plans=new Map(this.plans.map(plan=>[plan.name,plan]));
   const byTag=new Map([...this.entries.values()].map(entry=>[entry.tag,entry.id]));
   const choices=new Map(),evaluated=new Map();
   let cycleDetected=false;
   const priority=rows=>{
    let waiting=false;
    for(const candidate of rows){
     if(candidate.state==='checking')waiting=true;
     else if(candidate.state==='ok' && (!waiting || !candidate.local))return candidate;
    }
   };
   const evaluate=(tag,seen=new Set(),canonical=false)=>{
    if(tag==='REJECT')return {state:'error'};
    if(seen.has(tag)){cycleDetected=true;return {state:'error'};}
    // Native pools use the canonical endpoint; reserve layers may also use a
    // verified alternate. Keep those two views separate within this snapshot.
    const key=JSON.stringify([tag,canonical]);
    if(evaluated.has(key))return evaluated.get(key);
    const path=new Set([...seen,tag]),plan=plans.get(tag);
    let result;
    if(byTag.has(tag))result=canonical?this.metric(byTag.get(tag),data):this.overall(byTag.get(tag),data);
    else if(!plan)result=evaluate(data.proxies[tag]?.now || 'REJECT',path,canonical);
    else{
     const candidates=plan.choices.map(name=>{
      const internal=plan.check && plans.get(name)?.check?.groupId===plan.check.groupId;
      return {...(plan.check && !internal?this.scopedMetric(name,plan.check,data,byTag):evaluate(name,path,canonical || plan.kind==='native' && name===plan.pool)),name};
     });
     let best;
     if(plan.kind==='manual')best=candidates[0]?.state==='ok'?candidates[0]:undefined;
     else if(plan.kind==='balance')best=candidates.find(candidate=>candidate.state==='ok');
     else if(plan.kind==='native' && candidates[0]?.state==='ok')best=candidates[0];
     else if(plan.kind==='fallback' || plan.kind==='native' && plan.nativeType==='fallback')best=priority(plan.kind==='native'?candidates.slice(1):candidates);
     else{
      const eligible=plan.kind==='native'?candidates.slice(1):candidates;
      best=eligible.filter(candidate=>candidate.state==='ok').sort((a,b)=>a.delay-b.delay)[0];
      const current=eligible.find(candidate=>candidate.name===data.proxies[tag]?.now && candidate.state==='ok');
      if(best && current && current.delay-best.delay<=plan.tolerance)best=current;
     }
     const nativeStates=plan.kind==='balance'?candidates.map(candidate=>evaluate(candidate.name,path,true).state):[];
     const balancedReady=plan.kind==='balance' && nativeStates.includes('ok') && (!plan.check || candidates.every((candidate,index)=>candidate.state==='ok' || nativeStates[index]==='error'));
     if(!canonical)choices.set(tag,best?(balancedReady?plan.pool:best.name):'REJECT');
     const last=candidates.filter(candidate=>candidate.time).sort((a,b)=>a.time-b.time).at(-1);
     result=best || {...last,state:candidates.some(candidate=>candidate.state==='checking')?'checking':'error'};
     this.planResults.set(tag,result);
     if(plan.check?.output)this.scopedResults.set(plan.check.groupId,{state:result.state,activeIds:[...new Set(candidates.filter(candidate=>candidate.state==='ok').flatMap(candidate=>candidate.memberIds || []))],url:plan.check.url,reason:result.reason || (result.state==='error'?'gateway-unavailable':null),delay:result.delay ?? null,measuredAt:result.time?new Date(result.time).toISOString():null,history:result.history || []});
    }
    // A malformed cyclic graph is path-dependent; do not memoize its result.
    // Normal validated groups form a DAG and each shared branch is read once.
    if(!cycleDetected)evaluated.set(key,result);
    return result;
   };
   for(const plan of this.plans)evaluate(plan.name);
   for(const [name,choice]of choices){if(this.closed || version!==this.version)return;if(data.proxies[name]?.now!==choice){await this.request('/proxies/'+encodeURIComponent(name),{method:'PUT',body:{name:choice}});if(version!==this.version)return;if(data.proxies[name])data.proxies[name].now=choice;}}
  });
 }
 tick(){if(this.closed || this.task)return this.task || Promise.resolve();this.task=this.synchronize().catch(()=>{}).finally(()=>{this.task=null;if(!this.closed){this.timer=setTimeout(()=>this.tick(),this.pollMs);this.timer.unref?.();}});return this.task;}
 start(){if(this.scoped.controller.signal.aborted)this.scoped.reset();clearTimeout(this.timer);this.closed=false;return this.tick();}
 stop(){this.scoped.stop();this.closed=true;this.version++;clearTimeout(this.timer);this.cached=null;}
}
