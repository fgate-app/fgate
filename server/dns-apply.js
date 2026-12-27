import {validateDnsSettings,ValidationError} from './dns-resolvers.js';
import {dnsErrorDetails} from '../shared/dns-errors.js';
const resolverLists=new Set(['nameservers','fallback','defaultNameservers','proxyServerNameservers']);

export function dnsRuntimeStatus(supervisor,filter){
 return {engine:supervisor?supervisor.status():{state:'unavailable'},filter:filter?filter.status():{state:'unavailable'}};
}

export function dnsResolverListSettings(settings,input){
 if(!input || typeof input!=='object' || Array.isArray(input) || !resolverLists.has(input.list) || !Array.isArray(input.entries) || Object.keys(input).some(key=>!['list','entries'].includes(key)))throw new ValidationError('Specify a supported DNS resolver list and its entries.');
 return validateDnsSettings({...settings,[input.list]:input.entries});
}

// The caller serializes DNS, routing and network writes. Persist only after
// both DNS stages are ready; an unsuccessful filter must not commit a new DNS.
export async function applyDnsSettings(store,{supervisor,filter,save=false,input,resolverList,preserveStopped=false}={}){
 const previous=store.dnsSettings(),listUpdate=save && resolverList!==undefined;
 const settings=save?(listUpdate?dnsResolverListSettings(previous,resolverList):validateDnsSettings(input)):previous;
 // A repeated list save is not an explicit request to repair/start services.
 if(listUpdate && JSON.stringify(previous)===JSON.stringify(settings))return {status:200,data:{settings:previous,...dnsRuntimeStatus(supervisor,filter)}};
 store.routeGroups?.();
 const engineState=supervisor?.status().state || 'unavailable';
 const available=engineState!=='unavailable';
 const applyEngine=available && (!preserveStopped || engineState!=='stopped');
 if(!available && !save)return {status:503,data:{error:'The mihomo engine is not installed.',engine:supervisor?supervisor.status():{state:'unavailable'}}};
 if(applyEngine){
  const applied=await supervisor.apply(settings);
  if(!applied.ok)return {status:502,data:{error:'Failed to apply settings: '+applied.error,...dnsErrorDetails(applied),...dnsRuntimeStatus(supervisor,filter)}};
 }
 let code='DNS_FILTER_UNAVAILABLE';
 try{
  const filterState=filter?.status().state || 'unavailable';
  if(filterState!=='unavailable' && (!preserveStopped || filterState!=='stopped')){
   const result=await filter.ensure();
   if(result?.ok===false)throw Error('DNS filter readiness failed.');
  }
  code='DNS_SETTINGS_SAVE_FAILED';
  const saved=save?store.updateDnsSettings(settings):null;
  return {status:200,data:{...(save?{settings:saved}:{}),...dnsRuntimeStatus(supervisor,filter)}};
 }catch{
  let engineRecovered=true;
  if(save && applyEngine && JSON.stringify(previous)!==JSON.stringify(settings)){
   try{engineRecovered=(await supervisor.apply(previous))?.ok===true;}catch{engineRecovered=false;}
  }
  return {status:502,data:{code:engineRecovered?code:'DNS_RECOVERY_FAILED',error:engineRecovered?(code==='DNS_FILTER_UNAVAILABLE'?'The DNS service could not be started.':'The DNS settings could not be saved.'):'The previous DNS configuration could not be restored.',recovery:{engine:engineRecovered},...dnsRuntimeStatus(supervisor,filter)}};
 }
}
