import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {normalizeXrayProfile} from './xray-profile.js';
import {probeIsolatedTlsClient,compareTlsVariants,TlsComparisonActions} from './tls-comparison.js';
export const tlsFingerprintKey=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function fingerprintSupport(snapshot){
 if(snapshot?.config?.engine!=='xray')return 'unsupported-fingerprint-engine';
 try{
  const stream=normalizeXrayProfile(snapshot.config.config).outbounds[0].streamSettings;
  if(stream.finalmask)return 'fingerprint-combination-unsupported';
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
export function probeTlsFingerprint(options){return probeIsolatedTlsClient({...options,row:fingerprintConfig(options.snapshot,options.value)});}
export function fingerprintPlan(snapshot){
 const original=originalFingerprint(snapshot),effective=({hellochrome_auto:'chrome',hellofirefox_auto:'firefox'})[String(original || 'chrome').toLowerCase()] || String(original || 'chrome').toLowerCase();
 return [{id:'original-before',label:'Original TLS fingerprint',value:original},...['chrome','firefox'].filter(value=>value!==effective).map(value=>({id:value,label:value==='chrome'?'Chrome TLS fingerprint':'Firefox TLS fingerprint',value,recommend:true})),{id:'original-after',label:'Original TLS fingerprint after comparison',value:original}].map(row=>({...row,metadata:{fingerprint:['chrome','firefox','safari','ios','android','edge','360','qq','random','randomized','unsafe'].includes(row.value)?row.value:row.value===undefined?'default':'custom'}}));
}
export function compareTlsFingerprints(options){return compareTlsVariants({...options,support:fingerprintSupport,plan:fingerprintPlan,probe:options.probe || probeTlsFingerprint});}
export class FingerprintActions extends TlsComparisonActions{
 constructor(options={}){super({...options,readOriginal:originalFingerprint});}
}
