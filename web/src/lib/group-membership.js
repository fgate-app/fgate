import {groupMembershipKey} from '../../../shared/connection-groups.js';
// Reuse the authoritative membership included in the existing telemetry poll.
// A snapshot from before a group edit must not overwrite the edited policy.
export function mergeGroupMembership(groups=[],telemetry){
 if(!telemetry?.available)return groups;
 let changed=false;
 const next=groups.map(group=>{
  const snapshot=telemetry.groups?.[group.id];
  if(!Array.isArray(snapshot?.resolvedMembers) || snapshot.membershipKey!==groupMembershipKey(group))return group;
  const fallback=typeof snapshot.fallbackAvailable==='boolean'?snapshot.fallbackAvailable:group.fallbackAvailable;
  if(JSON.stringify(group.resolvedMembers || [])===JSON.stringify(snapshot.resolvedMembers) && fallback===group.fallbackAvailable)return group;
  changed=true;return {...group,resolvedMembers:[...snapshot.resolvedMembers],...(fallback!==undefined?{fallbackAvailable:fallback}:{})};
 });
 return changed?next:groups;
}
