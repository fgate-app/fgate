import {normalizeXrayProfile} from './xray-profile.js';
import {tlsRecordMask,supportsTlsRecordRuntime} from '../shared/xray-tls-records.js';
import {fingerprintSupport} from './tls-fingerprints.js';
import {probeIsolatedTlsClient,compareTlsVariants,TlsComparisonActions} from './tls-comparison.js';
export function recordSupport(snapshot){
 try{
  const out=normalizeXrayProfile(snapshot.config.config).outbounds[0],stream=out.streamSettings;
  if(stream.finalmask)return 'record-already-enabled';
  const reason=fingerprintSupport(snapshot);if(reason)return reason;
  if(stream.network!=='tcp' || stream.security!=='tls' || out.settings.vnext[0].users[0].flow || out.settings.vnext[0].users[0].encryption!=='none' || out.mux?.enabled || stream.tcpSettings?.header && stream.tcpSettings.header.type!=='none')return 'unsupported-record-transport';
  return null;
 }catch{return 'unsupported-record-transport';}
}
export function recordConfig(snapshot,value){
 const root=normalizeXrayProfile(snapshot.config.config),stream=root.outbounds[0].streamSettings;
 if(value===undefined)delete stream.finalmask;else if(value==='two-records')stream.finalmask=tlsRecordMask();else throw Error('Select the confirmed two-record TLS profile.');
 return {...snapshot.config,config:JSON.stringify(normalizeXrayProfile(root))};
}
export function probeTlsRecords(options){return probeIsolatedTlsClient({...options,row:recordConfig(options.snapshot,options.value)});}
export function compareTlsRecords(options){return compareTlsVariants({...options,support:recordSupport,engineSupported:supportsTlsRecordRuntime,maxRequests:6,plan:()=>[
 {id:'original-before',label:'Original TLS records'},
 {id:'two-records',label:'ClientHello in two TLS records',value:'two-records',recommend:true,metadata:{recordProfile:'tls-two-records',maxRecords:2,firstRecordBytes:100,delayMs:0}},
 {id:'original-after',label:'Original TLS records after comparison'}
 ],probe:options.probe || probeTlsRecords});}
export class RecordActions extends TlsComparisonActions{
 constructor(options={}){super({...options,readOriginal:()=>undefined,staleMessage:'The TLS record result is stale. Run diagnostics again.',selectionMessage:'Select the confirmed two-record TLS profile.'});}
}

export function recordsEnabled(snapshot){try{return !!normalizeXrayProfile(snapshot.config.config).outbounds[0].streamSettings.finalmask;}catch{return false;}}
