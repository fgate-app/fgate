<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import AppDataCard from './AppDataCard.vue';
import AppTable from './AppTable.vue';
import AppButton from './AppButton.vue';
import AppRowMenu from './AppRowMenu.vue';
import AppProgress from './AppProgress.vue';
import AppIcon from './AppIcon.vue';
import AppSpinner from './AppSpinner.vue';
import RouteHealth from './RouteHealth.vue';
import AppTag from './AppTag.vue';
import ExitDialog from './ExitDialog.vue';
import GatewaySubscriptionDialog from './GatewaySubscriptionDialog.vue';
import {usePreferences} from '../preferences.js';
import {abortableOperation} from '../lib/abortable-operation.js';
import {ZAPRET_PRESETS} from '../../../shared/zapret.js';
import {setupGatewayLabel} from '../lib/setup-gateways.js';
import {notify} from '../lib/toasts.js';
import {mergeSetupConnections,setupConnectionSelection,setupConnectionSummary,setupConnectionDefaults,setupImportOutcome,setupImportReceipt} from '../lib/setup-connections.js';
const props=defineProps({active:Boolean,adapter:{type:Object,required:true}});
const emit=defineEmits(['change','initial-check']);const {t}=usePreferences();
const addMenu=ref();
const rows=ref(setupConnectionDefaults.map(row=>({...row,status:'pending'}))),running=ref(false),listing=ref(false),firstCheckComplete=ref(false),loadFailed=ref(false),interrupted=ref(false),adding=ref(false),exitOpen=ref(false),subscriptionOpen=ref(false);
let controller,loadController,worker=null,tail=Promise.resolve(),generation=0,loadGeneration=0,loaded=false,disposed=false,subscriptionBefore=new Set(),subscriptionResult=null,pendingImports=[];
const initialChecking=computed(()=>!firstCheckComplete.value && (listing.value || running.value));
watch(initialChecking,value=>emit('initial-check',value),{immediate:true});
const title=row=>setupGatewayLabel(row,t);
const probeProgress=ref(null),checkingGateway=computed(()=>rows.value.find(row=>row.status==='checking'));
function gatewayCheckLabel(row){
 if(row.status!=='checking')return t('setup.waitingGateway',{name:title(row)});
 const strategy=probeProgress.value?.gatewayId===row.id && ZAPRET_PRESETS.find(item=>item.id===probeProgress.value.strategy);
 return strategy?t('setup.checkingGatewayStrategy',{name:title(row),strategy:t(strategy.label)}):t('setup.checkingGateway',{name:title(row)});
}
const initialCheckLabel=computed(()=>!listing.value && checkingGateway.value?gatewayCheckLabel(checkingGateway.value):t('setup.preparingGateways'));
const displayed=computed(()=>rows.value.filter(row=>row.status==='available' || (running.value || listing.value) && row.recheckingVisible && ['pending','checking'].includes(row.status)));
const recommended=computed(()=>rows.value.every(row=>['available','unavailable'].includes(row.status))?setupConnectionSelection(rows.value).gateway:'');
const finished=computed(()=>rows.value.filter(row=>['available','unavailable'].includes(row.status)).length);
function publish(){const selection=setupConnectionSelection(rows.value);emit('change',{...selection,summary:loadFailed.value?'load-error':interrupted.value?'interrupted':listing.value?'checking':setupConnectionSummary(rows.value),pending:!loadFailed.value && (listing.value || rows.value.some(row=>['pending','checking'].includes(row.status))),gateways:rows.value.map(row=>({id:row.id,name:row.name,nameKey:row.nameKey,engine:row.engine,...(row.revision!==undefined?{revision:row.revision}:{})}))});}
function stop(publishState=true){generation++;loadGeneration++;loadController?.abort();controller?.abort();probeProgress.value=null;running.value=false;listing.value=false;worker=null;for(const row of rows.value)if(row.status==='checking')row.status='pending';if(publishState){interrupted.value=true;publish();}}
async function run(){
 if(worker || !props.active || !rows.value.some(row=>row.status==='pending'))return;
 const cycle=++generation;controller=new AbortController();const signal=controller.signal;interrupted.value=false;running.value=true;publish();
 const previous=tail;worker=(async()=>{
  await previous.catch(()=>{});if(signal.aborted || cycle!==generation)return;
  try{let row;while(!signal.aborted && (row=rows.value.find(item=>item.status==='pending'))){row.status='checking';probeProgress.value={gatewayId:row.id,strategy:null};let ok=false;try{ok=(await abortableOperation(childSignal=>props.adapter.probe({...row},{signal:childSignal,onProgress:value=>{if(!childSignal.aborted && cycle===generation && checkingGateway.value?.id===row.id)probeProgress.value={gatewayId:row.id,strategy:row.engine==='zapret'?value?.strategy:null};}}),{signal,timeoutMs:props.adapter.probeTimeoutMs}))?.ok===true;}catch(error){if(error.name==='AbortError')return;}
   if(cycle!==generation)return;const current=rows.value.find(item=>item.id===row.id);if(current)current.status=ok?'available':'unavailable';publish();
  }}finally{if(cycle===generation){running.value=false;worker=null;if(!signal.aborted && rows.value.every(row=>['available','unavailable'].includes(row.status)))firstCheckComplete.value=true;settleImports();}}
 })();tail=worker;await worker;
}
function settleImports(){pendingImports=pendingImports.filter(batch=>{const outcome=setupImportOutcome(rows.value,batch.ids);if(outcome.pending)return true;if(outcome.usable===0)notify(t(batch.kind==='subscription'?'setup.subscriptionUnavailable':'setup.importUnavailable'),'info');return false;});}
async function refresh({restart=false,imported}={}){
 if(disposed || !props.active)return;
 const before=new Set(rows.value.map(row=>row.id));
 if(restart){for(const row of rows.value){row.recheckingVisible=row.status==='available' || row.recheckingVisible && ['pending','checking'].includes(row.status);row.status='pending';}stop();}loadFailed.value=false;interrupted.value=false;const cycle=++loadGeneration;loadController?.abort();loadController=new AbortController();listing.value=true;publish();
 try{const next=await abortableOperation(signal=>props.adapter.list({signal}),{signal:loadController.signal,timeoutMs:props.adapter.probeTimeoutMs});if(!Array.isArray(next))throw Error('Invalid gateway catalog.');if(disposed || !props.active || cycle!==loadGeneration)return;rows.value=mergeSetupConnections(rows.value,next);loaded=true;
  if(restart)for(const row of rows.value){row.recheckingVisible=row.recheckingVisible || !before.has(row.id);row.status='pending';}
  if(imported){const {ids,addedCount}=setupImportReceipt(rows.value,imported.before,imported.result);pendingImports.push({kind:imported.kind,ids});notify(t('setup.gatewaysAdded',{count:addedCount}),'success');}
  listing.value=false;publish();await run();
 }catch(error){if(error.name!=='AbortError' && cycle===loadGeneration){loadFailed.value=true;notify(t('setup.connectionListFailed'),'error');publish();}}finally{if(cycle===loadGeneration)listing.value=false;}
}
watch(()=>props.active,active=>{if(active){if(!loaded)refresh();else run();}else stop(false);},{immediate:true});
onBeforeUnmount(()=>{disposed=true;stop(false);});
async function add(payload){adding.value=true;const before=new Set(rows.value.map(row=>row.id));try{const result=await props.adapter.add(payload);if(disposed || !props.active)return;exitOpen.value=false;await refresh({restart:true,imported:{before,kind:'gateway',result}});}catch(error){if(!disposed && props.active)notify(t(error.message),'error');}finally{adding.value=false;}}
function addVpn(action){if(action==='gateway')exitOpen.value=true;else if(action==='subscription')openSubscription();}
function openSubscription(){subscriptionBefore=new Set(rows.value.map(row=>row.id));subscriptionResult=null;subscriptionOpen.value=true;}
async function subscriptionApi(path,options){const result=await props.adapter.subscriptionApi(path,options);if(path==='gateway-subscriptions/preview' && subscriptionOpen.value && props.active && !result.records?.some(row=>row.available!==false))notify(t('setup.subscriptionUnavailable'),'info');if(path==='gateway-subscriptions')subscriptionResult={gatewayIds:result.gatewayIds};return result;}
async function saved(){if(disposed || !props.active)return;subscriptionOpen.value=false;await refresh({restart:true,imported:{before:subscriptionBefore,kind:'subscription',result:subscriptionResult}});}
function retry(){refresh({restart:true});}
</script>
<template>
 <div class="form-section setup-connections" data-testid="setup-connections" :aria-busy="running || listing">
  <div v-if="initialChecking" class="setup-initial-check" data-testid="setup-initial-check">
    <p>{{t('setup.firstCheckIntro')}}</p>
    <AppProgress :value="finished" :max="rows.length" :indeterminate="listing || running && finished===0" :label="t('setup.connectionsProgress')"/>
    <p data-testid="setup-initial-check-status" role="status" aria-live="polite">{{initialCheckLabel}}</p>
    <p>{{t('setup.firstCheckWait')}}</p>
   </div>
  <AppDataCard v-else :title="t('setup.availableConnections')">
   <template #actions><AppButton variant="secondary" aria-haspopup="menu" @click="addMenu.openAt($event.currentTarget)">{{t('setup.addVpn')}}</AppButton><AppRowMenu ref="addMenu" triggerless :label="t('setup.addVpn')" :actions="[{value:'gateway',label:t('Добавить конфиг')},{value:'subscription',label:t('Добавить подписку')}]" @select="addVpn"/><AppButton variant="secondary" icon-only :disabled="running || listing" :aria-label="t('setup.retry')" @click="retry"><AppSpinner v-if="running || listing" :label="t('setup.connectionsProgress')"/><AppIcon v-else name="reload"/></AppButton><AppButton v-if="running || listing" variant="secondary" icon-only :aria-label="t('setup.cancelCheck')" @click="stop"><AppIcon name="close"/></AppButton></template>
   <AppTable class="data-table setup-connection-table setup-table" data-testid="setup-connection-list"><colgroup><col/><col/></colgroup><thead><tr><th>{{t('Название')}}</th><th>{{t('setup.connectionResult')}}</th></tr></thead><tbody>
    <tr v-for="row in displayed" :key="row.id" :data-gateway-id="row.id"><td class="name-cell"><div class="setup-connection-name"><strong :title="title(row)">{{title(row)}}</strong><AppTag v-if="row.id===recommended" class="setup-recommended" :label="t('setup.recommended')" size="s"/></div></td><td><div v-if="row.status!=='available'" class="setup-row-progress"><AppProgress :indeterminate="row.status==='checking'" :value="0" :label="gatewayCheckLabel(row)"/><span class="setup-row-status">{{gatewayCheckLabel(row)}}</span></div><span v-else class="setup-connection-status"><RouteHealth state="ok"/>{{t('setup.connectionStatus.available')}}</span></td></tr>
    <tr v-if="!displayed.length && !running && !listing" class="table-empty"><td colspan="2">{{t('setup.noAvailable')}}</td></tr>
   </tbody></AppTable>
  </AppDataCard>
 </div>
 <ExitDialog :open="exitOpen" :disabled="adding" :profiles="rows" @close="exitOpen=false" @add="add"/>
 <GatewaySubscriptionDialog :open="subscriptionOpen" :api="subscriptionApi" @close="subscriptionOpen=false" @saved="saved"/>
