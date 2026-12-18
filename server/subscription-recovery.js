import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {replaceConfigurationFile} from './configuration-files.js';
import {gatewayRouteConfigs} from './route-runtime.js';
import {gatewayFingerprint} from './gateway-location.js';

const MINUTE=60000,COOLDOWN=5*MINUTE,MAX_BACKOFF=6*60*MINUTE,MAX_ENTRIES=20;
const sourceKey=row=>createHash('sha256').update(row.secrets.url).digest('hex');
const time=value=>Number.isFinite(Date.parse(value))?Date.parse(value):0;
const messages={refreshing:'Updating subscription after connection failure',checking:'Checking gateways after subscription update',recovered:'Subscription updated; connection restored',partial:'Subscription updated; some gateways are still unavailable',unchanged:'Subscription has not changed; retry postponed',failed:'Could not update subscription; previous configurations kept',unconfirmed:'Subscription updated; connection not yet confirmed'};

function readEntries(path,now){
 const entries=new Map();
 try{
  if(statSync(path).size>1024*1024)return entries;
  const value=JSON.parse(readFileSync(path,'utf8'));
  if(value?.version!==1 || !Array.isArray(value.entries))return entries;
  for(const entry of value.entries.slice(0,MAX_ENTRIES)){
   if(!entry || typeof entry.id!=='string' || !entry.id || entry.id.length>100 || !/^[a-f0-9]{64}$/.test(entry.key))continue;
   if(!Number.isFinite(entry.lastAttempt) || entry.lastAttempt<0 || entry.lastAttempt>now || !Number.isFinite(entry.nextAt) || entry.nextAt<entry.lastAttempt+COOLDOWN || entry.nextAt>entry.lastAttempt+MAX_BACKOFF)continue;
   entries.set(entry.id,{id:entry.id,key:entry.key,lastAttempt:entry.lastAttempt,nextAt:entry.nextAt,attempts:Math.max(0,Math.min(12,Number(entry.attempts)||0))});
  }
 }catch{/* Missing/corrupt state requires fresh post-start samples and a boot cooldown. */}
 return entries;
}

