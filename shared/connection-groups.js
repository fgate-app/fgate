export const connectionGroupLinks=group=>[...(group?.members || []),...(group?.kind==='region' && group.regionSettings?.fallbackId?[group.regionSettings.fallbackId]:[])];
export const connectionGroupRuntimeLinks=(group,{includeFallback=false}={})=>[...(group?.resolvedMembers ?? group?.members ?? []),...(includeFallback && group?.kind==='region' && group.regionSettings?.fallbackId?[group.regionSettings.fallbackId]:[])];
// Members stay as references in storage/UI; runtime expansion is deterministic
// and deduplicates gateways reached through more than one group.
export function connectionGroupContains(groups,groupId,memberId,{activeOnly=false}={}){
 const byId=new Map(groups.map(group=>[group.id,group])),seen=new Set(),pending=[groupId];
 while(pending.length){const id=pending.pop();if(activeOnly && byId.get(id)?.enabled===false)continue;if(id===memberId)return true;if(seen.has(id))continue;seen.add(id);for(const member of connectionGroupLinks(byId.get(id)))pending.push(member);}
 return false;
}
export function expandConnectionGroup(groups,groupId,{rejectCycles=false,includeFallback=false,preserveRegionalGroups=false}={}){
 const byId=new Map(groups.map(group=>[group.id,group])),active=new Set(),done=new Set(),leaves=new Set(),stack=[{id:groupId,exit:false}];
 while(stack.length){
  const {id,exit}=stack.pop(),group=byId.get(id);
  if(!group){leaves.add(id);continue;}
  if(group.enabled===false && !rejectCycles)continue;
  if(!rejectCycles && preserveRegionalGroups && group.kind==='region' && id!==groupId){leaves.add(id);continue;}
  if(exit){active.delete(id);done.add(id);continue;}
  if(active.has(id)){
   if(rejectCycles)throw Error('Gateway groups cannot contain cycles.');
   return [];
  }
  if(done.has(id))continue;
  active.add(id);stack.push({id,exit:true});
  // Validation follows saved references, including disabled groups and reserve.
  // Runtime follows computed membership and the caller's reserve policy.
  const members=rejectCycles?connectionGroupLinks(group):connectionGroupRuntimeLinks(group,{includeFallback});
  for(const member of [...members].reverse())stack.push({id:member,exit:false});
 }
 return [...leaves];
}
