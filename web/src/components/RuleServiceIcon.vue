<script setup>
import {computed,ref,watch,onMounted,onBeforeUnmount} from 'vue';
import AppIcon from './AppIcon.vue';
import {firstRuleDomain,ruleFaviconUrl} from '../../../shared/rule-favicon.js';
import {ruleIconServices,serviceIconUrl} from '../../../shared/rule-icons.js';
const props=defineProps({faviconSource:{type:Function,default:import.meta.env.MODE==='demo'?null:ruleFaviconUrl},rule:{type:Object,default:()=>({})},source:{type:Function,default:import.meta.env.MODE==='demo'?(id=>import.meta.env.BASE_URL+'icons/'+id+'.svg'):serviceIconUrl}});
const element=ref(null),visible=ref(false);
let observer,idle;
function deferImages(){
 observer?.disconnect();
 if(idle!==undefined || visible.value)return;
 idle=globalThis.requestIdleCallback?requestIdleCallback(()=>{visible.value=true;},{timeout:1500}):setTimeout(()=>{visible.value=true;},0);
}
onMounted(()=>{if(!globalThis.IntersectionObserver){deferImages();return;}observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))deferImages();},{rootMargin:'160px'});observer.observe(element.value);});
onBeforeUnmount(()=>{observer?.disconnect();if(idle!==undefined){if(globalThis.cancelIdleCallback)cancelIdleCallback(idle);else clearTimeout(idle);}});
const services=computed(()=>ruleIconServices(props.rule)),failed=ref(new Set());
const domain=computed(()=>visible.value?firstRuleDomain(props.rule):null);
watch(()=>services.value.map(row=>row.key).join('|')+'|'+(services.value.some(row=>row.icon)?'':domain.value),()=>{failed.value=new Set();});
const cells=computed(()=>{
 const known=services.value.filter(row=>row.icon && !failed.value.has(row.key)),missing=services.value.some(row=>!row.icon || failed.value.has(row.key));
 if(known.length)return [...known.slice(0,missing?3:4),...(missing?[{key:'unknown',icon:null}]:[])];
 const key='favicon:'+domain.value;
 return domain.value && props.faviconSource && !failed.value.has(key)?[{key,icon:null,favicon:domain.value}]:[{key:'unknown',icon:null}];
});
const imageSource=row=>row.favicon?props.faviconSource(row.favicon):props.source(row.icon);
const grouped=computed(()=>cells.value.length>1);
const tint=computed(()=>{let hash=0;for(const c of String(props.rule.id || props.rule.name || 'rule'))hash=(hash*31+c.charCodeAt(0))>>>0;return `var(${['--chart-blue','--chart-teal','--chart-violet','--chart-amber'][hash%4]})`;});
function unavailable(key){failed.value=new Set([...failed.value,key]);}
</script>
<template><span ref="element" class="rule-service-icon" :class="{'is-group':grouped,'is-placeholder':cells.every(row=>!row.icon && !row.favicon)}" :style="{'--rule-icon-tint':tint}" aria-hidden="true"><span v-for="row in cells" :key="row.key" class="rule-service-icon-cell" :class="{'is-missing':!row.icon && !row.favicon || failed.has(row.key),'is-monochrome':visible && row.icon?.startsWith('simple-icons--')}" :style="visible && row.icon?.startsWith('simple-icons--')?{'--rule-icon-mask':`url('${source(row.icon)}')`}:undefined"><img v-if="visible && (row.icon || row.favicon) && !failed.has(row.key)" :src="imageSource(row)" width="26" height="26" :crossorigin="row.icon?.startsWith('simple-icons--')?'anonymous':undefined" alt="" loading="lazy" decoding="async" fetchpriority="low" @error="unavailable(row.key)"/><AppIcon v-else-if="!row.icon && !row.favicon" name="language"/></span></span></template>
<style scoped>
.rule-service-icon{display:inline-grid;flex:none;width:var(--space-10);height:var(--space-10);border-radius:var(--radius-control);--rule-icon-base:var(--color-white);background:var(--rule-icon-base);box-shadow:var(--shadow-control);overflow:hidden;vertical-align:middle}
.rule-service-icon-cell{display:flex;align-items:center;justify-content:center;min-width:0;min-height:0;padding:0}
.rule-service-icon img{width:26px;height:26px;max-width:100%;max-height:100%;object-fit:contain;display:block}
.rule-service-icon.is-group,.rule-service-icon.is-placeholder{background:color-mix(in srgb,var(--rule-icon-tint) 18%,var(--rule-icon-base))}
.rule-service-icon.is-group{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:calc(var(--space-1)/2);padding:var(--space-1)}
.is-group .rule-service-icon-cell{padding:0}
.rule-service-icon .app-icon{width:24px;height:24px;max-width:100%;max-height:100%;color:color-mix(in srgb,var(--rule-icon-tint) 65%,black)}

:global(:root[data-theme="dark"] .rule-service-icon){background:var(--color-secondary-active)}
:global(:root[data-theme="dark"] .rule-service-icon .app-icon){color:var(--color-on-secondary)}
:global(:root[data-theme="dark"] .rule-service-icon-cell.is-monochrome){background-color:var(--color-on-secondary);mask-image:var(--rule-icon-mask);mask-mode:alpha;mask-size:26px 26px;mask-repeat:no-repeat;mask-position:center}
:global(:root[data-theme="dark"] .rule-service-icon.is-group .rule-service-icon-cell.is-monochrome){mask-size:contain}
:global(:root[data-theme="dark"] .rule-service-icon-cell.is-monochrome img){opacity:0}
</style>
