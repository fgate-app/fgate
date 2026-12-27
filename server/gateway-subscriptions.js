import {subscriptionSettings as settings} from './subscription-settings.js';
import {connectionGroupContains} from '../shared/connection-groups.js';
import {randomUUID,createHash} from 'node:crypto';
import {dirname} from 'node:path';
import {Store} from './store.js';
import {configRecords} from '../shared/gateway-config.js';
import {gatewayEditor} from './gateway-editor.js';
import {AccessPointRepository} from './access-points/repository.js';
import {PublicError} from './public-error.js';
import {resourceUrl} from './resource-fetch.js';
import {transaction} from './database.js';
const RESTORE_FAILURE='Could not restore routing after a failed subscription update. Check the routing engine and retry.';
const fail=(message,status=400)=>{throw Object.assign(new PublicError(message),{status});};

const publicRow=row=>({id:row.id,name:row.name,origin:new URL(row.secrets.url).origin,intervalHours:row.intervalHours || 6,enabled:row.enabled!==false,updatedAt:row.updatedAt || null,nextAt:row.nextAt || null,error:row.error || null,count:row.members.length,configCount:Array.isArray(row.secrets.records)?row.secrets.records.length:row.members.length,missing:row.members.filter(m=>m.missing).length});
// Compare normalized connection data without the provider's display label.
// Sorting object keys makes JSON/YAML key order irrelevant; arrays retain order.
function connectionSignature(snapshot){
 const stable=value=>Array.isArray(value)?value.map(stable):value && typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
 const {engine,config}=snapshot.config;
 let data;
 if(['xray','mihomo'].includes(engine))data=JSON.parse(config);
 else {const uri=new URL(config);uri.hash='';data=uri.toString();}
 return createHash('sha256').update(JSON.stringify([engine,stable(data)])).digest('hex');
}
// Compare selected live configurations: a row refresh can cache newer records
// for the other gateways without applying them. Raw file/cache equality is insufficient.
function refreshChanges(store,members,targets,rows,profileId){
 const byKey=new Map(members.map(member=>[member.key,member])),available=new Set(rows.map(row=>row.key));
 for(const target of targets){
  const member=byKey.get(target.key),old=member && store.profileSnapshot(member.profileId);
  if(!old?.config || member.missing)return true;
  let signature;try{signature=connectionSignature(old);}catch{return true;}
  if(signature!==connectionSignature(target.snapshot))return true;
  if(old.profile.name===member.providerName && old.profile.name!==target.label)return true;
 }
 return members.some(member=>(!profileId || member.profileId===profileId) && !available.has(member.key) && (!member.missing || store.profileSnapshot(member.profileId)?.profile.enabled===1));
}
export class GatewaySubscriptions{
 constructor(store,{fetchImpl,validate=async()=>{},apply=async()=>{},serialize=action=>action(),probeLocation=null,knownLocation=()=>null,onRefresh=()=>{},onChange=()=>{},canRefresh=()=>true,canRecover=()=>true,now=Date.now,stateDir=process.env.FREEDOMGATE_STATE_DIR || dirname(process.env.FREEDOMGATE_DB || '.data/freedomgate.sqlite')}={}){
  Object.assign(this,{store,fetchImpl,validate,apply,serialize,probeLocation,knownLocation,onRefresh,onChange,canRefresh,canRecover,now});this.controller=new AbortController();this.previews=new Map();this.busy=new Set();this.tasks=new Set();this.refreshTasks=new Map();this.closed=false;
  this.repository=new AccessPointRepository(store.db,{stateDir,table:'gateway_subscriptions',present:publicRow,notFound:'Subscription not found.'});
 }
 run(action){if(this.closed)return Promise.reject(Object.assign(new PublicError('Subscriptions are shutting down.'),{status:503}));const promise=Promise.resolve().then(action);this.tasks.add(promise);promise.then(()=>this.tasks.delete(promise),()=>this.tasks.delete(promise));return promise;}
 preview(input,options){return this.run(()=>this.performPreview(input,options));}
 save(id,input){return this.run(()=>this.performSave(id,input));}
 refresh(id,options={}){
  const key=JSON.stringify([id,options.profileId || null]);if(this.refreshTasks.has(key))return this.refreshTasks.get(key);
  const task=this.run(()=>this.performRefresh(id,options));this.refreshTasks.set(key,task);
  const finish=()=>this.refreshTasks.delete(key);task.then(finish,finish);return task;
 }
 configure(id,input){return this.run(()=>this.performConfigure(id,input));}
 notifyChange(row,removed=false){try{this.onChange({id:row.id,row,removed});}catch{/* State observers cannot roll back an applied configuration. */}}
 list(){return this.repository.list();}
 membership(){return new Map(this.repository.all().flatMap(row=>row.members.map(m=>[m.profileId,{subscriptionId:row.id,subscriptionName:row.name,subscriptionMissing:!!m.missing}])));}
 reconcileRecords(source,records){
  // Prefer existing provider keys, then identical connection data after a
  // rename, then a unique unchanged label/type for endpoint rotation.
  const identity=(label,type)=>JSON.stringify([label,type]);
  const old=source.members.flatMap(member=>{const snapshot=this.store.profileSnapshot(member.profileId);if(!snapshot?.config)return [];try{return [{member,identity:identity(member.providerName || snapshot.profile.name,gatewayEditor(snapshot).type),signature:connectionSignature(snapshot)}];}catch{return [];}});
  const incoming=records.map(record=>({record,identity:identity(record.label,record.type),signature:connectionSignature(record.snapshot)}));
  const counts=(list,field)=>{const map=new Map();for(const item of list)map.set(item[field],(map.get(item[field]) || 0)+1);return map;};
  const used=new Set(),matches=new Map(),byKey=new Map(old.map(item=>[item.member.key,item]));
  for(const item of incoming)if(byKey.has(item.record.key)){matches.set(item,item.record.key);used.add(item.record.key);}
  for(const field of ['signature','identity']){
   const oldCounts=counts(old,field),newCounts=counts(incoming,field);
   const candidates=new Map(old.filter(item=>!used.has(item.member.key) && oldCounts.get(item[field])===1 && newCounts.get(item[field])===1).map(item=>[item[field],item.member.key]));
   for(const item of incoming){const key=candidates.get(item[field]);if(!matches.has(item) && key && !used.has(key)){matches.set(item,key);used.add(key);}}
  }
  return incoming.map(item=>matches.has(item)?{...item.record,key:matches.get(item)}:item.record);
 }
 async reconcileDownloadedRecords(source,records,{signal}={}){
  const rows=source?this.reconcileRecords(source,records):records;
  if(!this.probeLocation)return rows;
  const abort=AbortSignal.any([this.controller.signal,...(signal?[signal]:[])]),oldKeys=new Set(source?.members.map(m=>m.key)),previous=source?.secrets.records || [];
  const pending=rows.filter(record=>!oldKeys.has(record.key));let cursor=0;
  await Promise.all(Array.from({length:Math.min(2,pending.length)},async()=>{
   while(cursor<pending.length){if(abort.aborted)throw Error('Subscription location check cancelled.');const record=pending[cursor++];
    try{await this.validate(record.snapshot);this.store.validateGateway?.(record.snapshot);const location=await this.probeLocation(record.snapshot,{signal:abort});record.location=location?.countryCode && /^[A-Z]{2}$/.test(location.countryCode)?{countryCode:location.countryCode}:null;}catch{record.location=null;}
   }
  }));
  if(abort.aborted)throw Error('Subscription location check cancelled.');
  const reserved=new Set(rows.filter(record=>oldKeys.has(record.key)).map(record=>record.key));
  // Preserve confirmed countries for unchanged records without probing them again.
  for(const record of rows)if(oldKeys.has(record.key))record.location=this.knownLocation(source.members.find(m=>m.key===record.key).profileId) || previous.find(r=>r.key===record.key)?.location || null;
  const replacements=new Set();
  for(const member of source?.members || []){
   if(reserved.has(member.key))continue;
   const label=member.providerName || this.store.profileSnapshot(member.profileId)?.profile.name || '',emoji=label.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u)?.[0];
   const country=this.knownLocation(member.profileId)?.countryCode || previous.find(r=>r.key===member.key)?.location?.countryCode || (emoji?Array.from(emoji,c=>String.fromCharCode(c.codePointAt(0)-0x1F1E6+65)).join(''):null);
   const candidates=pending.filter(record=>record.location && !replacements.has(record));
   const replacement=candidates.find(record=>country && record.location.countryCode===country) || candidates[0];
   if(replacement){replacements.add(replacement);replacement.key=member.key;reserved.add(member.key);}
  }
  return rows;
 }
 cachedRecords(row){const records=Array.isArray(row.secrets.records)?row.secrets.records:row.members.flatMap(member=>{const snapshot=this.store.profileSnapshot(member.profileId);return snapshot?.config?[{key:member.key,label:member.providerName || snapshot.profile.name,type:gatewayEditor(snapshot).type,snapshot}]:[];});return this.reconcileRecords(row,records);}

 usage(profileId){
  const allGroups=this.store.connectionGroups(),groups=allGroups.filter(group=>connectionGroupContains(allGroups,group.id,profileId));const targets=new Set([profileId,...groups.map(group=>group.id)]);
  return {routes:[...this.store.routeGroups(),...this.store.deviceRoutes()].filter(route=>targets.has(route.routeId)).map(route=>route.name),groups:groups.map(group=>group.name),gateways:this.store.profiles().filter(profile=>profile.gatewayId===profileId).map(profile=>profile.name)};
 }
 nodeDetails(row,records=this.cachedRecords(row)){
  const nodes=[...records,...row.members.filter(member=>!records.some(node=>node.key===member.key)).map(member=>({key:member.key,label:member.providerName,type:this.store.profileSnapshot(member.profileId)?.profile.protocol || ''}))];
  return nodes.map(node=>{const member=row.members.find(member=>member.key===node.key),profile=member?this.store.profileSnapshot(member.profileId)?.profile:null,usage=profile?this.usage(profile.id):{routes:[],groups:[],gateways:[]};return {key:node.key,label:profile?.name || node.label,type:node.type,profileId:profile?.id || null,enabled:!!profile?.enabled,available:records.some(record=>record.key===node.key),usage,inUse:Object.values(usage).some(list=>list.length)};});
 }
 details(id){const row=this.repository.get(id);return {...publicRow(row),url:row.secrets.url,recordsComplete:Array.isArray(row.secrets.records) && row.secrets.recordsComplete!==false,records:this.nodeDetails(row)};}
 isBusy(profileId){return this.repository.all().some(row=>this.busy.has(row.id) && row.members.some(m=>m.profileId===profileId));}
 async download(url,signal,excludeGatewayIds=[]){
  const response=await this.fetchImpl(resourceUrl(url),{excludeGatewayIds,maxBytes:262144,validate:bytes=>configRecords(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(90000),...(signal?[signal]:[])])});
  if(!response.ok)fail('Could not download the subscription.',502);const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>262144)fail('The subscription is too large.');
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('The subscription must use UTF-8.');}
  const temp=new Store(':memory:');
  try{const rows=configRecords(text).map(value=>{
   const profile=temp.importProfile({value}),snapshot=temp.profileSnapshot(profile.id),editor=gatewayEditor(snapshot),f=editor.fields || {};
   const key=createHash('sha256').update(JSON.stringify([profile.name,editor.type,f.server,f.port,f.network,f.path,f.serviceName,f.proto])).digest('hex');
   return {key,label:profile.name,type:editor.type,snapshot};
  });if(!rows.length)fail('The subscription contains no connections.');if(new Set(rows.map(row=>row.key)).size!==rows.length)fail('The subscription contains ambiguous duplicate connections.');return rows;
  }catch(error){if(error instanceof PublicError)throw error;fail('The subscription contains unsupported or invalid connections.');}finally{temp.close();}
 }
 async performPreview(input,{signal}={}){
  if(this.closed)fail('Subscriptions are shutting down.',503);const config=settings(input),url=resourceUrl(input.url);
  let rows=await this.download(url,signal);
  if(this.closed || signal?.aborted)fail('Subscription preview cancelled.',409);
  for(const [id,p] of this.previews)if(!p.pending && p.expires<this.now())this.previews.delete(id);if(this.previews.size>=20)fail('Wait for a subscription preview to expire.',409);
  const token=randomUUID();this.previews.set(token,{...config,url,rows,pending:true,expires:this.now()+300000});
  try{
   const old=input.id?this.repository.get(input.id):null;rows=await this.reconcileDownloadedRecords(old,rows,{signal});
   if(this.closed || signal?.aborted)fail('Subscription preview cancelled.',409);
   Object.assign(this.previews.get(token),{rows,pending:false,expires:this.now()+300000});
   return {token,records:old?this.nodeDetails(old,rows):rows.map(({key,label,type})=>({key,label,type})),selected:old?old.members.filter(m=>rows.some(r=>r.key===m.key)).map(m=>m.key):rows.map(row=>row.key)};
  }catch(error){this.previews.delete(token);throw error;}
 }
 async performSave(id,input){
  const preview=this.previews.get(input.token);if(!preview || preview.expires<this.now())fail('Load the subscription again before saving.',409);
  if(!Array.isArray(input.selected) || !input.selected.length || new Set(input.selected).size!==input.selected.length || input.selected.some(key=>!preview.rows.some(row=>row.key===key)))fail('Select connections from this subscription.');
  const source=id?this.repository.get(id):{id:randomUUID(),members:[]};
  if(!id && this.list().length>=20)fail('Add no more than 20 subscriptions.');
  const row={...source,name:preview.name,intervalHours:preview.intervalHours,enabled:preview.enabled,secrets:{url:preview.url}};
  const result=await this.sync(row,preview.rows,{selected:input.selected});this.previews.delete(input.token);return result;
 }
 async performConfigure(id,input){
  const source=this.repository.get(id),config=settings(input),url=resourceUrl(input.url);
  let records=this.cachedRecords(source);
  if(input.token){const preview=this.previews.get(input.token);if(!preview || preview.expires<this.now() || preview.url!==url)fail('Load the subscription again before saving.',409);records=preview.rows;}
  else if(url!==source.secrets.url)fail('Load the subscription again before saving.',409);
  const known=new Set([...records.map(row=>row.key),...source.members.map(member=>member.key)]);
  if(!Array.isArray(input.states) || new Set(input.states.map(row=>row?.key)).size!==input.states.length || input.states.some(row=>!row || !known.has(row.key) || typeof row.enabled!=='boolean') || input.states.length!==known.size)fail('Select connections from this subscription.');
  const states=new Map(input.states.map(row=>[row.key,row.enabled]));
  if(input.states.some(row=>row.enabled && !records.some(record=>record.key===row.key)))fail('This connection is no longer available in the subscription.');
  const selected=[...new Set([...source.members.map(member=>member.key),...input.states.filter(row=>row.enabled).map(row=>row.key)])];
  const row={...source,...config,secrets:{...source.secrets,url}};
  const result=await this.sync(row,records,{selected,states,confirmDisable:input.confirmDisable,downloaded:!!input.token,preserveConfig:!input.token});if(input.token)this.previews.delete(input.token);return result;
 }
 async performRefresh(id,{profileId,signal,reason='manual',excludeGatewayIds=[]}={}){
  if(this.busy.has(id))fail('This subscription is already updating.',409);this.busy.add(id);
  try{
   const row=this.repository.get(id);if(profileId && !row.members.some(m=>m.profileId===profileId))fail('This gateway does not belong to the subscription.');
   await this.onRefresh({id,reason,phase:'started'});
   const rows=await this.reconcileDownloadedRecords(row,await this.download(row.secrets.url,signal,excludeGatewayIds),{signal});
   const result=await this.sync(row,rows,{profileId,locked:true,skipUnchanged:true,guard:reason==='gateway-unavailable'?this.canRecover:null});
   await this.onRefresh({id,reason,phase:'completed',changed:result.changed});return result;
  }catch(error){
   const row=this.repository.get(id);row.error=error.code==='SUBSCRIPTION_ROLLBACK_FAILED'?RESTORE_FAILURE:'Could not update the subscription. Previous configurations were preserved.';row.nextAt=new Date(this.now()+15*60000).toISOString();this.repository.save(row);
   await this.onRefresh({id,reason,phase:'failed'});throw error;
  }finally{this.busy.delete(id);}
 }
 async sync(row,rows,{selected=row.members.map(m=>m.key),profileId,locked=false,states,confirmDisable,downloaded=true,preserveConfig=false,skipUnchanged=false,guard=null}={}){
  if(!locked){if(this.busy.has(row.id))fail('This subscription is already updating.',409);this.busy.add(row.id);}
  try{return await this.serialize(async()=>{
   if(this.closed)fail('Subscriptions are shutting down.',503);
   if(guard && !guard())fail('Automatic subscription refresh paused.',409);
   rows=this.reconcileRecords(row,rows);
   const previous=this.repository.all().find(p=>p.id===row.id),members=row.members.filter(m=>selected.includes(m.key)),detached=row.members.filter(m=>!selected.includes(m.key));
   if(states){const required=members.flatMap(member=>{const profile=this.store.profileSnapshot(member.profileId)?.profile;if(profile?.enabled && states.get(member.key)===false){const usage=this.usage(profile.id);if(Object.values(usage).some(list=>list.length) && !(Array.isArray(confirmDisable) && confirmDisable.includes(profile.id)))return [{profileId:profile.id,key:member.key,name:profile.name,usage}];}return [];});if(required.length)throw Object.assign(new PublicError('Confirm disabling gateways that are in use.'),{status:409,code:'gateway-disable-confirmation-required',inUse:required});}
   const targets=rows.filter(r=>selected.includes(r.key) && (!profileId || members.some(m=>m.profileId===profileId && m.key===r.key)));
   const changed=skipUnchanged && refreshChanges(this.store,members,targets,rows,profileId),shouldApply=!skipUnchanged || changed;
   if(shouldApply){
    for(const target of targets){
     const member=members.find(member=>member.key===target.key),old=member?this.store.profileSnapshot(member.profileId):null;
     if(old && states?.get(target.key)===false)continue;
     const snapshot=preserveConfig && old?old:target.snapshot;await this.validate(snapshot);this.store.validateGateway?.(snapshot);
    }
   }
   if(guard && !guard())fail('Automatic subscription refresh paused.',409);
   const touched=new Map(),created=[];
   const restore=()=>transaction(this.store.db,()=>{
    for(const id of created){this.store.db.prepare('DELETE FROM profile_configs WHERE profile_id=?').run(id);this.store.db.prepare('DELETE FROM profiles WHERE id=?').run(id);}
    for(const snapshot of touched.values())this.writeSnapshot(snapshot);
    if(previous)this.repository.save(previous);else this.repository.remove(row.id);
   });
   try{
    transaction(this.store.db,()=>{
     for(const target of targets){
      let member=members.find(m=>m.key===target.key),old=member?this.store.profileSnapshot(member.profileId):null;
      if(member && !old){members.splice(members.indexOf(member),1);member=null;}
      // Retain byte-identical live configs when no reapply is needed; cached
      // health fingerprints must still match the configuration on disk.
      if(!shouldApply){member.providerName=target.label;member.missing=false;continue;}
      if(old)touched.set(old.profile.id,old);
      const id=old?.profile.id || randomUUID();if(!old)created.push(id);
      const profile=old && preserveConfig?{...old.profile}:old?{...old.profile,protocol:target.snapshot.profile.protocol,engine:target.snapshot.profile.engine,name:old.profile.name===member.providerName?target.label:old.profile.name}:{...target.snapshot.profile,id,enabled:0};

      if(states?.has(target.key))profile.enabled=Number(states.get(target.key));
      this.writeSnapshot({profile,config:preserveConfig && old?old.config:target.snapshot.config});
      if(!member){member={key:target.key,profileId:id};members.push(member);}member.providerName=target.label;member.missing=false;
     }
     for(const member of members.filter(m=>(!profileId || m.profileId===profileId) && !rows.some(r=>r.key===m.key))){const old=this.store.profileSnapshot(member.profileId);if(old && shouldApply){touched.set(old.profile.id,old);this.store.db.prepare('UPDATE profiles SET enabled=0 WHERE id=?').run(member.profileId);}member.missing=true;}
     row.members=members;row.secrets={...row.secrets,recordsComplete:downloaded || (Array.isArray(row.secrets.records) && row.secrets.recordsComplete!==false),records:rows};if(downloaded)row.updatedAt=new Date(this.now()).toISOString();row.nextAt=new Date(this.now()+row.intervalHours*3600000).toISOString();row.error=null;this.repository.save(row);
    });
    if(shouldApply)await this.apply();this.notifyChange(row);return {...publicRow(row),detached:detached.length,...(skipUnchanged?{changed}:{})};
   }catch(error){restore();if(shouldApply)try{await this.apply();}catch{throw Object.assign(new PublicError(RESTORE_FAILURE),{status:502,code:'SUBSCRIPTION_ROLLBACK_FAILED'});}throw error;}
  });}finally{if(!locked)this.busy.delete(row.id);}
 }
 writeSnapshot({profile,config}){
  const keys=Object.keys(profile);this.store.db.prepare('INSERT INTO profiles ('+keys.join(',')+') VALUES ('+keys.map(()=>'?').join(',')+') ON CONFLICT(id) DO UPDATE SET '+keys.filter(k=>k!=='id').map(k=>k+'=excluded.'+k).join(',')).run(...keys.map(k=>profile[k]));
  this.store.db.prepare('DELETE FROM profile_configs WHERE profile_id=?').run(profile.id);if(config)this.store.db.prepare('INSERT INTO profile_configs VALUES (?,?,?)').run(profile.id,config.engine,config.config);
 }
 removeGateway(id){return this.run(()=>this.serialize(async()=>{
  if(this.isBusy(id))fail('This subscription is already updating.',409);
  const snapshot=this.store.profileSnapshot(id);if(!snapshot)return false;
  const sources=this.repository.all().filter(row=>row.members.some(member=>member.profileId===id)).map(row=>this.store.db.prepare('SELECT * FROM gateway_subscriptions WHERE id=?').get(row.id));
  // Store validates references before any deletion. Do not retry apply for a
  // rejected deletion, and do not hold a SQLite transaction across awaits.
  const removed=this.store.removeProfile(id);for(const row of sources)this.busy.add(row.id);
  try{this.forgetProfile(id);await this.apply();for(const row of sources)this.notifyChange(this.repository.get(row.id));return removed;}
  catch(error){
   transaction(this.store.db,()=>{this.writeSnapshot(snapshot);for(const row of sources)this.store.db.prepare('UPDATE gateway_subscriptions SET value=? WHERE id=?').run(row.value,row.id);});
   try{await this.apply();}catch{fail('Could not restore routing after a failed gateway deletion. Check the routing engine and retry.',502);}throw error;
  }finally{for(const row of sources)this.busy.delete(row.id);}
 }));}
 forgetProfile(profileId){return this.forgetProfiles([profileId]);}
 forgetProfiles(ids){const removed=new Set(ids);for(const row of this.repository.all())if(row.members.some(member=>removed.has(member.profileId))){row.members=row.members.filter(member=>!removed.has(member.profileId));this.repository.save(row);}}
 remove(id){return this.removeMany([id]);}
 removeMany(ids){const rows=ids.map(id=>{if(this.busy.has(id))fail('This subscription is already updating.',409);return this.repository.get(id);});transaction(this.store.db,()=>{for(const row of rows)this.repository.remove(row.id);});for(const row of rows)this.notifyChange({id:row.id},true);return {ok:true};}
 setEnabled(ids,enabled){const rows=ids.map(id=>{if(this.busy.has(id))fail('This subscription is already updating.',409);return this.repository.get(id);}).filter(row=>(row.enabled!==false)!==enabled).map(row=>({...row,enabled}));transaction(this.store.db,()=>{for(const row of rows)this.repository.save(row);});for(const row of rows)this.notifyChange(row);return {ok:true};}
 async tick(){if(this.closed)return;for(const row of this.repository.all())if(row.enabled!==false && !this.busy.has(row.id) && this.canRefresh(row) && Date.parse(row.nextAt || 0)<=this.now())await this.refresh(row.id,{reason:'scheduled'}).catch(()=>{});}
 close(){this.closed=true;this.controller.abort();this.previews.clear();return Promise.allSettled([...this.tasks]);}
}
