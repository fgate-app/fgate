import {computed,reactive,ref,watch} from 'vue';
import {bulkCapabilities} from '../../../shared/table-bulk.js';
export function useTableSelection(rows,kind){
 const active=ref(false),ids=ref(new Set());
 const capabilities=row=>bulkCapabilities(kind,row);
 const eligible=computed(()=>new Set(rows.value.filter(row=>capabilities(row).length).map(row=>row.id)));
 const selected=computed(()=>rows.value.filter(row=>ids.value.has(row.id)));
 function clear(){ids.value=new Set();}
 function toggle(){active.value=!active.value;if(!active.value)clear();}
 function set(row,value){if(!active.value || !eligible.value.has(row.id))return;const next=new Set(ids.value);if(value)next.add(row.id);else next.delete(row.id);ids.value=next;}
 function all(value){ids.value=value?new Set(eligible.value):new Set();}
 function prune(){if(!ids.value.size)return;const next=new Set([...ids.value].filter(id=>eligible.value.has(id)));if(next.size!==ids.value.size)ids.value=next;}
 watch(eligible,prune,{flush:'sync'});
 const actions=computed(()=>(kind==='clients'?['unpin']:['enable','disable','delete',...(['profiles','subscriptions'].includes(kind)?['refresh']:[])]).map(value=>({value,disabled:!selected.value.length || selected.value.some(row=>!capabilities(row).includes(value)) || value==='enable' && selected.value.every(row=>row.enabled!==false) || value==='disable' && selected.value.every(row=>row.enabled===false)})));
 function complete(succeeded){const next=new Set(ids.value);for(const id of succeeded)next.delete(id);ids.value=next;}
 return reactive({active,ids,selected,actions,total:computed(()=>rows.value.length),all:computed(()=>eligible.value.size>0 && ids.value.size===eligible.value.size),mixed:computed(()=>ids.value.size>0 && ids.value.size<eligible.value.size),eligible,kind,toggle,clear,set,setAll:all,complete});
}
