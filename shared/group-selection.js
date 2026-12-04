import {expandConnectionGroup} from './connection-groups.js';
import {autoMembers,isAutoGroup} from './auto-group.js';
export const groupSelectionModes=['url-test','fallback','select','load-balance'];
export const groupBalanceStrategies=['round-robin','consistent-hashing','sticky-sessions'];
export function normalizeGroupSelection(value={}){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!['mode','strategy','selectedId'].includes(key)))throw Error('Invalid gateway group selection settings.');
 const {mode='url-test',strategy='consistent-hashing',selectedId=null}=value;
 if(!groupSelectionModes.includes(mode) || !groupBalanceStrategies.includes(strategy) || selectedId!==null && (typeof selectedId!=='string' || !selectedId || selectedId.length>128))throw Error('Invalid gateway group selection settings.');
 return {mode,strategy,selectedId:mode==='select'?selectedId:null};
}
// Corrupt legacy optional settings must not prevent the groups page from loading.
export function readGroupSelection(value){try{return normalizeGroupSelection(typeof value==='string'?JSON.parse(value):value ?? {});}catch{return normalizeGroupSelection();}}

// Validate saved references independently of current network availability.
// The generator still applies enabled state and measured regional membership.
export function validateGroupSelection(group,groups,profiles){
 const selection=normalizeGroupSelection(group.selection),id=selection.selectedId;
 if(!id)return selection;
 const profile=profiles.find(row=>row.id===id);
 if(isAutoGroup(group) || group.kind==='region'){
  if(!profile)throw Error('Selected gateway is not a group member.');
  return selection;
 }
 if(!profile && !groups.some(row=>row.id===id))throw Error('Selected gateway is not a group member.');
 const saved=groups.filter(row=>row.id!==group.id).concat(group).map(row=>({...row,enabled:true,...(isAutoGroup(row)?{resolvedMembers:autoMembers(profiles.map(profile=>({...profile,enabled:true})),{allowDirect:true})}:{})}));
 if(!expandConnectionGroup(saved,group.id,{preserveRegionalGroups:true,preserveSelectionGroups:true,preserveGroupId:id}).includes(id))throw Error('Selected gateway is not a group member.');
 return selection;
}
