<script setup>
import AppTableSelection from '../components/AppTableSelection.vue';
import {useTableSelection} from '../composables/useTableSelection.js';
import {useTableBulk} from '../composables/useTableBulk.js';

import ConnectionWarning from '../components/ConnectionWarning.vue';
import {groupWarnings} from '../lib/connection-warnings.js';
import AppTag from '../components/AppTag.vue';
import {isAutoGroup} from '../../../shared/auto-group.js';
import AppSwitch from '../components/AppSwitch.vue';
import {connectionGroupActions} from '../lib/entity-actions.js';
import AppTableList from '../components/AppTableList.vue';
import AppTableValue from '../components/AppTableValue.vue';
import AppGridFilters from '../components/AppGridFilters.vue';
import AppGridFilterToggle from '../components/AppGridFilterToggle.vue';
import AppTable from '../components/AppTable.vue';
import ProxyLatency from '../components/ProxyLatency.vue';
import {ref,computed} from 'vue';
import AppDataCard from '../components/AppDataCard.vue';
import AppRowMenu from '../components/AppRowMenu.vue';
import ConnectionGroupDialog from '../components/ConnectionGroupDialog.vue';
import {isInteractive} from '../lib/interactions.js';
import {usePreferences} from '../preferences.js';
const props=defineProps(['groups','profiles','telemetry','api','run','can','askConfirm','busy','routeCount','routeUsage','loading']);
const emit=defineEmits(['changed','routes']);
const {t}=usePreferences();
const editor=ref({open:false,group:null,kind:'manual'});
const open=(group,kind='manual')=>{editor.value={open:true,group,kind};};
const name=id=>{const profile=props.profiles.find(profile=>profile.id===id);return profile?.builtin?t(profile.name):profile?.name || (props.groups.find(group=>group.id===id)?t('gatewayGroups.option',{name:props.groups.find(group=>group.id===id).name}):'—');};
const actions=group=>connectionGroupActions({t,can:props.can}).filter(action=>action.value!=='delete' || !isAutoGroup(group));
const members=group=>group.resolvedMembers || group.members;
function toggle(group,enabled){props.run(async()=>{await props.api('connection-groups/'+group.id,{method:'PUT',body:JSON.stringify({enabled})});emit('changed');});}
function select(group,action){
 if(action==='routes')emit('routes',group.id);
 if(action==='edit')open(group);
 if(action==='delete')props.askConfirm(t('Удалить группу?'),group.name,()=>props.run(async()=>{await props.api('connection-groups/'+group.id,{method:'DELETE'});emit('changed');}));
}
function save(payload){props.run(async()=>{
 await props.api('connection-groups'+(editor.value.group?'/'+editor.value.group.id:''),{method:editor.value.group?'PUT':'POST',body:JSON.stringify(payload)});
 emit('changed');editor.value.open=false;
});}
const filterOpen=ref(false),filter=ref({query:''});
const notices=computed(()=>new Map(props.groups.map(group=>[group.id,groupWarnings(group,props.profiles,props.groups,props.telemetry,{routes:props.routeUsage})])));
const filteredGroups=computed(()=>props.groups.filter(group=>[group.name,...members(group).map(name)].join(' ').toLocaleLowerCase().includes(filter.value.query.trim().toLocaleLowerCase())));
const selection=useTableSelection(filteredGroups,'groups');
const {working:bulkWorking,action:bulkAction}=useTableBulk({selection,api:props.api,path:'connection-groups/bulk',reload:async()=>emit('changed',await props.api('connection-groups')),askConfirm:props.askConfirm,t});
const tableBusy=computed(()=>props.busy || bulkWorking.value);
defineExpose({createEntity:()=>{if(props.can('profiles:write'))open(null);},performEntityAction:(id,value)=>{const group=props.groups.find(row=>row.id===id);if(group&&actions(group).some(action=>action.value===value&&!action.disabled))return select(group,value);}});
</script>
<template>
  <AppDataCard :title="t('Группы подключений')" :count="filteredGroups.length">
    <template #actions><AppRowMenu v-if="can('profiles:write')" icon="plus" test-id="add-connection-group" :label="t('Добавить группу')" :disabled="tableBusy" :actions="[{value:'manual',label:t('Gateway group')},{value:'region',label:t('Regional gateway group')}]" @select="open(null,$event)" /></template>
    <template v-if="filterOpen" #filters><AppGridFilters v-model="filter" :search-label="t('Поиск групп')" /></template>
    <div class="table-wrap"><AppTable :loading="loading" class="data-table" data-testid="connection-groups-list">
      <thead><tr><AppTableSelection part="header" :selection="selection" :busy="tableBusy" /><th class="toggle-col" :aria-label="t('Включено')"></th><th>{{t('Название')}}</th><th class="gateway-members-col">{{t('Подключения')}}</th><th>{{t('Активное подключение')}}</th><th>{{t('Пинг')}}</th><th>{{t('Маршруты')}}</th><th class="actions-col filter-column-head"><AppTableSelection v-if="can('profiles:write')" :selection="selection" :busy="tableBusy" /><AppGridFilterToggle :open="filterOpen" :active="!!filter.query" data-testid="toggle-gateway-group-filter" @toggle="filterOpen=!filterOpen" /></th></tr></thead>
      <tbody>
        <tr v-for="group in filteredGroups" :key="group.id" data-testid="connection-group-row" @click="!selection.active && !tableBusy && !isInteractive($event) && can('profiles:write') && open(group)">
          <AppTableSelection part="row" :row="group" :selection="selection" :busy="tableBusy" /><td class="toggle-cell" @click.stop><AppSwitch size="s" :model-value="group.enabled!==false" :label="t('Включено')+': '+group.name" hide-label :disabled="tableBusy || !can('profiles:write')" @update:model-value="toggle(group,$event)" /></td><td class="name-cell"><span class="group-title"><strong>{{group.name}}</strong><ConnectionWarning :notices="notices.get(group.id) || []" /></span><span v-if="group.kind==='region'" class="group-type">{{t('Regional gateway group')}}</span></td><td><AppTableList :items="members(group).map(name)" /></td><td><AppTableValue  :value="telemetry?.groups?.[group.id]?.balanced?t('Multiple gateways'):name(telemetry?.groups?.[group.id]?.selectedId)" /><AppTag v-if="telemetry?.groups?.[group.id]?.controlCheck?.state==='error'" :label="t('Control check failed')" :title="t(telemetry.groups[group.id].controlCheck.reason==='control-request-failed'?'The control URL did not respond. Other websites may still be reachable.':'The gateway path was unavailable before the control check.')" size="s" /><AppTag v-if="telemetry?.groups?.[group.id]?.fallbackActive" :label="t('Reserve active')" size="s" /></td><td><ProxyLatency :history-key="'group:'+group.id" :metric="telemetry?.groups?.[group.id]" /></td>
          <td data-testid="connection-group-route-count">{{routeCount?.(group.id) ?? 0}}</td><td class="actions-cell"><AppRowMenu v-if="actions(group).length" :actions="actions(group)" :label="t('Действия')" :disabled="tableBusy" @select="select(group,$event)" /></td>
        </tr>
        <tr v-if="!filteredGroups.length"><td :colspan="7+Number(selection.active)" class="table-empty">{{t(filter.query?'Ничего не найдено':'Групп пока нет')}}</td></tr>
      </tbody>
    </AppTable></div>
    <AppTableSelection part="actions" :selection="selection" :busy="tableBusy" @action="bulkAction" />
  </AppDataCard>
  <ConnectionGroupDialog :open="editor.open" :group="editor.group" :kind="editor.kind" :profiles="profiles" :groups="groups" :disabled="tableBusy" @close="editor.open=false" @save="save" />
</template>

<style scoped>
.group-title{display:inline-flex;align-items:center;gap:var(--space-1)}
.group-type{display:block;font-weight:normal;color:var(--color-text-secondary)}
.gateway-members-col{width:35%}
</style>
