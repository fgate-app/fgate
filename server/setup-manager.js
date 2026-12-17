import {SetupState,setupStateError} from './setup-state.js';
import {setupContext,buildSetupPlan,saveSetupRules,setupDnsSettings,setupConfigRevision} from './setup-plan.js';
import {applyRoutesIfReady} from './route-runtime.js';
import {applyNetworkSettings} from './network-apply.js';
import {applyDnsSettings} from './dns-apply.js';
import {diagnosticGatewaySession} from './diagnostic-gateway-session.js';
import {clientNetworks} from '../shared/network.js';
import {resolveSetupGateway} from '../shared/setup-gateways.js';
import {dnsMatrixCatalog} from './dns-matrix-catalog.js';
import {domainListsStatus,prepareDomainCatalog} from './domain-lists.js';
import {HttpError} from './http.js';

export class SetupManager{
 constructor({store,supervisor,filter,filterPolicy,interfaces,backups,networkApply,networkStop,networkSuspend,zapretApply,zapretStatus,stopZapret,selectDns,verify,onState=()=>{}}){
  Object.assign(this,{store,supervisor,filter,filterPolicy,interfaces,backups,networkApply,networkStop,networkSuspend,zapretApply,zapretStatus,stopZapret,selectDns});
  this.onState=onState;this.lastVerified=0;
  this.state=new SetupState({store,directory:backups.stateDir,onState,restoreRuntime:(previous,plan)=>this.restoreRuntime(plan),verify:async()=>{const ready=supervisor?.status().state==='running' && filter?.status().state==='running';if(!ready)return false;if(Date.now()-this.lastVerified<5000)return true;const ok=verify?await verify(this.state.record?.plan):true;if(ok)this.lastVerified=Date.now();return ok;}});
 }
 get pending(){return this.state.pending;}
 status(){return this.state.status();}
 context(){return {...setupContext(this.store,this.interfaces()),operation:this.status()};}
 markComplete(){const value={...this.store.settings(),setupPending:false,setupCompleted:true};this.store.db.prepare('UPDATE settings SET value=? WHERE id=1').run(JSON.stringify(value));}
 async prepare(input,{signal}={}){
  if(this.pending)throw setupStateError('Setup changes are awaiting confirmation.');
  if(input.revision!==setupConfigRevision(this.store))throw setupStateError('Settings changed. Review the setup plan again.');
  await prepareDomainCatalog();signal?.throwIfAborted();const catalog=domainListsStatus();
  for(const id of input.services || [])if(!catalog.presets.some(row=>row.id===id && row.available))throw new HttpError(409,'The selected domain preset is unavailable.');
  const profiles=this.store.profiles(),selected=[...(input.services || []).map(id=>resolveSetupGateway(profiles,input.serviceRoutes?.[id])),resolveSetupGateway(profiles,input.otherTraffic)].filter(Boolean),dnsProfile=selected.find(row=>!['direct','zapret'].includes(row.engine)) || selected[0];
  if(!dnsProfile)throw new HttpError(400,'Gateway not found.');
  const before=setupConfigRevision(this.store),dns=await (this.selectDns?this.selectDns(dnsProfile,{signal}):this.chooseDns(dnsProfile,{signal}));
  if(before!==setupConfigRevision(this.store))throw setupStateError('Settings changed. Review the setup plan again.');
  const filteringPresets=[['ads','blockAds','tracking--ads'],['trackers','blockTrackers','tracking--telemetry']].map(([id,flag,preset])=>({id,flag,presetIds:[preset]}));
  for(const row of filteringPresets)if(input[row.flag]&&!catalog.presets.some(preset=>preset.id===row.presetIds[0]&&preset.available))throw new HttpError(409,'The selected domain preset is unavailable.');
  const plan=buildSetupPlan(this.store,input,this.interfaces(),{dns,filteringPresets});plan.filter.protectionEnabled=(input.blockAds||input.blockTrackers)||plan.filter.protectionEnabled;
  return this.state.prepare(plan);
 }
 async chooseDns(profile,{signal}={}){
  if(!this.supervisor?.diagnoseGatewayDns)throw new HttpError(503,'DNS diagnostics are unavailable.');
  const release=await diagnosticGatewaySession(this.store,this.supervisor,profile.id,{signal});const chosen=[];
  try{for(const provider of dnsMatrixCatalog().providers.filter(row=>row.filtering==='none').slice(0,4)){
   signal?.throwIfAborted();const report=await this.supervisor.diagnoseGatewayDns(profile.id,{signal,name:'example.com',providers:[provider.id],family:4,transports:['doh']});
   if(!report.path?.configChanged && report.attempts?.length===4 && report.attempts.every(row=>row.state==='ok' && row.rcode===0 && !row.truncated && row.pathObservation?.state==='verified'))chosen.push(provider.id);
   if(chosen.length===2)break;
  }}finally{await release();}
  if(!chosen.length)throw new HttpError(409,'No working DNS resolver was found.');
  return setupDnsSettings(this.store,chosen,profile);
 }
 async apply(id){
  if(this.state.record?.id!==id)this.lastVerified=0;
  const prepared=this.state.record?.id===id?null:this.state.prepared.get(id);if(prepared){prepared.plan.previousZapretRunning=(await this.zapretStatus()).running===true;prepared.plan.previousFilterConfiguration=await this.filter.configuration();prepared.plan.previousFilterPolicy=await this.filter.policySnapshot();}
  const result=await this.state.apply(id,{backup:()=>this.backups.create(),apply:async plan=>{
   this.onState(true);this.stage('rules');
   await this.filterPolicy.change(()=>saveSetupRules(this.store,plan),{apply:()=>applyRoutesIfReady(this.store,this.supervisor)});
   this.stage('dns');const result=await applyDnsSettings(this.store,{supervisor:this.supervisor,filter:this.filter,save:true,input:plan.dns});if(result.status!==200)throw Error(result.data.error || 'Failed to apply DNS settings.');
   await this.filterPolicy.configureAdGuard(plan.filter);
   this.stage('network');await applyNetworkSettings(this.store,plan.network,{interfaces:this.interfaces(),supervisor:this.supervisor,networkApply:this.networkApply,pauseTransit:this.networkSuspend,backup:async()=>({id:this.state.record.backupId})});
   const profiles=this.store.profiles(),needsDpi=plan.previousZapretRunning || [...plan.services.map(row=>row.profileId),plan.otherTraffic].some(id=>profiles.find(row=>row.id===id)?.engine==='zapret');
   if(needsDpi){const applied=await this.zapretApply({settings:this.store.zapretSettings()});if(!applied?.ok)throw Error('Failed to apply DPI bypass.');}
   this.stage('verify');
  }}).catch(error=>{this.onState(this.pending);throw error;});
  this.onState(this.pending);return result;
 }
 stage(stage){this.state.record.stage=stage;this.state.save();}
 async confirm(id,confirmation){const result=await this.state.confirm(id,confirmation);this.markComplete();this.onState(false);return result;}
 async rollback(){try{return await this.state.rollback();}finally{this.onState(this.pending);}}
 async recover(){try{await this.state.recover();}finally{this.onState(this.pending);}}
 async restoreRuntime(plan){
  const failures=[];
  const attempt=async(label,action)=>{try{await action();}catch{failures.push(label);}};
  if(this.supervisor){this.supervisor.networkSetup=this.store.networkSettings(this.interfaces());this.supervisor.lanSubnets=clientNetworks(this.supervisor.networkSetup).map(row=>row.subnet);}
  let routingReady=true;
  await attempt('routing',async()=>{try{await applyRoutesIfReady(this.store,this.supervisor);if(this.supervisor && !(await this.supervisor.apply(this.store.dnsSettings()))?.ok)throw Error();}catch(error){routingReady=false;throw error;}});
  await attempt('filter',async()=>{const config=this.store.adGuardSettings() || plan?.previousFilterConfiguration;if(config)await this.filter.configure(config);if(plan?.previousFilterPolicy){const current=await this.filter.policySnapshot();await this.filter.reconcileUserRules(current.userRules,plan.previousFilterPolicy.userRules);await this.filter.reconcileFilters(current.filters.map(row=>row.url),plan.previousFilterPolicy.filters);}});
  await attempt('network',async()=>{const result=this.store.hasNetworkSettings()?await this.networkApply({...this.store.networkSettings(this.interfaces()),staticLeases:this.store.staticLeases(),...(!routingReady?{suspendTransit:true}:{})}):await this.networkStop();if(!result?.ok)throw Error();});
  await attempt('DPI bypass',async()=>{const result=plan?.previousZapretRunning?await this.zapretApply({settings:this.store.zapretSettings()}):await this.stopZapret();if(!result?.ok)throw Error();});
  if(failures.length)throw Error('Setup recovery failed: '+failures.join(', ')+'.');
 }

 async configurationReplaced(factory=false){this.state.clear();if(!factory)this.markComplete();this.onState(false);}
 close(){this.state.close();}
}
