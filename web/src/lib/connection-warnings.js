import {profileHealth,routeAssessment} from './route-health.js';
import {connectionGroupLinks,connectionGroupRuntimeLinks} from '../../../shared/connection-groups.js';
export const warningEnabled=row=>row?.enabled!==false && row?.enabled!==0;
const disabled=row=>!warningEnabled(row);
const warning=(code,params={})=>({code,params});
// Probe evidence only. Zero throughput, a pending check and absent telemetry are not failures.
function gatewayWarningFromIndex(profile,byId,telemetry){
 if(!profile)return warning('missing');
 const seen=new Set(),states=[];let current=profile;
 while(current){
  if(seen.has(current.id))return warning('wrapCycle');
  seen.add(current.id);
  const health=profileHealth(current.automaticActive?{...current,enabled:true}:current,telemetry);
  if(health.reason==='gatewayDisabled')return warning(states.length?'wrapUnavailable':health.reason);
  states.push(health);
  if(!current.gatewayId)break;
  current=byId.get(current.gatewayId);if(!current)return warning('wrapUnavailable');
 }
 if(states.slice(1).some(state=>state.state==='error'))return warning('wrapUnavailable');
 return states[0].reason?warning(states[0].reason):null;
}
export const gatewayWarning=(profile,profiles=[],telemetry)=>gatewayWarningFromIndex(profile,new Map(profiles.map(p=>[p.id,p])),telemetry);
export function groupWarnings(group,profiles=[],groups=[],telemetry,{routes}={}){
 if(!group)return [warning('missing')];
 if(disabled(group))return [];
 const assessment=routeAssessment(group.id,profiles,groups,telemetry),result=assessment.reason?[warning(assessment.reason)]:[];
 const metric=telemetry?.available?telemetry.groups?.[group.id]:null;
 if(metric?.controlCheck?.state==='error')result.push(warning('groupControlFailed'));
 if(metric?.fallbackActive)result.push(warning('reserveActive'));
 if(!result.length && assessment.states?.some(state=>state==='error'))result.push(warning('someMembersUnavailable'));
 if(routes && ![...(routes.groups || []),...(routes.devices || [])].some(rule=>!disabled(rule) && (rule.routeId ?? rule.route_id)===group.id) && !groups.some(parent=>parent.id!==group.id && connectionGroupLinks(parent).includes(group.id)))result.push(warning('unusedGroup'));
 return result;
}
export function routeWarning(id,profiles=[],groups=[],telemetry,assessment=routeAssessment(id,profiles,groups,telemetry)){
 if(id==='block')return null;
 const p=profiles.find(row=>row.id===id);
 if(p){if(disabled(p))return warning('gatewayDisabled');return gatewayWarning(p,profiles,telemetry);}
 return assessment.reason?warning(assessment.reason):null;
}
export function gatewayWarnings(profiles=[],groups=[],routes,telemetry){
 const used=new Set(),byId=new Map(profiles.map(p=>[p.id,p]));
 for(const group of groups)for(const id of [...connectionGroupLinks(group),...connectionGroupRuntimeLinks(group,{includeFallback:true})])used.add(id);
 for(const p of profiles)if(!disabled(p) || p.automaticActive)if(p.gatewayId)used.add(p.gatewayId);
 if(routes)for(const rule of [...(routes.groups || []),...(routes.devices || [])])if(!disabled(rule))used.add(rule.routeId ?? rule.route_id);
 return new Map(profiles.map(p=>{if(disabled(p))return [p.id,[]];const issue=gatewayWarningFromIndex(p,byId,telemetry),notices=issue?[issue]:[];
  // Direct is the implicit final route; wait for usage data before diagnosing unused gateways.
  if(p.subscriptionMissing)notices.push(warning('gatewayMissingFromSubscription'));
  if(routes && p.engine!=='direct' && !used.has(p.id))notices.push(warning('unused'));
  return [p.id,notices];}));
}
export function subscriptionWarnings(row,profiles=[],telemetry){
 if(disabled(row))return [];
 const notices=[];
 if(row.error)notices.push(warning('subscriptionUpdateFailed'));
 if(row.missing>0)notices.push(warning('subscriptionMissing',{count:row.missing}));
 if((row.configCount ?? row.count)===0)notices.push(warning('subscriptionEmpty'));
 const members=profiles.filter(p=>p.subscriptionId===row.id),active=members.filter(p=>!disabled(p) || p.automaticActive);
 if(members.length && !active.length)notices.push(warning('subscriptionDisabled'));
 else if(active.length && telemetry?.available){const byId=new Map(profiles.map(p=>[p.id,p])),failed=active.filter(p=>gatewayWarningFromIndex(p,byId,telemetry));if(failed.length===active.length)notices.push(warning('subscriptionUnavailable'));else if(failed.length)notices.push(warning('subscriptionPartial',{count:failed.length}));}
 // Paused automatic updates are an intentional scheduling preference, not a failed connection.
 return notices;
}
