<script setup>
import {ref,onMounted,onUpdated,onBeforeUnmount} from 'vue';
import {createTableRowDrag} from '../lib/table-row-drag.js';
import {usePreferences} from '../preferences.js';
const props=defineProps({loading:Boolean,reorderable:Boolean,skeletonRows:{type:Number,default:5}});
const emit=defineEmits(['reorder']);
let rowDrag;
const {t}=usePreferences();
const columns=ref(1);
const table=ref();
// Derive card labels from the same localized headers used on desktop.
// Attribute-only updates preserve existing Vue cells, controls and row handlers.
function setRole(element,role){if(element.getAttribute('role')!==role)element.setAttribute('role',role);}
function syncLabels(){
 const element=table.value;if(!element)return;
 const headers=[...(element.tHead?.rows[0]?.cells || [])].map(cell=>cell.textContent.trim());
 columns.value=Math.max(1,headers.length);
 if(element.tHead){setRole(element.tHead,'rowgroup');for(const row of element.tHead.rows){setRole(row,'row');for(const cell of row.cells)setRole(cell,'columnheader');}}
 for(const body of element.tBodies){setRole(body,'rowgroup');for(const row of body.rows){
  setRole(row,'row');
  [...row.cells].forEach((cell,index)=>{setRole(cell,'cell');const label=cell.colSpan===1?headers[index] || '':'';if(cell.dataset.label!==label)cell.dataset.label=label;});
 }}
}
function syncDrag(){if(props.reorderable && !rowDrag)rowDrag=createTableRowDrag(table.value,{enabled:()=>props.reorderable && !props.loading,onReorder:value=>emit('reorder',value)});rowDrag?.refresh();}
onMounted(()=>{syncLabels();syncDrag();});onUpdated(()=>{syncLabels();syncDrag();});onBeforeUnmount(()=>rowDrag?.destroy());
</script>
<template><table ref="table" role="table" class="responsive-table" :class="{'table-loading':loading}" :aria-busy="loading">
 <caption v-if="loading" class="table-loading-caption" role="status">{{t('Загрузка…')}}</caption>
 <slot />
 <tbody v-if="loading" class="table-skeleton" aria-hidden="true" data-testid="table-skeleton">
  <tr v-for="row in skeletonRows" :key="row"><td v-for="column in columns" :key="column"><span class="skeleton-bar" :class="{'skeleton-short':column===columns}" /></td></tr>
 </tbody>
</table></template>
<style scoped>
.responsive-table{--table-row-min-height:57px}
.responsive-table>:deep(thead>tr),.responsive-table>:deep(tbody>tr),.responsive-table>:deep(tfoot>tr){height:var(--table-row-min-height)}
/* Grid cards need automatic height so their contents can grow on narrow screens. */
@media(max-width:900px){
 .responsive-table>:deep(thead>tr),.responsive-table>:deep(tbody>tr),.responsive-table>:deep(tfoot>tr){height:auto;min-height:var(--table-row-min-height)}
}
.table-loading>:deep(tbody:not(.table-skeleton)){display:none!important}
.table-loading-caption{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.table-skeleton tr{pointer-events:none}
.table-skeleton tr:hover{background:transparent!important}
.skeleton-bar{display:block;height:var(--space-3);width:75%;min-width:var(--space-6);margin-block:var(--space-2);border-radius:var(--radius-pill);background:var(--color-border-subtle);animation:table-skeleton-pulse 1.4s ease-in-out infinite}
.table-skeleton tr:nth-child(even) .skeleton-bar{width:55%;animation-delay:.15s}
.skeleton-bar.skeleton-short{width:var(--space-6)}
@keyframes table-skeleton-pulse{50%{opacity:.4}}
@media(prefers-reduced-motion:reduce){.skeleton-bar{animation:none}}

:global(.app-table-drag-handle){position:fixed;z-index:40;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:calc(var(--space-1)/2);width:var(--space-4);height:var(--space-8);transform:translate(-50%,-50%);border:1px solid var(--color-border-subtle);border-radius:var(--radius-control);background:var(--color-surface);cursor:grab;box-shadow:none}
:global(.app-table-drag-handle[hidden]){display:none}
:global(.app-table-drag-handle i){width:var(--space-2);height:calc(var(--space-1)/2);border-radius:var(--radius-pill);background:var(--color-text-muted)}
:global(.app-table-row-source){visibility:hidden!important}
:global(.app-table-row-ghost){position:fixed;z-index:1000;pointer-events:none;opacity:.94;background:var(--color-surface);box-shadow:var(--shadow-card-hover);border-radius:var(--radius-control);overflow:hidden}
:global(.app-table-row-ghost table){margin:0;table-layout:fixed}
:global(.app-table-drop-line){position:fixed;z-index:1001;height:calc(var(--space-1)/2);transform:translateY(-50%);background:var(--color-accent);pointer-events:none;border-radius:var(--radius-pill);box-shadow:0 0 0 1px var(--color-accent-soft)}
:global(.app-table-drop-line[hidden]){display:none}
</style>
