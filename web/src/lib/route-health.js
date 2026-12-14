import {AUTO_GROUP_ID} from '../../../shared/auto-group.js';
import {connectionGroupContains,expandConnectionGroup} from '../../../shared/connection-groups.js';
// Shared probe interpretation for the route marker and attention tooltips.
// Idle traffic and an unfinished/missing measurement do not establish failure.
export function profileHealth(profile,telemetry){
 if(!profile)return {state:'error',reason:'missing'};
 if(profile.enabled===false || profile.enabled===0)return {state:'error',reason:'gatewayDisabled'};
 if(!telemetry?.available)return {state:'unknown'};
 const metric=telemetry.profiles?.[profile.id];
 if(metric?.available===false || ['tor','lantern','geph'].some(engine=>['error','failed'].includes(metric?.[engine]?.state)))return {state:'error',reason:'connectionFailed'};
 if(['error','timeout','disabled'].includes(metric?.httpStatus))return {state:'error',reason:'probeFailed'};
 return {state:metric?.httpStatus==='ok'?'ok':'unknown'};
}
export function routeAssessment(id,profiles=[],groups=[],telemetry){
 if(id==='block')return {state:null};
 const byProfile=new Map(profiles.map(row=>[row.id,row])),profile=byProfile.get(id);
 if(profile)return profileHealth(profile,telemetry);
 const group=groups.find(row=>row.id===id);
 if(!group)return {state:'error',reason:'missing'};
 if(group.enabled===false || group.enabled===0)return {state:'error',reason:'groupDisabled'};
 let members;
 try{expandConnectionGroup(groups,id,{rejectCycles:true});members=expandConnectionGroup(groups,id,{includeFallback:true});}catch{return {state:'unknown',reason:'groupCycle'};}
 const automatic=connectionGroupContains(groups,id,AUTO_GROUP_ID,{activeOnly:true})?new Set(groups.find(row=>row.id===AUTO_GROUP_ID)?.resolvedMembers || []):new Set();
 const states=members.map(member=>{const p=byProfile.get(member);return profileHealth(p?.automaticActive && automatic.has(member)?{...p,enabled:true}:p,telemetry).state;}),details={members,states};
 const metric=telemetry?.groups?.[id];
 if(metric?.blocked)return {state:'error',reason:'groupUnavailable',...details};
 if(metric?.balanced)return {state:metric.httpStatus==='ok'?'ok':metric.httpStatus==='error'?'error':'unknown',...(metric.httpStatus==='error'?{reason:'selectedUnavailable'}:{}),...details};
 if(!members.length)return {state:'error',reason:'groupEmpty',...details};
 if(states.every(state=>state==='error'))return {state:'error',reason:'groupUnavailable',...details};
 const index=members.indexOf(telemetry?.available && metric?.selectedId),state=index>=0?states[index]:'unknown';
 return {state,...(state==='error'?{reason:'selectedUnavailable'}:{}),...details};
}
export const routeHealth=(...args)=>routeAssessment(...args).state;