// Observes completed, cached HTTP rounds only. No network probes or new timer.
// Runtime cooldowns deliberately stay outside portable configuration backups.
export class SubscriptionRecovery {
 constructor(store,subscriptions,supervisor,{stateDir,now=Date.now,canRun=()=>true}={}){
  Object.assign(this,{store,subscriptions,supervisor,now,canRun});
  this.started=now();this.closed=false;this.task=null;this.path=join(stateDir,'subscription-recovery.json');
  this.entries=readEntries(this.path,this.started);
  subscriptions.onRefresh=event=>this.observe(event);
  subscriptions.onChange=event=>this.invalidate(event);
  subscriptions.canRefresh=row=>this.allowed(row);
  subscriptions.canRecover=()=>this.ready();
 }
 persist(){
  for(const entry of [...this.entries.values()].sort((a,b)=>b.lastAttempt-a.lastAttempt).slice(MAX_ENTRIES))this.entries.delete(entry.id);
  const entries=[...this.entries.values()].map(({id,key,lastAttempt,nextAt,attempts})=>({id,key,lastAttempt,nextAt,attempts}));
  replaceConfigurationFile(this.path,JSON.stringify({version:1,entries}));
 }
 invalidate({id,row,removed}){
  const entry=this.entries.get(id);if(!entry)return;
  if(removed || entry.key!==sourceKey(row)){
   this.entries.delete(id);try{this.persist();}catch{/* Obsolete entries cannot affect the new source; prune again on the next write. */}
  }else{
   // Preserve the source cooldown, but never overlay a later manual edit with
   // the outcome or counters of a previous automatic update.
   entry.state=null;delete entry.source;delete entry.targets;delete entry.reported;
  }
 }
 entry(row){const value=this.entries.get(row.id);return value?.key===sourceKey(row)?value:null;}
 allowed(row){return this.now()>=Math.max(this.started+COOLDOWN,time(row.updatedAt)+COOLDOWN,this.entry(row)?.nextAt || 0);}
 ready(){return !this.closed && this.canRun() && this.supervisor?.status?.().state==='running' && this.supervisor.recoveryWanted!==false;}
 snapshot(){return Object.fromEntries([...this.entries].flatMap(([id,entry])=>entry.state?[[id,{...entry.source,recovery:{state:entry.state,message:messages[entry.state]}}]]:[]));}
 observe({id,reason,phase,changed}){
  if(this.closed)return;
  const row=this.subscriptions.repository.get(id),automatic=reason==='gateway-unavailable',at=this.now();let entry=this.entry(row);
  if(phase==='started'){
   const attempts=automatic?(entry?.attempts || 0)+1:0;
   entry={id,key:sourceKey(row),attempts,lastAttempt:at,nextAt:at+Math.min(MAX_BACKOFF,COOLDOWN*2**Math.max(0,attempts-1)),state:automatic?'refreshing':null};
   this.entries.set(id,entry);
   try{this.persist();}catch{if(automatic){entry.nextAt=at+MAX_BACKOFF;throw Error('Could not save subscription recovery cooldown.');}}
  }else if(entry){
   entry.state=automatic?(phase==='failed'?'failed':changed?'checking':'unchanged'):null;
   if(automatic && phase==='completed'){
    entry.verifyAfter=at;
    const routes=this.supervisor?._routes || {};
    entry.targets=row.members.filter(m=>!m.missing).map(m=>({id:m.profileId,key:gatewayFingerprint(routes.profiles || [],routes.configs || [],m.profileId)}));
   }
   try{this.persist();}catch{/* Keep the in-memory cooldown even if the filesystem becomes unavailable. */}
  }
  if(automatic){
   entry.source={updatedAt:row.updatedAt,error:row.error || null,missing:row.members.filter(m=>m.missing).length,count:row.members.length,configCount:Array.isArray(row.secrets.records)?row.secrets.records.length:row.members.length};
   this.report(entry);
  }
 }
 report(entry){
  if(entry.reported===entry.state)return;entry.reported=entry.state;
  try{this.store.recordEvent('system','SYSTEM subscription-recovery-'+entry.state,['failed','partial','unconfirmed'].includes(entry.state)?503:200,entry.id);}catch{/* Audit storage failure must not undo an already applied configuration. */}
 }
 current(profile,profiles,configs,byId){
  const sup=this.supervisor,seen=new Set();let p=profile;
  while(p){if(p.enabled===false || seen.has(p.id))return null;seen.add(p.id);if(!p.gatewayId)break;p=byId.get(p.gatewayId);if(!p)return null;}
  if(sup.httpHealthTransport?.(profile)?.state!=='ready')return null;
  const fingerprint=gatewayFingerprint(profiles,configs,profile.id);
  if(fingerprint!==gatewayFingerprint(sup._routes?.profiles || [],sup._routes?.configs || [],profile.id))return null;
  const metric=sup.httpHealth?.get(profile);return metric?{...metric,fingerprint}:null;
 }
 fresh(metric){const at=time(metric?.measuredAt);return at>0 && at<=this.now() && this.now()-at<3*(this.supervisor.healthPolicy?.interval || MINUTE);}
 failed(metric,after){
  if(metric?.httpStatus!=='error' || !this.fresh(metric))return false;
  const history=metric.httpHistory || [],samples=history.slice(-2),at=time(metric.measuredAt);
  return samples.length===2 && at===time(samples[1].time) && this.now()-time(samples[0].time)<3*(this.supervisor.healthPolicy?.interval || MINUTE) && time(samples[0].time)>after && time(samples[1].time)>time(samples[0].time) && samples.every(s=>s.delay===null);
 }
 verify(entry,byId,metric){
  if(!['checking','unchanged','partial','unconfirmed'].includes(entry?.state))return false;
  const targets=entry.targets.filter(target=>byId.has(target.id) && byId.get(target.id).enabled!==false);
  const fresh=targets.flatMap(target=>{const value=metric(target.id);return this.fresh(value) && value.fingerprint===target.key && time(value.measuredAt)>entry.verifyAfter?[value]:[];});
  const ok=fresh.filter(value=>value.httpStatus==='ok').length,failed=fresh.filter(value=>value.httpStatus==='error').length;
  if(targets.length && ok===targets.length){
   entry.state='recovered';entry.attempts=0;entry.nextAt=entry.lastAttempt+COOLDOWN;this.persist();this.report(entry);return true;
  }
  if(entry.state!=='checking')return false;
  if(this.now()-entry.verifyAfter>=COOLDOWN){entry.state=ok && failed?'partial':'unconfirmed';this.report(entry);}
  return true;
 }
 tick(){if(this.closed || this.task)return this.task || Promise.resolve();this.task=this.round().finally(()=>{this.task=null;});return this.task;}
 async round(){
  if(!this.ready())return;
  const rows=this.subscriptions.repository.all(),sources=new Map(rows.map(row=>[row.id,row]));let pruned=false;
  for(const [id,entry] of this.entries)if(!sources.has(id) || entry.key!==sourceKey(sources.get(id))){this.entries.delete(id);pruned=true;}
  if(pruned)this.persist();
  if(!rows.some(row=>row.enabled!==false && row.members.length))return;
  const profiles=this.store.profiles(),configs=gatewayRouteConfigs(this.store,profiles),byId=new Map(profiles.map(p=>[p.id,p]));
  const metrics=new Map();const metric=id=>{if(!metrics.has(id)){const p=byId.get(id);metrics.set(id,p?this.current(p,profiles,configs,byId):null);}return metrics.get(id);};
  const candidates=[];
  for(const row of rows){
   if(!this.ready())return;if(row.enabled===false || this.subscriptions.busy.has(row.id))continue;
   const entry=this.entry(row);
   if(this.verify(entry,byId,metric) || !this.allowed(row))continue;
   const after=Math.max(this.started,time(row.updatedAt),entry?.lastAttempt || 0),failedIds=row.members.filter(m=>!m.missing && this.failed(metric(m.profileId),after)).map(m=>m.profileId);
   if(failedIds.length)candidates.push({row,failedIds,lastAttempt:entry?.lastAttempt || 0});
  }
  // Verify every pending result first; an earlier source must not starve new
  // failures or delay their confirmation merely because of insertion order.
  candidates.sort((a,b)=>a.lastAttempt-b.lastAttempt);const candidate=candidates[0];if(!candidate)return;
  const excluded=new Set([...candidate.failedIds,...profiles.filter(p=>p.enabled!==false && (this.supervisor.httpHealthTransport?.(p)?.state!=='ready' || metric(p.id)?.httpStatus==='error')).map(p=>p.id)]);
  for(let changed=true;changed;){changed=false;for(const p of profiles)if(excluded.has(p.gatewayId) && !excluded.has(p.id)){excluded.add(p.id);changed=true;}}
  await this.subscriptions.refresh(candidate.row.id,{reason:'gateway-unavailable',excludeGatewayIds:[...excluded]}).catch(()=>{});
 }
 async close(){this.closed=true;await this.task;}
}
