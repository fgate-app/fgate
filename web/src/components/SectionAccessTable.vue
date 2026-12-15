<script setup>
import {accessSections,defaultSectionAccess,normalizeSectionAccess} from '../../../shared/section-access.js';
import {computed} from 'vue';
import {usePreferences} from '../preferences.js';
import AppTable from './AppTable.vue';
import AppCheckbox from './AppCheckbox.vue';
const props=defineProps({role:{type:String,required:true},modelValue:Object,disabled:Boolean});
const emit=defineEmits(['update:modelValue']),{t}=usePreferences();
const access=computed(()=>normalizeSectionAccess(props.role,props.modelValue)),maximum=computed(()=>defaultSectionAccess(props.role));
function change(id,action,value){const row={...access.value[id],[action]:value};if(action==='view'&&!value)row.edit=false;if(action==='edit'&&value)row.view=true;emit('update:modelValue',{...access.value,[id]:row});}
</script>
<template>
 <div class="table-wrap section-access-frame"><AppTable class="data-table section-access-table" data-testid="section-access-table">
  <thead><tr><th>{{t('access.section')}}</th><th>{{t('access.view')}}</th><th>{{t('access.edit')}}</th></tr></thead>
  <tbody><tr v-for="section in accessSections" :key="section.id" :data-section="section.id">
   <td>{{t(section.page)}}</td>
   <td><AppCheckbox :model-value="access[section.id].view" :label="t('access.viewSection',{section:t(section.page)})" :disabled="disabled || !maximum[section.id].view" @update:model-value="change(section.id,'view',$event)" /></td>
   <td><AppCheckbox :model-value="access[section.id].edit" :label="t('access.editSection',{section:t(section.page)})" :disabled="disabled || !maximum[section.id].edit || !access[section.id].view" @update:model-value="change(section.id,'edit',$event)" /></td>
  </tr></tbody>
 </AppTable></div>
</template>
<style scoped>
.section-access-frame{border:1px solid var(--color-border);border-radius:var(--radius-control);overflow-x:auto;min-width:0;max-width:100%}
.section-access-table.data-table{width:100%;min-width:0;table-layout:fixed;border-collapse:collapse}
.section-access-table :deep(th){white-space:normal;overflow-wrap:anywhere}
.section-access-table :deep(th:first-child){width:40%}
.section-access-table :deep(td:first-child){overflow-wrap:anywhere}
.section-access-table :deep(tbody>tr:last-child>td){border-bottom:0}
td :deep(.check-label){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
th:not(:first-child),td:not(:first-child){text-align:center;width:30%}
td :deep(.app-check){justify-content:center}
@media(max-width:900px){
 .section-access-table.data-table{display:table}
 .section-access-table :deep(thead){display:table-header-group;position:static;width:auto;height:auto;overflow:visible;clip-path:none;white-space:normal}
 .section-access-table :deep(tbody){display:table-row-group;padding:0}
 .section-access-table :deep(tbody>tr){display:table-row;height:var(--table-row-min-height);padding:0;margin:0;border:0;border-radius:0;background:transparent;box-shadow:none}
 .section-access-table.data-table :deep(tbody>tr>td){display:table-cell;padding:var(--space-3) var(--space-2);border-bottom:1px solid var(--color-border-subtle);vertical-align:middle}
 .section-access-table.data-table :deep(tbody>tr>td:first-child){display:table-cell;vertical-align:middle}
 .section-access-table :deep(td::before){display:none}
 .section-access-table :deep(th){padding:var(--space-3) var(--space-2);white-space:normal}
}
</style>
