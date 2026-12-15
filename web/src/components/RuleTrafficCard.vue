<script setup>
import {computed,nextTick,onMounted,onUnmounted,ref,useId,watch} from 'vue';
import {max,scaleBand,scaleLinear,stack} from 'd3';
import AppFieldHelp from './AppFieldHelp.vue';
import AppSpinner from './AppSpinner.vue';
import {useFormFeedback} from '../composables/useFormFeedback.js';
import AppDataCard from './AppDataCard.vue';
import AppIcon from './AppIcon.vue';
import AppTabBar from './AppTabBar.vue';
import AppTab from './AppTab.vue';
import AppButton from './AppButton.vue';
import AppDialog from './AppDialog.vue';
import AppCheckbox from './AppCheckbox.vue';
import AppTable from './AppTable.vue';
import {ruleTrafficSeries,ruleTrafficValue} from '../lib/rule-traffic-series.js';
import {chartSeriesOrder} from '../lib/chart-palette.js';
import {usePreferences} from '../preferences.js';

const props=defineProps({rules:{type:Array,default:()=>[]},periods:{type:Object,default:()=>({})},modelValue:{type:String,default:'day',validator:value=>['day','week','month'].includes(value)},timeZone:String,hiddenRuleIds:Array,persistVisibility:Function,loading:Boolean,disabled:Boolean,error:String,startedAt:Number,available:{type:Boolean,default:undefined}});
const emit=defineEmits(['update:modelValue']);
const {t,locale}=usePreferences(),{reportError}=useFormFeedback();
const saving=ref(false);
const id=useId(),tabsId=id+'-period',panelId=id+'-panel',tooltipId=id+'-tooltip';
const legend=ref(),legendRowHeight=ref(null);
const root=ref(),chart=ref(),width=ref(800),selected=ref(null),highlight=ref(null),hidden=ref(new Set());
const settingsOpen=ref(false),settingsBaseline=ref([]);
function openSettings(){settingsBaseline.value=[...hidden.value];settingsOpen.value=true;selected.value=null;highlight.value=null;}
function closeSettings(){if(saving.value)return;hidden.value=new Set(settingsBaseline.value.filter(id=>props.rules.some(rule=>rule.id===id)));settingsOpen.value=false;}
async function saveSettings(){if(saving.value)return;saving.value=true;try{await props.persistVisibility?.([...hidden.value]);settingsOpen.value=false;}catch(failure){if(failure.name!=='AbortError')reportError(failure.message);}finally{saving.value=false;}}
function setVisible(rule,checked){if(hidden.value.has(rule.id)===checked)toggle(rule);}
const height=280,left=60,right=12,top=12,bottom=32;
const periodOptions=[{value:'day',key:'overview.traffic.day'},{value:'week',key:'overview.traffic.week'},{value:'month',key:'overview.traffic.month'}];
const palette=chartSeriesOrder;
const data=computed(()=>props.periods[props.modelValue] || {});
const buckets=computed(()=>data.value.buckets || []);
const series=computed(()=>ruleTrafficSeries(props.rules,hidden.value,t('overview.traffic.other')));
const visible=computed(()=>series.value.series);
const color=(rule,index=props.rules.indexOf(rule))=>'var(--chart-'+(palette.includes(rule.color)?rule.color:palette[index%palette.length])+'-fill-medium)';
const value=(bucket,key)=>ruleTrafficValue(bucket,key,series.value.collapsed);
const sum=bucket=>visible.value.reduce((total,rule)=>total+value(bucket,rule.id),0);
const total=computed(()=>buckets.value.reduce((sum,bucket)=>sum+props.rules.reduce((n,rule)=>n+value(bucket,rule.id),0),0));
const visibleTotal=computed(()=>buckets.value.reduce((n,bucket)=>n+sum(bucket),0));
const totals=computed(()=>Object.fromEntries([...props.rules,...visible.value.filter(rule=>rule.aggregate)].map(rule=>[rule.id,buckets.value.reduce((n,bucket)=>n+value(bucket,rule.id),0)])));
const hasTraffic=computed(()=>visibleTotal.value>0);
const x=computed(()=>scaleBand().domain(buckets.value.map(bucket=>bucket.time)).range([left,width.value-right]).paddingInner(.28).paddingOuter(.12));
const axis=computed(()=>{
 const peak=Math.max(1,max(buckets.value,sum) || 0),unit=1024**Math.max(0,Math.min(4,Math.floor(Math.log(peak)/Math.log(1024))));
 return {unit,scale:scaleLinear().domain([0,peak/unit]).nice(4)};
});
const y=computed(()=>scaleLinear().domain(axis.value.scale.domain().map(value=>value*axis.value.unit)).range([height-bottom,top]));
const yTicks=computed(()=>axis.value.scale.ticks(4).map(value=>value*axis.value.unit));
const layers=computed(()=>stack().keys(visible.value.map(rule=>rule.id)).value((bucket,key)=>value(bucket,key))(buckets.value));
const columns=computed(()=>buckets.value.map((bucket,index)=>({bucket,total:sum(bucket),segments:layers.value.map((layer,i)=>({rule:visible.value[i],start:layer[index][0],end:layer[index][1]}))})));
const active=computed(()=>selected.value===null?null:columns.value[selected.value]);
const share=rule=>new Intl.NumberFormat(locale.value,{style:'percent',maximumFractionDigits:0}).format(total.value?totals.value[rule.id]/total.value:0);
function bytes(amount){
 const units=['byte','kilobyte','megabyte','gigabyte','terabyte'];let index=0;
 while(amount>=1024 && index<units.length-1){amount/=1024;index++;}
 return new Intl.NumberFormat(locale.value,{style:'unit',unit:units[index],unitDisplay:'short',maximumFractionDigits:index?1:0}).format(amount);
}
const date=(time,options)=>new Intl.DateTimeFormat(locale.value,{...options,...(props.timeZone?{timeZone:props.timeZone}:{})}).format(time);
const range=computed(()=>{
 if(!buckets.value.length)return '';
 const start=buckets.value[0].time,end=buckets.value.at(-1).time;
 return props.modelValue==='day'?date(start,{day:'numeric',month:'long',year:'numeric'}):date(start,{day:'numeric',month:'short'})+' – '+date(end,{day:'numeric',month:'short',year:'numeric'});
});
const tickLabel=bucket=>props.modelValue==='day'?date(bucket.time,{hour:'2-digit',hourCycle:'h23'}):date(bucket.time,{day:'numeric',...(props.modelValue==='week'?{weekday:'short'}:{month:'short'})});
const tickIndices=computed(()=>{
 const count=buckets.value.length,limit=Math.max(2,Math.floor((width.value-left-right)/100)),step=Math.max(1,Math.ceil(count/limit));
 return Array.from({length:count},(_,i)=>i).filter(i=>i%step===0 || i===count-1 && count%step>1);
});
function bucketLabel(bucket){
 if(props.modelValue!=='day')return date(bucket.time,{weekday:'long',day:'numeric',month:'long'});
 return date(bucket.time,{day:'numeric',month:'long'})+' · '+date(bucket.time,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+'–'+date(bucket.end ?? bucket.time+3600000,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
}
async function toggle(rule){const previous=[...hidden.value],next=new Set(hidden.value);next.has(rule.id)?next.delete(rule.id):next.add(rule.id);hidden.value=next;selected.value=null;highlight.value=null;if(!settingsOpen.value){try{await props.persistVisibility?.([...next]);}catch(failure){hidden.value=new Set(props.hiddenRuleIds || previous);if(failure.name!=='AbortError')reportError(failure.message);}}}
function point(event){
 const rect=event.currentTarget.getBoundingClientRect(),position=(event.clientX-rect.left)/rect.width*width.value;
 if(!buckets.value.length || !hasTraffic.value || position<left || position>width.value-right){selected.value=null;return;}
 selected.value=Math.max(0,Math.min(buckets.value.length-1,Math.floor((position-left)/x.value.step())));
}
function key(event){
 if(event.key==='Escape'){selected.value=null;return;}
 if(!hasTraffic.value || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 event.preventDefault();selected.value=event.key==='Home'?0:event.key==='End'?buckets.value.length-1:selected.value===null?0:Math.max(0,Math.min(buckets.value.length-1,selected.value+(event.key==='ArrowLeft'?-1:1)));
}
function outside(event){if(!root.value?.contains(event.target))selected.value=null;}
let observer,resizeFrame,legendItem;
function observeLegend(){const item=legend.value?.firstElementChild;if(item===legendItem)return;if(legendItem)observer?.unobserve(legendItem);legendItem=item;legendRowHeight.value=null;if(item)observer?.observe(item);}
onMounted(()=>{observer=new ResizeObserver(entries=>{for(const entry of entries){if(entry.target===legendItem){legendRowHeight.value=entry.borderBoxSize?.[0]?.blockSize ?? entry.target.getBoundingClientRect().height;continue;}const nextWidth=Math.max(160,Math.floor(entry.contentRect.width));cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>{if(width.value!==nextWidth)width.value=nextWidth;});}});observer.observe(chart.value);observeLegend();window.addEventListener('pointerdown',outside);});
onUnmounted(()=>{observer?.disconnect();cancelAnimationFrame(resizeFrame);window.removeEventListener('pointerdown',outside);});
watch(()=>props.modelValue,()=>{selected.value=null;highlight.value=null;});
watch(()=>props.hiddenRuleIds,ids=>{if(ids)hidden.value=new Set(ids);},{immediate:true});
watch(()=>props.rules,()=>{if(props.hiddenRuleIds===undefined)hidden.value=new Set([...hidden.value].filter(id=>props.rules.some(rule=>rule.id===id)));});
watch(visible,async()=>{await nextTick();observeLegend();});
const tooltip=ref(),tooltipLeft=ref(0);
watch([selected,width,locale],async()=>{await nextTick();if(!active.value || !tooltip.value)return;const actualWidth=chart.value.clientWidth,center=((x.value(active.value.bucket.time) || left)+x.value.bandwidth()/2)/width.value*actualWidth;tooltipLeft.value=Math.max(8,Math.min(actualWidth-tooltip.value.offsetWidth-8,center+12));});
</script>
<template>
 <AppDataCard class="rule-traffic-card" :title="t('overview.traffic.title')" data-testid="rule-traffic-card">
  <template #title><AppIcon name="routes" class="rule-traffic-icon"/><h3>{{t('overview.traffic.title')}}</h3><AppFieldHelp :text="t('overview.traffic.help')" :label="t('overview.traffic.title')" /></template>
  <template #actions>
   <div class="rule-traffic-period">
    <AppTabBar :id="tabsId" :model-value="modelValue" :label="t('overview.traffic.period')" size="s" @update:model-value="emit('update:modelValue',$event)">
     <AppTab v-for="item in periodOptions" :key="item.value" :value="item.value" :disabled="disabled" :controls="panelId">{{t(item.key)}}</AppTab>
    </AppTabBar>
   </div>
  </template>
  <div ref="root" :id="panelId" class="rule-traffic-body" role="tabpanel" :aria-labelledby="tabsId+'-tab-'+modelValue">
   <div class="rule-traffic-summary">
    <div><strong data-testid="rule-traffic-total">{{bytes(visibleTotal)}}</strong></div>
    <div class="rule-traffic-range"><span>{{range}}</span><small v-if="startedAt">{{t('overview.traffic.since',{date:date(startedAt,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})})}}</small><small>{{t(modelValue==='day'?'overview.traffic.hourly':'overview.traffic.daily')}}</small></div>
   </div>
   <div v-if="error || available===false" class="rule-traffic-caption" role="status">{{t(error || 'overview.traffic.unavailable')}}</div>
   <div ref="chart" class="rule-traffic-chart">
    <div v-if="loading" class="rule-traffic-empty" role="status"><AppSpinner :label="t('Загрузка…')" /></div>
    <svg v-else-if="hasTraffic" :viewBox="`0 0 ${width} ${height}`" role="img" :aria-label="t('overview.traffic.title')+' · '+range" :aria-describedby="active?tooltipId:undefined" tabindex="0" @pointermove="point" @pointerdown="point" @pointerleave="$event.pointerType!=='touch' && (selected=null)" @blur="selected=null" @keydown="key">
     <g v-for="tick in yTicks" :key="tick" class="rule-traffic-grid"><line :x1="left" :x2="width-right" :y1="y(tick)" :y2="y(tick)"/><text :x="left-12" :y="y(tick)+4" text-anchor="end">{{tick===0?'0':bytes(tick)}}</text></g>
     <rect v-if="active" :x="(x(active.bucket.time) || 0)-x.step()*.1" :y="top" :width="x.step()*.92" :height="height-bottom-top" class="rule-traffic-cursor"/>
     <g v-for="(column,index) in columns" :key="column.bucket.time" class="rule-traffic-column" :data-time="column.bucket.time">
      <defs><clipPath :id="id+'-bar-'+index"><rect :x="x(column.bucket.time)" :y="y(column.total)" :width="x.bandwidth()" :height="height-bottom-y(column.total)" style="rx:var(--radius-chart-bar)"/></clipPath></defs>
      <g :clip-path="`url(#${id}-bar-${index})`">
       <rect v-for="segment in column.segments" :key="segment.rule.id" :data-rule="segment.rule.id" :x="x(column.bucket.time)" :y="y(segment.end)" :width="x.bandwidth()" :height="Math.max(0,y(segment.start)-y(segment.end))" :fill="color(segment.rule)" :opacity="highlight && highlight!==segment.rule.id?0.22:1" class="rule-traffic-segment"/>
      </g>
     </g>
     <text v-for="index in tickIndices" :key="index" :x="(x(buckets[index].time) || 0)+x.bandwidth()/2" :y="height-8" text-anchor="middle" class="rule-traffic-x-label">{{tickLabel(buckets[index])}}</text>
    </svg>
    <div v-else class="rule-traffic-empty" role="status"><AppIcon name="traffic"/><span>{{t(visible.length?'overview.traffic.empty':'overview.traffic.chooseRules')}}</span></div>
    <div v-if="active" :id="tooltipId" ref="tooltip" role="tooltip" class="rule-traffic-tooltip" :style="{left:tooltipLeft+'px'}">
     <time>{{bucketLabel(active.bucket)}}</time>
     <div v-for="rule in visible" :key="rule.id"><span><i :style="{background:color(rule)}"/>{{rule.name}}</span><b>{{bytes(value(active.bucket,rule.id))}}</b></div>
     <div class="rule-traffic-tooltip-total"><span>{{t('overview.traffic.bucketTotal')}}</span><b>{{bytes(active.total)}}</b></div>
    </div>
   </div>
   <div class="rule-traffic-legend-row" :aria-label="t('overview.traffic.legend')">
   <div ref="legend" class="rule-traffic-legend">
    <AppButton v-for="rule in visible" :key="rule.id" variant="blanc" size="s" class="rule-traffic-legend-item" :disabled="disabled" :aria-pressed="rule.aggregate?undefined:true" :title="rule.aggregate?t('overview.traffic.settings'):t('overview.traffic.hideRule',{rule:rule.name})" @click="rule.aggregate?openSettings():toggle(rule)" @pointerenter="highlight=hidden.has(rule.id)?null:rule.id" @pointerleave="highlight=null" @focus="highlight=hidden.has(rule.id)?null:rule.id" @blur="highlight=null">
     <i :style="{background:color(rule)}"/><span class="rule-traffic-rule-name">{{rule.name}}</span><span class="rule-traffic-rule-value">{{bytes(totals[rule.id])}}<small>{{share(rule)}}</small></span>
    </AppButton>
   </div>
   <div class="rule-traffic-settings-cell" :style="{height:legendRowHeight?legendRowHeight+'px':undefined}">
   <AppButton class="rule-traffic-settings" variant="blanc" size="s" icon-only :aria-label="t('overview.traffic.settings')" :title="t('overview.traffic.settings')" :disabled="disabled" @click="openSettings"><AppIcon name="settings"/></AppButton>
   </div>
   </div>
  </div>
 </AppDataCard>
 <AppDialog :open="settingsOpen" :title="t('overview.traffic.settings')" :form-state="[...hidden]" @close="closeSettings">
  <div class="rule-traffic-settings-list"><AppTable class="data-table rule-traffic-settings-table">
   <colgroup><col class="rule-traffic-check-col"/><col/></colgroup>
   <thead><tr><th class="rule-traffic-check-col"><span class="sr-only">{{t('overview.traffic.visibility')}}</span></th><th>{{t('Правило')}}</th></tr></thead>
   <tbody><tr v-for="rule in rules" :key="rule.id">
    <td class="rule-traffic-check-col toggle-cell"><AppCheckbox size="s" :disabled="saving" :model-value="!hidden.has(rule.id)" :label="rule.name" @update:model-value="setVisible(rule,$event)"/></td>
    <td class="name-cell"><span class="rule-traffic-settings-name"><i :style="{background:color(rule)}"/>{{rule.name}}</span></td>
   </tr></tbody>
  </AppTable></div>
  <template #footer><AppButton variant="secondary" :disabled="saving" @click="closeSettings">{{t('Отмена')}}</AppButton><AppButton :disabled="saving" @click="saveSettings">{{t('Сохранить')}}</AppButton></template>
 </AppDialog>
</template>
<style scoped>
.rule-traffic-card{--radius-chart-bar:4px;min-width:0}
:deep(.data-card-title){align-items:center;flex-wrap:nowrap}
.rule-traffic-icon{width:var(--space-5);height:var(--space-5);flex:none;color:var(--color-text-secondary)}
.rule-traffic-period{display:flex;align-items:center;gap:var(--space-2);min-width:0;max-width:100%}
.rule-traffic-period>:deep(.app-tabbar){min-width:0}
:global(.app-dialog-body:has(>.rule-traffic-settings-list)){padding:0}
.rule-traffic-settings-list{min-width:0}
.rule-traffic-settings-table{min-width:0;width:100%;table-layout:fixed}
.rule-traffic-settings-table .rule-traffic-check-col{width:var(--space-12);min-width:0;padding-inline:var(--space-6) 0}
.rule-traffic-settings-table .name-cell,.rule-traffic-settings-table th:last-child{padding-inline:var(--space-3) var(--space-6)}
.rule-traffic-settings-name{display:flex;align-items:center;gap:var(--space-3)}
.rule-traffic-settings-name i{width:var(--space-2);height:var(--space-2);border-radius:var(--radius-pill);flex:none}
.rule-traffic-settings-table :deep(.app-check){display:flex}
.rule-traffic-settings-table :deep(.check-label),.rule-traffic-settings-table .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.rule-traffic-body{display:grid;gap:var(--space-6);padding:0 var(--space-6) var(--space-6);min-width:0}
.rule-traffic-summary{display:flex;justify-content:space-between;align-items:flex-end;gap:var(--space-4)}
.rule-traffic-caption{display:block;color:var(--color-text-secondary);font-size:var(--font-size-body)}
.rule-traffic-summary strong{display:block;margin:0;font-size:var(--font-size-metric);font-weight:500;line-height:1.2;font-variant-numeric:tabular-nums}
.rule-traffic-range{display:grid;gap:var(--space-2);text-align:end;font-size:var(--font-size-body);color:var(--color-text-secondary)}
.rule-traffic-range small{font-size:var(--font-size-caption);color:var(--color-text-muted)}
.rule-traffic-chart{position:relative;min-width:0}
.rule-traffic-chart svg{display:block;width:100%;height:280px;overflow:visible;outline:none}
.rule-traffic-chart text{fill:var(--color-text-secondary);font-family:inherit;font-size:var(--font-size-chart-label)}
.rule-traffic-grid line{stroke:var(--color-border-subtle);stroke-width:1}
.rule-traffic-cursor{fill:var(--color-secondary-hover)}
.rule-traffic-segment{transition:opacity .12s ease}
.rule-traffic-empty{height:280px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:var(--space-4);color:var(--color-text-muted);font-size:var(--font-size-body)}
.rule-traffic-empty .app-icon{width:var(--space-8);height:var(--space-8)}
.rule-traffic-settings-cell{display:flex;align-items:center;justify-content:center}
.rule-traffic-legend-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:var(--space-4);border-top:1px solid var(--color-border-subtle);padding-top:var(--space-4)}
.rule-traffic-legend{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-2) var(--space-6);min-width:0}
.rule-traffic-legend-item{display:grid;grid-template-columns:var(--space-2) minmax(0,1fr) auto;gap:var(--space-2);height:auto;min-width:0;padding:var(--space-2);text-align:start;font-size:var(--font-size-body);font-weight:400}
.rule-traffic-legend-item.app-button.button-blanc:hover:not(:disabled){background:var(--color-secondary-hover)}
.rule-traffic-legend-item>i,.rule-traffic-tooltip i{display:inline-block;width:var(--space-2);height:var(--space-2);flex:none;border-radius:var(--radius-pill)}
.rule-traffic-rule-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rule-traffic-rule-value{display:flex;align-items:baseline;gap:var(--space-2);color:var(--color-text-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.rule-traffic-rule-value small{font-size:var(--font-size-caption);color:var(--color-text-muted)}
.rule-traffic-tooltip{position:absolute;top:var(--space-2);z-index:1;pointer-events:none;width:280px;max-width:calc(100% - var(--space-4));padding:var(--space-4);border:1px solid var(--color-border-subtle);border-radius:var(--radius-control);background:var(--color-surface);box-shadow:var(--shadow-card);font-size:var(--font-size-body);font-variant-numeric:tabular-nums}
.rule-traffic-tooltip time{display:block;color:var(--color-text-secondary);margin-bottom:var(--space-3);text-transform:capitalize}
.rule-traffic-tooltip>div{display:flex;justify-content:space-between;gap:var(--space-4);padding-block:var(--space-1)}
.rule-traffic-tooltip>div>span{display:flex;align-items:center;gap:var(--space-2);min-width:0}
.rule-traffic-tooltip b{font-weight:500;white-space:nowrap}
.rule-traffic-tooltip-total{border-top:1px solid var(--color-border-subtle);margin-top:var(--space-2);padding-top:var(--space-3)!important}
@media(max-width:900px){.rule-traffic-settings-table>tbody{display:block;padding:0}.rule-traffic-settings-table>tbody>tr{grid-template-columns:var(--space-4) minmax(0,1fr);gap:var(--space-3);padding:var(--space-3) var(--space-6);border:0;border-bottom:1px solid var(--color-border-subtle);border-radius:0;box-shadow:none;background:transparent}.rule-traffic-settings-table.data-table>tbody>tr>td.toggle-cell{justify-content:flex-start;align-self:center;padding:0}.rule-traffic-settings-table.data-table>tbody>tr>td.name-cell{padding:0}}
@media(max-width:700px){.rule-traffic-card :deep(.data-card-title){flex-basis:100%}.rule-traffic-card :deep(.data-card-actions){width:100%}.rule-traffic-period{width:fit-content}.rule-traffic-body{padding:0 var(--space-4) var(--space-4)}.rule-traffic-legend{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--space-2)}.rule-traffic-rule-value{flex-direction:column;gap:0}.rule-traffic-range{max-width:52%}}
@media(max-width:420px){.rule-traffic-period :deep(.app-tab){padding-inline:var(--space-2)}.rule-traffic-legend{grid-template-columns:minmax(0,1fr)}.rule-traffic-rule-value{flex-direction:row;gap:var(--space-2)}.rule-traffic-summary{align-items:flex-start}.rule-traffic-range{font-size:var(--font-size-caption)}}
@media(prefers-reduced-motion:reduce){.rule-traffic-segment{transition:none}}
</style>
