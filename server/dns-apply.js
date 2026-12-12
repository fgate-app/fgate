import {validateDnsSettings} from './dns-resolvers.js';
import {dnsErrorDetails} from '../shared/dns-errors.js';

export function dnsRuntimeStatus(supervisor,filter){
 return {engine:supervisor?supervisor.status():{state:'unavailable'},filter:filter?filter.status():{state:'unavailable'}};
}

// The API queues this action with routing/network writes. Read retry settings
// inside that queue, after a preceding save has completed.
export async function applyDnsSettings(store,{supervisor,filter,save=false,input}={}){
 store.routeGroups?.(); // Missing saved lists must not be bypassed by a manual DNS restart.
 const settings=save?validateDnsSettings(input):store.dnsSettings();
 const available=supervisor && supervisor.status().state!=='unavailable';
 if(!available && !save)return {status:503,data:{error:'The mihomo engine is not installed.',engine:supervisor?supervisor.status():{state:'unavailable'}}};
 if(available){
  const applied=await supervisor.apply(settings);
  if(!applied.ok)return {status:502,data:{error:'Failed to apply settings: '+applied.error,...dnsErrorDetails(applied),...dnsRuntimeStatus(supervisor,filter)}};
 }
 const saved=save?store.updateDnsSettings(settings):null;
 if(filter && filter.status().state!=='unavailable')await filter.ensure();
 return {status:200,data:{...(save?{settings:saved}:{}),...dnsRuntimeStatus(supervisor,filter)}};
}
