import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {randomUUID,createHash} from 'node:crypto';
import {normalizeXrayProfile} from './xray-profile.js';
import {XraySupervisor} from './xray.js';
import {strategyRequest} from './proxy-strategies.js';
import {diagnosticVersion} from './diagnostic-metadata.js';
import {httpHealthUrls} from './http-health.js';
const cancelled=()=>Object.assign(Error('Diagnostic cancelled.'),{code:'ABORTED'});
export const tlsFingerprintKey=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function fingerprintSupport(snapshot){
 if(snapshot?.config?.engine!=='xray')return 'unsupported-fingerprint-engine';
 try{
  const stream=normalizeXrayProfile(snapshot.config.config).outbounds[0].streamSettings;
  if(stream.network!=='tcp' || !['tls','reality'].includes(stream.security))return 'unsupported-fingerprint-transport';
  const raw=typeof snapshot.config.config==='string'?JSON.parse(snapshot.config.config):snapshot.config.config,key=stream.security==='tls'?'tlsSettings':'realitySettings';
  if(!isDeepStrictEqual(raw.outbounds[0].streamSettings[key],stream[key]))return 'unsupported-fingerprint-settings';
  return null;
 }catch{return 'unsupported-fingerprint-transport';}
}
export function fingerprintConfig(snapshot,value){
 const config=normalizeXrayProfile(snapshot.config.config),stream=config.outbounds[0].streamSettings,key=stream.security==='reality'?'realitySettings':'tlsSettings';
 stream[key]??={};if(value===undefined)delete stream[key].fingerprint;else stream[key].fingerprint=value;
 return {...snapshot.config,config:JSON.stringify(config)};
}
export function originalFingerprint(snapshot){const stream=normalizeXrayProfile(snapshot.config.config).outbounds[0].streamSettings;return stream[stream.security==='reality'?'realitySettings':'tlsSettings']?.fingerprint;}
export async function probeTlsFingerprint({snapshot,value,binary,wrapEndpoint,signal,resolve,workDir=tmpdir(),request=strategyRequest,create=options=>new XraySupervisor(options),target=httpHealthUrls[0]}){
 const folder=await mkdtemp(join(workDir,'fg-tls-fingerprint-'));let client,prepared;
 try{
  if(signal?.aborted)throw cancelled();
  client=create({binary,stateDir:folder,...(resolve?{resolve}:{})});const id='fingerprint-'+randomUUID();
  prepared=await client.prepare([{...fingerprintConfig(snapshot,value),profile_id:id,...(wrapEndpoint?{wrapEndpoint}: {})}],{signal});
  if(signal?.aborted)throw cancelled();
  const result=await request(prepared.bridges[id].port,target,{signal});
  return {state:result.state==='ok' && result.httpStatus>=200 && result.httpStatus<300?'ok':result.state==='failed' || result.state==='ok'?'failed':'unavailable',reason:result.reason || null,httpStatus:result.httpStatus ?? null};
 }catch(error){if(signal?.aborted || error.code==='ABORTED')throw cancelled();return {state:'unavailable',reason:'fingerprint-client-unavailable'};}
 finally{try{await prepared?.rollback();}finally{try{await client?.stop();}finally{await rm(folder,{recursive:true,force:true});}}}
}
export async function compareTlsFingerprints({snapshot,binary,wrapEndpoint,wrapped=false,runtimeAvailable=true,resolve,signal,isCurrent=()=>true,onProgress=()=>{},probe=probeTlsFingerprint,version=diagnosticVersion,budgetMs=120000}){
 const reason=fingerprintSupport(snapshot) || (!runtimeAvailable?'fingerprint-runtime-unavailable':null) || (wrapped && !wrapEndpoint?'fingerprint-wrapper-unavailable':null);
 const report={state:'completed',outcome:'unavailable',results:[],recommendations:[],limits:{budgetSeconds:budgetMs/1000,repeats:2,maxRequests:8,target:httpHealthUrls[0],attemptSeconds:8}};
 if(reason)return {...report,reason};
 const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal,timer=setTimeout(()=>controller.abort(),budgetMs);timer.unref?.();
 try{
  const original=originalFingerprint(snapshot),variants=[{id:'original-before',label:'Original TLS fingerprint',value:original},...['chrome','firefox'].filter(value=>value!==(({hellochrome_auto:'chrome',hellofirefox_auto:'firefox'})[String(original || 'chrome').toLowerCase()] || String(original || 'chrome').toLowerCase())).map(value=>({id:value,label:value==='chrome'?'Chrome TLS fingerprint':'Firefox TLS fingerprint',value})),{id:'original-after',label:'Original TLS fingerprint after comparison',value:original}];
  report.engine={id:'xray',...await version('xray',binary)};
  report.state='running';report.results=variants.map(({id,label,value})=>({id,label,fingerprint:['chrome','firefox','safari','ios','android','edge','360','qq','random','randomized','unsafe'].includes(value)?value:value===undefined?'default':'custom',state:'pending',attempts:[]}));
  for(const [index,variant] of variants.entries()){
   if(signal?.aborted)throw cancelled();
   if(!isCurrent()){report.reason='configuration-changed';break;}
   if(combined.aborted){report.reason='budget-exhausted';break;}
   const row=report.results[index];
   if(index>0 && variant.id!=='original-after' && report.results[0].state!=='failed'){row.state='unavailable';row.reason=report.results[0].state==='ok' || report.results[0].state==='partial'?'baseline-working':'baseline-inconclusive';continue;}
   row.state='running';onProgress(structuredClone(report));
   for(let repeat=1;repeat<=2;repeat++){
    if(signal?.aborted)throw cancelled();
    if(combined.aborted || !isCurrent())break;
    const order=report.results.reduce((n,r)=>n+r.attempts.length,0)+1,started=Date.now();
    try{row.attempts.push({...await probe({snapshot,value:variant.value,binary,wrapEndpoint,resolve,signal:combined}),repeat,order,durationMs:Date.now()-started});}
    catch{if(signal?.aborted)throw cancelled();row.attempts.push({repeat,order,durationMs:Date.now()-started,state:'unavailable',reason:combined.aborted?'budget-exhausted':'fingerprint-client-unavailable'});}
   }
   row.state=row.attempts.length===2 && row.attempts.every(r=>r.state==='ok')?'ok':row.attempts.some(r=>r.state==='ok')?'partial':row.attempts.length===2 && row.attempts.every(r=>r.state==='failed')?'failed':'unavailable';
   onProgress(structuredClone(report));
  }
  if(!isCurrent())report.reason='configuration-changed';else if(controller.signal.aborted)report.reason='budget-exhausted';
  if(!report.reason && report.results[0].state==='failed' && report.results.at(-1).state==='failed')report.recommendations=report.results.filter(row=>['chrome','firefox'].includes(row.id) && row.state==='ok').map(row=>row.id);
  for(const row of report.results)if(report.reason || ['pending','running'].includes(row.state)){row.state='unavailable';row.reason=report.reason || 'not-run';}
  report.state='completed';report.outcome=report.reason?'unavailable':report.recommendations.length?'ok':report.results[0].state==='ok' || report.results[0].state==='partial'?'partial':report.results.every(row=>row.state==='failed')?'failed':'unavailable';
  onProgress(structuredClone(report));return report;
 }finally{clearTimeout(timer);}
}

// Private, bounded action records: configs and authorizations never enter a report.
export class FingerprintActions{
 constructor({now=Date.now}={}){this.now=now;this.records=new Map();}
 remember(id,snapshot,key,recommendations){
  for(const [token,row] of this.records)if(row.expires<this.now())this.records.delete(token);
  if(this.records.size>=16)this.records.delete(this.records.keys().next().value);
  const token=randomUUID();this.records.set(token,{id,key,original:originalFingerprint(snapshot),recommendations:[...recommendations],expires:this.now()+30*60000,applied:false});return token;
 }
 async change(id,token,value,{key,write}){
  const row=this.records.get(token);
  if(!row || row.id!==id || row.expires<this.now() || row.key!==key())throw Error('The fingerprint result is stale. Run diagnostics again.');
  const restore=value==='restore';if(restore?!row.applied:row.applied || !row.recommendations.includes(value))throw Error('Select a confirmed TLS fingerprint.');
  const written=await write(restore?row.original:value);row.key=typeof written==='string'?written:key();row.applied=!restore;return {ok:true,applied:row.applied};
 }
}
