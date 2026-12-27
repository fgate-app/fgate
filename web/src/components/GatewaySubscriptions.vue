<script setup>
import AppTableSelection from './AppTableSelection.vue';
import AppGridFilterToggle from './AppGridFilterToggle.vue';
import AppGridFilters from './AppGridFilters.vue';
import {useTableSelection} from '../composables/useTableSelection.js';
import {useTableBulk} from '../composables/useTableBulk.js';
import {isInteractive} from '../lib/interactions.js';

import ConnectionWarning from './ConnectionWarning.vue';
import {subscriptionWarnings} from '../lib/connection-warnings.js';
import {ref,watch,onUnmounted,computed} from 'vue';import AppButton from './AppButton.vue';import AppIcon from './AppIcon.vue';import AppDataCard from './AppDataCard.vue';import AppTable from './AppTable.vue';import AppRowMenu from './AppRowMenu.vue';import ConfirmDialog from './ConfirmDialog.vue';import GatewaySubscriptionDialog from './GatewaySubscriptionDialog.vue';import {usePreferences} from '../preferences.js';import {notify} from '../lib/toasts.js';
const props=defineProps({api:Function,revision:Array,active:Boolean,telemetry:Object});const emit=defineEmits(['changed','count','created']);const {t}=usePreferences();const rows=ref([]),open=ref(false),source=ref(null),remove=ref(null),busy=ref(false);let generation=0;
const displayRows=computed(()=>rows.value.map(row=>({...row,...(row.enabled!==false?props.telemetry?.subscriptionRecovery?.[row.id]:null)})));
const filterOpen=ref(false),filter=ref({query:''}),bulkConfirm=ref(null);
const filteredRows=computed(()=>displayRows.value.filter(row=>row.name.toLocaleLowerCase().includes(filter.value.query.trim().toLocaleLowerCase())));
const selection=useTableSelection(filteredRows,'subscriptions');
const {action:bulkAction}=useTableBulk({selection,api:props.api,path:'gateway-subscriptions/bulk',reload:async()=>{await load();emit('changed');},askConfirm:(title,message,action)=>{bulkConfirm.value={title,message,action};},t,onBusy:value=>{busy.value=value;}});
watch(()=>props.active,active=>{if(!active && selection.active)selection.toggle();});
function confirmBulk(){const action=bulkConfirm.value?.action;bulkConfirm.value=null;action?.();}
const notices=computed(()=>new Map(displayRows.value.map(row=>[row.id,subscriptionWarnings(row,props.revision,props.telemetry)])));
async function load(){const cycle=++generation;try{const value=await props.api('gateway-subscriptions');if(cycle===generation){rows.value=value;emit('count',value.length);}}catch(error){if(cycle===generation)notify(t(error.message),'error');}}
watch(()=>props.revision,load,{immediate:true});onUnmounted(()=>generation++);
function edit(row=null){source.value=row;open.value=true;}
async function changed(){const created=!source.value;open.value=false;await load();emit('changed');if(created)emit('created');}
async function action(row,value){if(busy.value)return;if(value==='edit'){edit(row);return;}if(value==='delete'){remove.value=row;return;}busy.value=true;try{await props.api('gateway-subscriptions/'+row.id+'/refresh',{method:'POST',body:'{}'});await load();emit('changed');}catch(error){await load();notify(t(error.message),'error');}finally{busy.value=false;}}
async function confirm(){busy.value=true;try{await props.api('gateway-subscriptions/'+remove.value.id,{method:'DELETE'});remove.value=null;await load();emit('changed');}catch(error){notify(t(error.message),'error');}finally{busy.value=false;}}
defineExpose({add:()=>edit()});
</script>
<template>
 <AppDataCard v-if="active" :title="t('Gateway subscriptions')" :count="filteredRows.length">
  <template #actions><AppButton variant="primary" icon-only :aria-label="t('Добавить подписку')" data-testid="add-gateway-subscription" :disabled="busy" @click="edit()"><AppIcon name="plus" /></AppButton></template>
  <template v-if="filterOpen" #filters><AppGridFilters v-model="filter" :search-label="t('Поиск')" /></template>
  <div class="table-wrap"><AppTable class="data-table" data-testid="gateway-subscription-list"><thead><tr><AppTableSelection part="header" :selection="selection" :busy="busy" /><th>{{t('Название')}}</th><th>{{t('Configurations')}}</th><th>{{t('Last update')}}</th><th>{{t('Статус')}}</th><th class="actions-col filter-column-head"><AppTableSelection :selection="selection" :busy="busy" /><AppGridFilterToggle :open="filterOpen" :active="!!filter.query" @toggle="filterOpen=!filterOpen" /></th></tr></thead><tbody><tr v-if="!filteredRows.length" class="table-empty"><td :colspan="5+Number(selection.active)">{{t('Нет данных')}}</td></tr><tr v-for="row in filteredRows" :key="row.id" @click="!selection.active && !busy && !isInteractive($event) && edit(row)"><AppTableSelection part="row" :row="row" :selection="selection" :busy="busy" /><td class="name-cell"><span class="subscription-title"><strong>{{row.name}}</strong><ConnectionWarning :notices="notices.get(row.id) || []" /></span></td><td>{{row.configCount ?? row.count}}</td><td>{{row.updatedAt?new Date(row.updatedAt).toLocaleString():'—'}}</td><td>{{t((row.recovery?.state==='failed' && row.error) || row.recovery?.message || row.error || (row.missing?'Some subscribed gateways are missing.':row.enabled?'Automatic updates':'Automatic updates paused'))}}</td><td class="actions-cell" @click.stop><AppRowMenu :disabled="busy" :label="t('Действия')" :actions="[{value:'edit',label:t('Изменить')},{value:'refresh',label:t('Обновить')},{value:'delete',label:t('Удалить'),danger:true}]" @select="action(row,$event)" /></td></tr></tbody></AppTable></div>
  <AppTableSelection part="actions" :selection="selection" :busy="busy" @action="bulkAction" />
 </AppDataCard>
 <ConfirmDialog :open="!!bulkConfirm" :title="bulkConfirm?.title" :message="bulkConfirm?.message" :disabled="busy" @close="bulkConfirm=null" @confirm="confirmBulk" />
 <GatewaySubscriptionDialog :open="open" :source="source" :api="api" @close="open=false" @saved="changed" />
 <ConfirmDialog :open="!!remove" :disabled="busy" :title="t('Удалить подписку?')" :message="t('The subscription will be removed. Its gateways and routing rules will be kept.')" @close="remove=null" @confirm="confirm" />
</template>

<style scoped>
.subscription-title{display:inline-flex;align-items:center;gap:var(--space-1)}
</style>
