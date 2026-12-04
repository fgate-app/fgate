import {AUTO_GROUP_ID} from '../../../shared/auto-group.js';
import {connectionGroupContains,expandConnectionGroup} from '../../../shared/connection-groups.js';
// Use active probe evidence; idle traffic is not a failure.
export function routeHealth(id,profiles=[],groups=[],telemetry){
 if(id==='block')return null;
 const profile=profiles.find(row=>row.id===id);
 if(profile){
  if(profile.enabled===false)return 'error';
  if(!telemetry?.available)return 'unknown';
  const metric=telemetry.profiles?.[id];
  if(metric?.available===false || ['error','timeout','disabled'].includes(metric?.httpStatus))return 'error';
  return metric?.httpStatus==='ok'?'ok':'unknown';
 }
 if(!groups.some(row=>row.id===id) || groups.find(row=>row.id===id)?.enabled===false)return 'error';
 let members;
 try{expandConnectionGroup(groups,id,{rejectCycles:true});members=expandConnectionGroup(groups,id,{includeFallback:true});}catch{return 'unknown';}
 if(telemetry?.groups?.[id]?.blocked)return 'error';
 if(telemetry?.groups?.[id]?.balanced)return telemetry.groups[id].httpStatus==='ok'?'ok':telemetry.groups[id].httpStatus==='error'?'error':'unknown';
 const effective=connectionGroupContains(groups,id,AUTO_GROUP_ID,{activeOnly:true})?profiles.map(p=>p.automaticActive && groups.find(row=>row.id===AUTO_GROUP_ID)?.resolvedMembers?.includes(p.id)?{...p,enabled:true}:p):profiles;
 const states=members.map(member=>routeHealth(member,effective,[],telemetry));
 if(!members.length || states.every(state=>state==='error'))return 'error';
 const selected=telemetry?.available && telemetry.groups?.[id]?.selectedId,index=members.indexOf(selected);
 return index>=0?states[index]:'unknown';
}
