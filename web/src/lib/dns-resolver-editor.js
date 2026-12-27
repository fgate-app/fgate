// Only the edited list is optimistic. Form options can stay unsaved while a
// request is pending, and a navigation reload must not be rolled back by it.
export async function editDnsResolverList(getSettings,request,list,change){
 const settings=getSettings();if(!settings)return null;
 const previous=settings[list],entries=change(previous.map(entry=>typeof entry==='string'?entry:{...entry}));
 if(JSON.stringify(entries)===JSON.stringify(previous))return null;
 settings[list]=entries;const optimistic=settings[list];
 try{
  const data=await request('dns/resolvers',{method:'PUT',body:JSON.stringify({list,entries})});
  const current=getSettings();if(current)current[list]=data.settings[list];
  return data;
 }catch(error){
  const current=getSettings();if(current?.[list]===optimistic)current[list]=previous;
  throw error;
 }
}
