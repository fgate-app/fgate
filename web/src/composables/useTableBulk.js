import {ref} from 'vue';
import {notify} from '../lib/toasts.js';
export function useTableBulk({selection,api,path,reload,askConfirm,t,onBusy=()=>{}}){
 const working=ref(false);
 async function perform(action,ids,endpoint){
  if(working.value)return;working.value=true;onBusy(true);
  try{const result=await api(endpoint,{method:'POST',body:JSON.stringify({action,ids})});selection.complete(result.succeeded || []);if(result.failed?.length)notify(t('tableSelection.partial',{count:result.failed.length})+'\n'+t(result.failed[0].error),'error');}
  catch(error){notify(t(error.message),'error');}
  finally{try{await reload();}catch(error){notify(t(error.message),'error');}working.value=false;onBusy(false);}
 }
 function action(value){
  if(working.value || !selection.actions.some(action=>action.value===value&&!action.disabled))return;
  const selected=[...selection.selected],ids=selected.map(row=>row.id),endpoint=typeof path==='function'?path():path;
  if(value==='delete' || value==='unpin')askConfirm(t(value==='unpin'?'tableSelection.unpinTitle':'tableSelection.deleteTitle'),t(value==='unpin'?'tableSelection.unpinMessage':'tableSelection.deleteMessage',{count:ids.length,names:selected.slice(0,5).map(row=>row.name || row.alias).join(', ')+(selected.length>5?'…':'')})+(selection.kind==='subscriptions'?' '+t('tableSelection.subscriptionDelete'):''),()=>perform(value,ids,endpoint));
  else return perform(value,ids,endpoint);
 }
 return {working,action};
}
