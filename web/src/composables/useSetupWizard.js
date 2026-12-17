import {ref,shallowRef} from 'vue';
import {createSetupApiAdapter} from '../lib/setup-api.js';
export function useSetupWizard({api,getSession,setSession,onClosed,translate}){
 const open=ref(false),initial=ref(false),context=ref(null),adapter=shallowRef(null);let dismissed=false,contextInitialized=false;
 function launch(first=false){initial.value=first;contextInitialized=false;context.value=null;adapter.value=createSetupApiAdapter(api,{onContext:value=>{if(!contextInitialized){context.value=value;contextInitialized=true;}}});open.value=true;}
 function sessionChanged(session){if(!dismissed&&!open.value&&(session?.setupRequired || session?.user&&session.setupPending))launch(true);}
 async function createUser(body){const result=await api('auth/setup',{method:'POST',body:JSON.stringify({...body,startWizard:true})});setSession({...result,setupRequired:false,setupPending:true});return result.user;}
 async function close(){open.value=false;dismissed=true;await onClosed?.();}
 async function skip(){if(getSession()?.user)await api('setup/skip',{method:'POST',body:'{}'});await close();}
 async function prepare(plan,{signal}={}){return api('setup/prepare',{method:'POST',body:JSON.stringify({...plan,revision:context.value?.revision}),signal});}
 async function apply(prepared,{onProgress=()=>{}}={}){
  const stages={rules:20,dns:40,network:65,verify:85};let active=true;
  const timer=setInterval(()=>{api('setup/status').then(value=>{if(active&&value?.stage)onProgress({value:stages[value.stage] || 5,label:translate('setup.apply.'+value.stage)});}).catch(()=>{});},1000);
  try{const result=await api('setup/apply',{method:'POST',body:JSON.stringify({id:prepared.id})});if(result.state==='completed')return result;if(result.state!=='awaiting-confirmation')throw Error(translate('Setup was rolled back. Review the settings and try again.'));onProgress({value:95,label:translate('setup.apply.confirm')});const confirmed=await api('setup/confirm',{method:'POST',body:JSON.stringify({id:result.id,confirmation:result.confirmation})});setSession({...getSession(),setupPending:false});onProgress({value:100,label:translate('setup.applied')});return confirmed;}
  finally{active=false;clearInterval(timer);}
 }
 const configurationApi=(path,options)=>{const session=getSession();if(session?.setupRequired&&!session.user && ['configuration/preview','configuration/restore'].includes(path))return api(path.endsWith('/preview')?'auth/restore/preview':'auth/restore/apply',options);return api(path,options);};
 return {open,initial,context,adapter,launch,sessionChanged,createUser,close,skip,prepare,apply,configurationApi};
}
