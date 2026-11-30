import {createHash} from 'node:crypto';
import {isAutoGroup,localExit,autoMembers} from '../shared/auto-group.js';
import {applyRoutesIfReady} from './route-runtime.js';

// Selection remains mihomo url-test's job. This controller only lends runtime
// activation to a bounded emergency candidate; saved switches are never edited.
export class AutoGateway {
 constructor(store,supervisor,{serialize=fn=>fn(),now=Date.now,cooldown=900000,canRun=()=>true}={}){Object.assign(this,{store,supervisor,serialize,now,cooldown,canRun});this.tried=new Map();this.active=null;this.state='idle';this.closed=false;this.task=null;this.started=now();}
 snapshot(){return {state:this.state,activeId:this.active?.id || null,activatedIds:[...(this.supervisor?.autoEnabledIds || [])]};}
 groups(){return this.store.connectionGroups().map(group=>isAutoGroup(group)?{...group,resolvedMembers:group.enabled?autoMembers(this.store.profiles(),group.autoSettings,{active:new Set(this.supervisor?.autoCandidateId?[this.supervisor.autoCandidateId]:[]),directReady:!group.autoSettings.wakeDisabled || this.supervisor?.autoDirectReady===true}):[],runtime:this.snapshot()}:group);}
 tick(){if(this.task || this.closed)return this.task || Promise.resolve();this.task=this.round().catch(()=>{this.state='error';}).finally(()=>{this.task=null;});return this.task;}
 async activate(ids,directReady,candidate=null){
  if(this.closed)return;
  const sup=this.supervisor,before=sup.autoEnabledIds,beforeDirect=sup.autoDirectReady,beforeCandidate=sup.autoCandidateId,next=new Set(ids);
  if(JSON.stringify([...(before || [])].sort())===JSON.stringify([...next].sort()) && !!beforeDirect===directReady && beforeCandidate===candidate)return;
  await this.serialize(async()=>{
   if(this.closed || !this.canRun())return;const current=this.store.connectionGroups().find(isAutoGroup);if(ids.length && (!current?.enabled || !current.autoSettings.wakeDisabled))return;sup.autoEnabledIds=next;sup.autoDirectReady=directReady;sup.autoCandidateId=candidate;
   try{await applyRoutesIfReady(this.store,sup);}catch(error){sup.autoEnabledIds=before;sup.autoDirectReady=beforeDirect;sup.autoCandidateId=beforeCandidate;await applyRoutesIfReady(this.store,sup).catch(()=>{});throw error;}
  });
 }
 chain(id,profiles){const ids=[],seen=new Set();let p=profiles.find(row=>row.id===id);while(p){if(seen.has(p.id))throw Error('Gateway chain contains a cycle.');seen.add(p.id);if(p.enabled===false)ids.push(p.id);if(!p.gatewayId)return ids;p=profiles.find(row=>row.id===p.gatewayId);}throw Error('Gateway dependency is unavailable.');}
 async round(){
  const sup=this.supervisor;if(!this.canRun() || !sup || sup.status().state!=='running')return;
  const group=this.store.connectionGroups().find(isAutoGroup),profiles=this.store.profiles();
  if(!group?.enabled || !group.autoSettings.wakeDisabled){this.active=null;this.state=group?.enabled?'idle':'disabled';await this.activate([],false);return;}
  const external=profiles.filter(p=>!localExit(p));
  const metrics=await sup.telemetry(profiles,this.groups());if(this.closed || !this.canRun() || !metrics.available)return;
  const healthy=id=>{const m=metrics.profiles[id];return m?.available!==false && m?.httpStatus==='ok' && this.now()-Date.parse(m.measuredAt || '')<90000;};
  if(external.some(p=>p.enabled!==false && healthy(p.id))){this.active=null;this.state='running';await this.activate([],false);return;}
  if(this.active){
   const profile=profiles.find(p=>p.id===this.active.id);
   if(profile && healthy(profile.id)){this.state='recovered';return;}
   const limited=profile?.engine==='geph' && await sup.geph?.isRateLimited?.(profile.id);
   const budget=['tor','lantern'].includes(profile?.engine)?180000:60000;
   const transport=profile?sup.httpHealthTransport?.({...profile,enabled:true}):null,metric=metrics.profiles[this.active.id];
   const failed=transport?.state==='failed' || (!transport || transport.state==='ready') && metric?.httpStatus==='error' && Date.parse(metric.measuredAt || '')>=this.active.since;
   if(profile && !limited && !failed && this.now()-this.active.since<budget){this.state='probing';return;}
   this.tried.set(this.active.key,this.now());this.active=null;await this.activate([],false);
  }
  if(external.some(p=>p.enabled!==false && ['unmeasured','checking'].includes(metrics.profiles[p.id]?.httpStatus)) && this.now()-this.started<60000){this.state='checking';return;}
  for(const [key,time] of this.tried)if(this.now()-time>=this.cooldown)this.tried.delete(key);
  for(const profile of external.filter(p=>p.enabled===false)){
   const snapshot=this.store.profileSnapshot(profile.id);if(!snapshot?.config)continue;
   const key=createHash('sha256').update(JSON.stringify([profile.id,snapshot.config,profile.gatewayId])).digest('hex');
   if(this.tried.has(key) && this.now()-this.tried.get(key)<this.cooldown)continue;
   try{const ids=this.chain(profile.id,profiles);if(!group.autoSettings.allowDirect && ids.some(id=>localExit(profiles.find(p=>p.id===id))))continue;await this.activate(ids,false,profile.id);if(this.closed || sup.autoCandidateId!==profile.id)return;this.active={id:profile.id,key,since:this.now()};this.state='probing';return;}
   catch{this.tried.set(key,this.now());}
  }
  this.state=group.autoSettings.allowDirect?'local-fallback':'unavailable';await this.activate([],true);
 }
 async close(){this.closed=true;await this.task;}
}
