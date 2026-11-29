import {expandConnectionGroup} from '../../../shared/connection-groups.js';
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
 if(!groups.some(row=>row.id===id))return 'error';
 let members;
 try{members=expandConnectionGroup(groups,id,{rejectCycles:true});}catch{return 'unknown';}
 const states=members.map(member=>routeHealth(member,profiles,[],telemetry));
 if(!members.length || states.every(state=>state==='error'))return 'error';
 const selected=telemetry?.available && telemetry.groups?.[id]?.selectedId,index=members.indexOf(selected);
 return index>=0?states[index]:'unknown';
}
