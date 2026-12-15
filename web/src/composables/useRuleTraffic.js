import {computed,onUnmounted,ref,watch} from 'vue';
import {usePolling} from './usePolling.js';
import {normalizeTrafficPreferences} from '../../../shared/traffic-preferences.js';
import {ruleTrafficBounds} from '../lib/rule-traffic-periods.js';
export function useRuleTraffic(api,userId){
 const preferences=ref(normalizeTrafficPreferences()),ready=ref(false),history=ref(null),loading=ref(true),error=ref('');
 let generation=0,saveSequence=0,controller,stored=normalizeTrafficPreferences(),writes=Promise.resolve();
 watch(userId,async id=>{
  const cycle=++generation;controller?.abort();controller=new AbortController();ready.value=false;preferences.value=normalizeTrafficPreferences();history.value=null;loading.value=Boolean(id);error.value='';writes=Promise.resolve();
  if(!id)return;
  try{const value=await api('auth/dashboard-preferences',{signal:controller.signal});if(cycle===generation){stored=normalizeTrafficPreferences(value);preferences.value=stored;ready.value=true;}}
  catch(failure){if(cycle===generation && failure.name!=='AbortError'){error.value='Traffic history could not be loaded.';loading.value=false;}}
 },{immediate:true});
 usePolling(()=>ready.value&&userId()?userId()+':'+preferences.value.period:null,{
  interval:15000,
  request:signal=>api('dashboard/rule-traffic?bounds='+encodeURIComponent(JSON.stringify(ruleTrafficBounds(preferences.value.period))),{signal}),
  onReset:()=>{history.value=null;loading.value=Boolean(userId())&&!error.value;},
  onData:value=>{history.value=value;loading.value=false;error.value='';},
  onError:()=>{loading.value=false;error.value='Traffic history could not be loaded.';}
 });
 async function save(patch){
  if(!ready.value)throw Error('Traffic history could not be loaded.');
  const cycle=generation,sequence=++saveSequence,next=normalizeTrafficPreferences({...preferences.value,...patch}),signal=controller.signal;preferences.value=next;
  const request=writes.then(async()=>{if(cycle!==generation)throw new DOMException('Cancelled','AbortError');const value=await api('auth/dashboard-preferences',{method:'PUT',body:JSON.stringify(next),signal});if(cycle===generation)stored=normalizeTrafficPreferences(value);return value;});
  writes=request.catch(()=>{});
  try{return await request;}catch(failure){if(cycle===generation && sequence===saveSequence)preferences.value=stored;throw failure;}
 }
 onUnmounted(()=>{generation++;controller?.abort();});
 const periods=computed(()=>({[preferences.value.period]:{buckets:history.value?.buckets || []}}));
 return {preferences,ready,history,periods,loading,error,save};
}
