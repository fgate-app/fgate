import {isAutoGroup,autoMembers} from '../shared/auto-group.js';
import {isRegionalGroup,regionalMembers} from '../shared/geography.js';
import {gatewayChainAvailable} from '../shared/gateway-wrap.js';
import {gatewayFingerprint} from './gateway-location.js';

// Resolve all geographic groups from one shared cache read per enabled gateway.
// A location measured for an older configuration must not authorize a new one.
export function resolveGatewayGroups(store,supervisor,{configs}={}){
 const groups=store.connectionGroups(),profiles=store.profiles(),locations=new Map();
 if(groups.some(g=>isRegionalGroup(g) && g.enabled!==false)){
  configs ||= store.db.prepare('SELECT c.profile_id,c.engine,c.config,p.dpi_bypass AS dpiBypass FROM profile_configs c JOIN profiles p ON p.id=c.profile_id').all();
  for(const row of configs)if(row.engine==='geph' && profiles.some(p=>p.id===row.profile_id && p.enabled!==false))row.secret=store.gephKey(row.profile_id);
  for(const profile of profiles){
   if(!gatewayChainAvailable(profiles,profile.id) || ['direct','zapret'].includes(profile.engine))continue;
   if(supervisor?.locationEndpoints && supervisor.locationEndpoints.get(profile.id)?.key!==gatewayFingerprint(profiles,configs,profile.id))continue;
   locations.set(profile.id,supervisor?.gatewayLocations?.get(profile));
  }
 }
 return groups.map(group=>{
  if(isAutoGroup(group))return {...group,resolvedMembers:group.enabled?autoMembers(profiles,group.autoSettings,{active:new Set(supervisor?.autoCandidateId?[supervisor.autoCandidateId]:[]),directReady:!group.autoSettings.wakeDisabled || supervisor?.autoDirectReady===true}):[]};
  if(isRegionalGroup(group)){const fallback=groups.find(g=>g.id===group.regionSettings.fallbackId) || profiles.find(p=>p.id===group.regionSettings.fallbackId);return {...group,fallbackAvailable:!!fallback && fallback.enabled!==false && (!profiles.includes(fallback) || gatewayChainAvailable(profiles,fallback.id)),resolvedMembers:group.enabled?regionalMembers(profiles,group.regionSettings,locations):[]};}
  return group;
 });
}
