import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {replaceConfigurationFile} from './configuration-files.js';
import {gatewayRouteConfigs} from './route-runtime.js';
import {gatewayFingerprint} from './gateway-location.js';

const MINUTE=60000,COOLDOWN=5*MINUTE,MAX_BACKOFF=6*60*MINUTE;
const sourceKey=row=>createHash('sha256').update(row.secrets.url).digest('hex');
const time=value=>Number.isFinite(Date.parse(value))?Date.parse(value):0;
const messages={refreshing:'Updating subscription after connection failure',checking:'Checking gateways after subscription update',recovered:'Subscription updated; connection restored',partial:'Subscription updated; some gateways are still unavailable',unchanged:'Subscription has not changed; retry postponed',failed:'Could not update subscription; previous configurations kept',unconfirmed:'Subscription updated; connection not yet confirmed'};

// Observes completed, cached HTTP rounds only. No network probes or new timer.
// Runtime cooldowns deliberately stay outside portable configuration backups.
export class SubscriptionRecovery {
 constructor(store,subscriptions,supervisor,{stateDir,now=Date.now,canRun=()=>true}={}){
  Object.assign(this,{store,subscriptions,supervisor,now,canRun});this.started=now();this.closed=false;this.task=null;this.entries=new Map();this.path=join(stateDir,'subscription-recovery.json');
  try{
   if(statSync(this.path).size>1024*1024)throw Error();const value=JSON.parse(readFileSync(this.path,'utf8'));
   if(value.version===1 && Array.isArray(value.entries))for(const entry of value.entries.slice(0,20))if(typeof entry.id==='string' && /^[a-f0-9]{64}$/.test(entry.key) && Number.isFinite(entry.lastAttempt) && Number.isFinite(entry.nextAt) && entry.nextAt<=now()+MAX_BACKOFF && entry.lastAttempt<=now())this.entries.set(entry.id,{id:entry.id,key:entry.key,lastAttempt:entry.lastAttempt,nextAt:entry.nextAt,attempts:Math.max(0,Math.min(12,Number(entry.attempts)||0))});
  }catch{/* Missing/corrupt state requires fresh post-start samples and a boot cooldown. */}
  this.subscriptions.onRefresh=event=>this.observe(event);
  this.subscriptions.canRefresh=row=>this.allowed(row);
  this.subscriptions.canRecover=()=>this.ready();
 }
 persist(){for(const entry of [...this.entries.values()].sort((a,b)=>b.lastAttempt-a.lastAttempt).slice(20))this.entries.delete(entry.id);replaceConfigurationFile(this.path,JSON.stringify({version:1,entries:[...this.entries.values()].map(({id,key,lastAttempt,nextAt,attempts})=>({id,key,lastAttempt,nextAt,attempts}))}));}
 entry(row){const value=this.entries.get(row.id);return value?.key===sourceKey(row)?value:null;}
 allowed(row){return this.now()>=Math.max(this.started+COOLDOWN,time(row.updatedAt)+COOLDOWN,this.entry(row)?.nextAt || 0);}
 ready(){return !this.closed && this.canRun() && this.supervisor?.status?.().state==='running' && this.supervisor.recoveryWanted!==false;}
 snapshot(){return Object.fromEntries([...this.entries].flatMap(([id,entry])=>entry.state?[[id,{...entry.source,recovery:{state:entry.state,message:messages[entry.state]}}]]:[]));}
 observe({id,reason,phase,changed}){
  if(this.closed)return;
  const row=this.subscriptions.repository.get(id),automatic=reason==='gateway-unavailable',at=this.now();let entry=this.entry(row);
  if(phase==='started'){
   entry={id,key:sourceKey(row),attempts:automatic?(entry?.attempts || 0)+1:0,lastAttempt:at,nextAt:at+COOLDOWN,state:automatic?'refreshing':null};
   entry.nextAt=at+Math.min(MAX_BACKOFF,COOLDOWN*2**Math.max(0,entry.attempts-1));this.entries.set(id,entry);
   try{this.persist();}catch{if(automatic){entry.nextAt=at+MAX_BACKOFF;throw Error('Could not save subscription recovery cooldown.');}}
  }else if(entry){
   if(automatic){entry.state=phase==='failed'?'failed':changed?'checking':'unchanged';entry.verifyAfter=at;entry.targets=row.members.filter(m=>!m.missing).map(m=>m.profileId);}
   else entry.state=null;
   this.updateSource(entry,row);try{this.persist();}catch{/* Keep the in-memory cooldown even if the filesystem becomes unavailable. */}
  }
  if(automatic){this.updateSource(entry,row);this.report(entry);}
 }
 updateSource(entry,row){entry.source={updatedAt:row.updatedAt,error:row.error || null,missing:row.members.filter(m=>m.missing).length,count:row.members.length,configCount:Array.isArray(row.secrets.records)?row.secrets.records.length:row.members.length};}
 report(entry){if(entry.reported===entry.state)return;entry.reported=entry.state;try{this.store.recordEvent('system','SYSTEM subscription-recovery-'+entry.state,['failed','partial','unconfirmed'].includes(entry.state)?503:200,entry.id);}catch{/* Audit storage failure must not undo an already applied configuration. */}}
 current(profile,profiles,configs,byId){
  const sup=this.supervisor,seen=new Set();let p=profile;
  while(p){if(p.enabled===false || seen.has(p.id))return null;seen.add(p.id);if(!p.gatewayId)break;p=byId.get(p.gatewayId);if(!p)return null;}
  if(sup.httpHealthTransport?.(profile)?.state!=='ready')return null;
  if(gatewayFingerprint(profiles,configs,profile.id)!==gatewayFingerprint(sup._routes?.profiles || [],sup._routes?.configs || [],profile.id))return null;
  return sup.httpHealth?.get(profile) || null;
 }
 fresh(metric){const at=time(metric?.measuredAt);return at>0 && at<=this.now() && this.now()-at<3*(this.supervisor.healthPolicy?.interval || MINUTE);}
 failed(metric,after){
  if(metric?.httpStatus!=='error' || !this.fresh(metric))return false;
  const history=metric.httpHistory || [],samples=history.slice(-2),at=time(metric.measuredAt);
  return samples.length===2 && at===time(samples[1].time) && this.now()-time(samples[0].time)<3*(this.supervisor.healthPolicy?.interval || MINUTE) && time(samples[0].time)>after && time(samples[1].time)>time(samples[0].time) && samples.every(s=>s.delay===null);
 }
 tick(){if(this.closed || this.task)return this.task || Promise.resolve();this.task=this.round().finally(()=>{this.task=null;});return this.task;}
 async round(){
  if(!this.ready())return;
  const rows=this.subscriptions.repository.all(),ids=new Set(rows.map(r=>r.id));let pruned=false;
  for(const [id,entry] of this.entries)if(!ids.has(id) || entry.key!==sourceKey(rows.find(row=>row.id===id))){this.entries.delete(id);pruned=true;}if(pruned)this.persist();
  if(!rows.some(row=>row.enabled!==false && row.members.length))return;
  const profiles=this.store.profiles(),configs=gatewayRouteConfigs(this.store,profiles),byId=new Map(profiles.map(p=>[p.id,p]));
  const metrics=new Map();const metric=id=>{if(!metrics.has(id)){const p=byId.get(id);metrics.set(id,p?this.current(p,profiles,configs,byId):null);}return metrics.get(id);};
  for(const row of rows){
   if(!this.ready())return;if(row.enabled===false || this.subscriptions.busy.has(row.id))continue;
   const entry=this.entry(row);
   if(entry?.state==='checking'){
    const targets=entry.targets.filter(id=>byId.get(id)?.enabled!==false),fresh=targets.map(metric).filter(m=>this.fresh(m) && time(m.measuredAt)>entry.verifyAfter),ok=fresh.filter(m=>m.httpStatus==='ok').length,failed=fresh.filter(m=>m.httpStatus==='error').length;
    if(targets.length && ok===targets.length){entry.state='recovered';entry.attempts=0;entry.nextAt=entry.lastAttempt+COOLDOWN;this.persist();}
    else if(this.now()-entry.verifyAfter>=COOLDOWN)entry.state=ok && failed?'partial':'unconfirmed';
    if(entry.state!=='checking')this.report(entry);
    continue;
   }
   if(!this.allowed(row))continue;
   const after=Math.max(this.started,time(row.updatedAt),entry?.lastAttempt || 0),failedIds=row.members.filter(m=>!m.missing && this.failed(metric(m.profileId),after)).map(m=>m.profileId);
   if(!failedIds.length)continue;
   // Failed wrapped paths must not be used to download their own replacement.
   const excluded=new Set([...failedIds,...profiles.filter(p=>p.enabled!==false && (this.supervisor.httpHealthTransport?.(p)?.state!=='ready' || metric(p.id)?.httpStatus==='error')).map(p=>p.id)]);for(let changed=true;changed;){changed=false;for(const p of profiles)if(excluded.has(p.gatewayId) && !excluded.has(p.id)){excluded.add(p.id);changed=true;}}
   await this.subscriptions.refresh(row.id,{reason:'gateway-unavailable',excludeGatewayIds:[...excluded]}).catch(()=>{});return;
  }
 }
 async close(){this.closed=true;await this.task;}
}