</template>
<style scoped>
.setup-connections{min-width:0}.setup-connections :deep(.setup-recommended){background:color-mix(in srgb,var(--color-primary) 14%,transparent);color:var(--color-accent);border-color:transparent}.setup-initial-check{min-height:calc(var(--space-12) * 6);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--space-4);padding:var(--space-8);text-align:center}.setup-initial-check p{margin:0;max-width:100%;overflow-wrap:anywhere;color:var(--color-text-secondary);font-size:var(--font-size-body);line-height:1.5}.setup-initial-check .app-progress{width:100%;max-width:400px}.setup-connection-table{width:100%;min-width:0;table-layout:fixed}.setup-connection-table col{width:50%}.setup-connections :deep(.data-card-actions){flex-wrap:wrap;min-width:0;max-width:100%;flex-shrink:1}.setup-row-progress{display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:var(--space-1);min-height:var(--space-5)}.setup-row-status{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--font-size-body);color:var(--color-text-secondary)}.setup-row-progress .app-progress{width:100%}.setup-connection-status{display:inline-flex;align-items:center;gap:var(--space-2)}.setup-connection-name{display:flex;align-items:center;gap:var(--space-2);min-width:0}.setup-connection-name strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.setup-connection-name :deep(.app-tag){flex:none}
@media(max-width:900px){.setup-connection-table colgroup{display:none}}
</style>
