export const AUTO_GROUP_ID='builtin-auto';
export const isAutoGroup=group=>group?.id===AUTO_GROUP_ID && !!group.builtin;
export function normalizeAutoSettings(value={}){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!['wakeDisabled','allowDirect'].includes(key)) || ['wakeDisabled','allowDirect'].some(key=>value[key]!==undefined && typeof value[key]!=='boolean'))throw Error('Invalid automatic gateway settings.');
 return {wakeDisabled:value.wakeDisabled ?? false,allowDirect:value.allowDirect ?? false};
}
export const localExit=profile=>['direct','zapret'].includes(profile.engine);
export function autoMembers(profiles,settings,{active=new Set(),directReady=true}={}){
 return profiles.filter(p=>(p.enabled!==false || active.has(p.id)) && (!localExit(p) || settings.allowDirect && directReady)).map(p=>p.id);
}
