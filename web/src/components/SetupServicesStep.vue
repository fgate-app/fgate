<script setup>
import {computed,ref,watch,onBeforeUnmount,nextTick} from 'vue';
import AppDataCard from './AppDataCard.vue';
import AppTable from './AppTable.vue';
import AppSelect from './AppSelect.vue';
import AppCheckbox from './AppCheckbox.vue';
import AppProgress from './AppProgress.vue';
import RuleServiceIcon from './RuleServiceIcon.vue';
import ConnectionWarning from './ConnectionWarning.vue';
import {usePreferences} from '../preferences.js';
import {setupGatewayOptions,setupGatewayLabel,setupGatewaySignature,setupGatewayRevision} from '../lib/setup-gateways.js';
import {setupServices} from '../lib/initial-setup.js';
import {selectServiceGateway,reusableServiceResult,setupProbeNow,setupServiceLimits} from '../lib/setup-service-routing.js';
const props=defineProps({active:Boolean,waiting:Boolean,gateways:{type:Array,default:()=>[]},selected:{type:Array,default:()=>[]},routes:{type:Object,default:()=>({})},results:{type:Object,default:()=>({})},otherTraffic:String,adapter:{type:Object,required:true}});
const emit=defineEmits(['service','route','result','other','pending']);const {t}=usePreferences();
const progress=ref({}),busy=ref(false),startedAt=ref(setupProbeNow());let controller,rowController,currentId,generation=0,worker=Promise.resolve();
const signature=computed(()=>setupGatewaySignature(props.gateways));
const choices=computed(()=>setupGatewayOptions(props.gateways,t,{includeDirect:true}));
function reusable(id){return reusableServiceResult(props.results[id],{signature:signature.value,route:props.routes[id],gateways:props.gateways,now:()=>startedAt.value});}
function stop(){generation++;controller?.abort();rowController?.abort();busy.value=false;}
function recordResult(id,result){
 const metadata={...result,signature:signature.value,gatewayRevision:setupGatewayRevision(props.gateways.find(row=>row.id===result.gatewayId)),...(result.fallback?{retryAfter:setupProbeNow()+setupServiceLimits.retryMs}:{})};
 emit('route',id,result.gatewayId);emit('result',id,metadata);
}
function choose(id,value){
 if(value===props.routes[id])return;
 recordResult(id,{gatewayId:value,strategy:null,fallback:false,manual:true});
}
async function run(cycle,signal){
 const processed=new Set();
 while(!signal.aborted && cycle===generation){
  const service=setupServices.find(row=>props.selected.includes(row.id) && !processed.has(row.id) && !reusable(row.id));if(!service)return;
  currentId=service.id;rowController=new AbortController();const rowSignal=AbortSignal.any([signal,rowController.signal]);
  progress.value={...progress.value,[service.id]:{index:0,total:1}};
  let result;try{result=await selectServiceGateway(service,props.gateways,{signal:rowSignal,preferredGatewayId:props.results[service.id]?.manual?props.results[service.id].gatewayId:undefined,attemptTimeoutMs:props.adapter.serviceTimeoutMs,budgetMs:props.adapter.serviceBudgetMs,probe:request=>props.adapter.probeService?props.adapter.probeService(request):Promise.resolve({ok:false}),onProgress:value=>{if(cycle===generation)progress.value={...progress.value,[service.id]:value};}});}
  catch(error){if(signal.aborted || cycle!==generation)return;if(rowSignal.aborted && !props.selected.includes(service.id))continue;result={gatewayId:'builtin-direct',strategy:null,fallback:true,attempts:[]};}
  finally{currentId=null;rowController=null;}
  if(signal.aborted || cycle!==generation)return;if(!props.selected.includes(service.id))continue;
  processed.add(service.id);
  const keepManual=props.results[service.id]?.manual && props.results[service.id].gatewayId===result.gatewayId && !result.fallback;
  recordResult(service.id,{...result,...(keepManual?{manual:true}:{})});await nextTick();
 }
}
function start(){
 if(!props.active || props.waiting || busy.value)return;
 startedAt.value=setupProbeNow();const cycle=generation;controller=new AbortController();const signal=controller.signal;busy.value=true;emit('pending',true);
 worker=worker.catch(()=>{}).then(()=>run(cycle,signal)).finally(()=>{if(cycle===generation){busy.value=false;emit('pending',false);}});
}
watch([()=>props.active,()=>props.waiting,signature],()=>{stop();progress.value={};if(!props.active || props.waiting){emit('pending',false);return;}start();},{immediate:true});
watch(()=>props.selected.join('|'),()=>{if(currentId && !props.selected.includes(currentId))rowController?.abort();start();});
onBeforeUnmount(()=>{stop();emit('pending',false);});
function pending(id){return props.selected.includes(id) && (props.waiting || busy.value && !reusable(id));}
function label(id){const row=progress.value[id];return row?.gateway?t(row.strategy?'setup.strategyProbe':'setup.serviceProbe',{gateway:setupGatewayLabel(row.gateway,t),strategy:row.strategy}):t('setup.serviceWaiting');}
</script>
<template>
 <AppDataCard :title="t('Маршруты')">
  <AppTable class="data-table setup-service-table setup-table" data-testid="setup-service-table" :aria-busy="busy || waiting">
   <colgroup><col class="setup-check-column"/><col/><col class="setup-route-column"/></colgroup>
   <thead><tr><th class="toggle-col"></th><th>{{t('Название')}}</th><th>{{t('Шлюз')}}</th></tr></thead>
   <tbody>
    <tr v-for="service in setupServices" :key="service.id" :data-service-id="service.id">
     <td class="toggle-cell"><AppCheckbox :model-value="selected.includes(service.id)" :label="service.name" @update:model-value="emit('service',service.id,$event)"/></td>
     <td class="name-cell"><div class="setup-service-name"><RuleServiceIcon :rule="service" :source="adapter.iconSource"/><strong>{{service.name}}</strong><ConnectionWarning v-if="selected.includes(service.id) && results[service.id]?.fallback && !pending(service.id)" :text="t('setup.serviceFallback')" :test-id="'setup-service-warning-'+service.id"/></div></td>
     <td><AppProgress v-if="pending(service.id)" :value="progress[service.id]?.gateway?(progress[service.id].index+0.5):0" :max="progress[service.id]?.total || 1" :indeterminate="!progress[service.id]?.gateway" :label="label(service.id)"/><AppSelect v-else :model-value="routes[service.id]" :options="choices" :label="service.name" :disabled="!selected.includes(service.id)" @update:model-value="choose(service.id,$event)"/></td>
    </tr>
    <tr data-service-id="other"><td class="toggle-cell"></td><td class="name-cell">{{t('setup.otherTraffic')}}</td><td><AppSelect :model-value="otherTraffic" :options="choices" :label="t('setup.otherTraffic')" @update:model-value="emit('other',$event)"/></td></tr>
   </tbody>
  </AppTable>
 </AppDataCard>
</template>
<style scoped>
.setup-service-table{table-layout:fixed;width:100%}.setup-check-column{width:calc(var(--space-8) * 2)}.setup-route-column{width:50%}
.setup-service-table :deep(.check-label){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}.setup-service-table :deep(.custom-select){min-width:0}
.setup-service-name{display:flex;align-items:center;gap:var(--space-2);min-width:0}.setup-service-name strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.setup-service-name :deep(.rule-service-icon){width:var(--space-8);height:var(--space-8)}
</style>
