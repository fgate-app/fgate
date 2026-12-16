import {validateDnsSettings} from './dns-resolvers.js';
import {dnsErrorDetails} from '../shared/dns-errors.js';

export function dnsRuntimeStatus(supervisor,filter){
 return {engine:supervisor?supervisor.status():{state:'unavailable'},filter:filter?filter.status():{state:'unavailable'}};
}

// The caller serializes DNS, routing and network writes. Persist only after
// both DNS stages are ready; an unsuccessful filter must not commit a new DNS.
export async function applyDnsSettings(store,{supervisor,filter,save=false,input}={}){
 store.routeGroups?.();
 const previous=store.dnsSettings(),settings=save?validateDnsSettings(input):previous;
 const available=supervisor && supervisor.status().state!=='unavailable';
 if(!available && !save)return {status:503,data:{error:'The mihomo engine is not installed.',engine:supervisor?supervisor.status():{state:'unavailable'}}};
 if(available){
  const applied=await supervisor.apply(settings);
  if(!applied.ok)return {status:502,data:{error:'Failed to apply settings: '+applied.error,...dnsErrorDetails(applied),...dnsRuntimeStatus(supervisor,filter)}};
 }
 let code='DNS_FILTER_UNAVAILABLE';
 try{
  if(filter && filter.status().state!=='unavailable'){
   const result=await filter.ensure();
   if(result?.ok===false)throw Error('DNS filter readiness failed.');
  }
  code='DNS_SETTINGS_SAVE_FAILED';
  const saved=save?store.updateDnsSettings(settings):null;
  return {status:200,data:{...(save?{settings:saved}:{}),...dnsRuntimeStatus(supervisor,filter)}};
 }catch{
  let engineRecovered=true;
  if(save && available && JSON.stringify(previous)!==JSON.stringify(settings)){
   try{engineRecovered=(await supervisor.apply(previous))?.ok===true;}catch{engineRecovered=false;}
  }
  return {status:502,data:{code:engineRecovered?code:'DNS_RECOVERY_FAILED',error:engineRecovered?(code==='DNS_FILTER_UNAVAILABLE'?'The DNS service could not be started.':'The DNS settings could not be saved.'):'The previous DNS configuration could not be restored.',recovery:{engine:engineRecovered},...dnsRuntimeStatus(supervisor,filter)}};
 }
}
