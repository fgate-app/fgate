<script setup>
import {computed} from 'vue';
import AppCheckbox from './AppCheckbox.vue';
import AppIcon from './AppIcon.vue';
import AppButton from './AppButton.vue';
import {usePreferences} from '../preferences.js';
const props=defineProps({selection:{type:Object,required:true},part:{type:String,default:'toggle'},row:Object,busy:Boolean});
defineEmits(['action']);const {t}=usePreferences();
const label=computed(()=>props.part==='header'?t('tableSelection.all'):t('tableSelection.row',{name:props.row?.name || props.row?.alias || ''}));
const actionLabel=value=>t(props.selection.kind==='subscriptions' && ['enable','disable'].includes(value)?'tableSelection.subscription.'+value:({enable:'Включить',disable:'Отключить',delete:'Удалить',refresh:'Обновить',unpin:'Открепить адрес'}[value]));
</script>
<template>
 <button v-if="part==='toggle'" type="button" class="row-menu-trigger table-filter-toggle" :class="{'is-active':selection.active}" :disabled="busy" :aria-label="t('tableSelection.toggle')" :title="t('tableSelection.toggle')" :aria-pressed="selection.active" data-testid="table-selection-toggle" @click.stop="selection.toggle()"><AppIcon :name="selection.active?'library-add-check':'library-add-check-outline'" /></button>
 <component :is="part==='header'?'th':'td'" v-else-if="(part==='header' || part==='row') && selection.active" class="selection-cell" :aria-label="part==='header'?label:undefined" @click.stop>
  <AppCheckbox hide-label size="s" :label="label" :model-value="part==='header'?selection.all:selection.ids.has(row.id)" :indeterminate="part==='header' && selection.mixed" :disabled="busy || (part==='header'?!selection.eligible.size:!selection.eligible.has(row.id))" @update:model-value="part==='header'?selection.setAll($event):selection.set(row,$event)" />
 </component>
 <div v-else-if="part==='actions' && selection.active && selection.selected.length" class="table-selection-dock" data-testid="table-selection-panel">
  <div class="table-selection-bar" role="toolbar" :aria-busy="busy" :aria-label="t('tableSelection.actions')" @click.stop>
   <span v-if="busy" role="status">{{t('Загрузка…')}}</span>
   <span class="selection-count" :aria-label="t('tableSelection.count',{selected:selection.selected.length,total:selection.total})">{{t('tableSelection.count',{selected:selection.selected.length,total:selection.total})}}</span>
   <AppButton v-for="action in selection.actions" :key="action.value" variant="secondary" :disabled="busy || action.disabled" :title="action.disabled?t('tableSelection.unsupported'):actionLabel(action.value)" :data-bulk-action="action.value" @click="$emit('action',action.value)">{{actionLabel(action.value)}}</AppButton>
  </div>
 </div>
</template>
<style scoped>
.selection-cell{width:var(--space-12);min-width:var(--space-12)!important;text-align:center!important;white-space:nowrap}
.selection-cell :deep(.app-check){justify-content:center;margin:0}
.table-selection-dock{position:sticky;bottom:var(--space-4);z-index:25;display:flex;justify-content:center;padding:var(--space-3) var(--space-4);pointer-events:none}
.table-selection-bar{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:var(--space-2);padding:var(--space-3);border:1px solid var(--color-border-subtle);border-radius:var(--radius-panel);background:var(--color-surface);box-shadow:var(--shadow-card-hover);pointer-events:auto;max-width:100%}
.selection-count{font-size:var(--font-size-13);color:var(--color-text-secondary);padding-inline:var(--space-2);white-space:nowrap}
@media(max-width:900px){.selection-cell{display:flex;align-items:center;justify-content:flex-start;text-align:left!important}.table-selection-bar{gap:var(--space-2)}.table-selection-bar :deep(.app-button){min-height:var(--space-8);padding:var(--space-2) var(--space-3)}}
</style>
