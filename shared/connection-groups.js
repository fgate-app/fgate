export const connectionGroupLinks=group=>[...(group?.members || []),...(group?.selection?.mode==='select' && group.selection.selectedId?[group.selection.selectedId]:[]),...(group?.kind==='region' && group.regionSettings?.fallbackId?[group.regionSettings.fallbackId]:[])];
export const connectionGroupRuntimeLinks=(group,{includeFallback=false}={})=>[...(group?.resolvedMembers ?? group?.members ?? []),...(includeFallback && group?.kind==='region' && group.regionSettings?.fallbackId?[group.regionSettings.fallbackId]:[])];
// Members stay as references in storage/UI; runtime expansion is deterministic
// and deduplicates gateways reached through more than one group.
export function connectionGroupContains(groups,groupId,memberId,{activeOnly=false}={}){
 const byId=new Map(groups.map(group=>[group.id,group])),seen=new Set(),pending=[groupId];
 while(pending.length){const id=pending.pop();if(activeOnly && byId.get(id)?.enabled===false)continue;if(id===memberId)return true;if(seen.has(id))continue;seen.add(id);for(const member of connectionGroupLinks(byId.get(id)))pending.push(member);}
 return false;
}
export function expandConnectionGroup(groups,groupId,{rejectCycles=false,includeFallback=false,preserveRegionalGroups=false,preserveSelectionGroups=false,preserveGroupId=null}={}){
 const byId=new Map(groups.map(group=>[group.id,group])),active=new Set(),done=new Set(),leaves=new Set(),stack=[{id:groupId,exit:false}];
 while(stack.length){
  const {id,exit}=stack.pop(),group=byId.get(id);
  if(!group){leaves.add(id);continue;}
  if(group.enabled===false && !rejectCycles)continue;
  if(!rejectCycles && (id===preserveGroupId || preserveRegionalGroups && group.kind==='region' || preserveSelectionGroups && group.selection?.mode && group.selection.mode!=='url-test') && id!==groupId){leaves.add(id);continue;}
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
// A preserved child made entirely of local exits remains a reserve in its parent.
export function connectionGroupLocalExit(groups,profiles,id){
 const profile=profiles.find(p=>p.id===id);if(profile)return ['direct','zapret'].includes(profile.engine)?profile.engine:null;
 if(groups.find(g=>g.id===id)?.kind==='region')return null;
 const members=expandConnectionGroup(groups,id),engines=members.map(member=>profiles.find(p=>p.id===member)?.engine);
 return engines.length && engines.every(engine=>['direct','zapret'].includes(engine))?(engines.includes('zapret')?'zapret':'direct'):null;
}

// Policy identity for read-only membership snapshots; runtime members are deliberately excluded.
export const groupMembershipKey=group=>JSON.stringify([group.kind || 'manual',group.enabled!==false,group.members || [],group.autoSettings || null,group.regionSettings || null]);
