<script setup>
import {nextTick,onMounted,onBeforeUnmount,ref,watch} from 'vue';
import {usePreferences} from '../preferences.js';
import AppTableValue from './AppTableValue.vue';
const props=defineProps({items:{type:Array,default:()=>[]}});
const {t}=usePreferences();
const root=ref(null),measure=ref(null),visible=ref(0);
let observer,alive=true;
function fit(){
 if(!root.value || !measure.value)return;
 const width=root.value.getBoundingClientRect().width;if(!width)return;
 const probe=measure.value;probe.style.width=width+'px';
 const limit=parseFloat(getComputedStyle(probe).lineHeight)*2+1;
 const fits=count=>{
  probe.replaceChildren(document.createTextNode(props.items.slice(0,count).join(', ')));
  if(count<props.items.length){if(count)probe.append(document.createTextNode(', '));const more=document.createElement('span');more.style.whiteSpace='nowrap';more.textContent=t('tableList.more',{count:props.items.length-count});probe.append(more);}
  return probe.getBoundingClientRect().height<=limit;
 };
 if(fits(props.items.length)){visible.value=props.items.length;return;}
 let low=0,high=props.items.length;
 while(low<high){const mid=Math.ceil((low+high)/2);if(fits(mid))low=mid;else high=mid-1;}
 visible.value=low;
}
watch(()=>[props.items,t('tableList.more',{count:1})],()=>nextTick(fit),{deep:true});
onMounted(()=>{observer=new ResizeObserver(fit);observer.observe(root.value);fit();document.fonts?.ready.then(()=>{if(alive)fit();});});
onBeforeUnmount(()=>{alive=false;observer?.disconnect();});
</script>
<template>
 <span ref="root" class="table-list" :title="items.join(', ')">
  <AppTableValue v-if="!items.length" />
  <span v-else class="table-list-content">{{items.slice(0,visible).join(', ')}}<template v-if="visible<items.length"><template v-if="visible">, </template><span class="table-list-more">{{t('tableList.more',{count:items.length-visible})}}</span></template></span>
  <span ref="measure" class="table-list-measure" aria-hidden="true" />
 </span>
</template>
<style scoped>
.table-list{display:block;min-width:0;line-height:1.4;overflow-wrap:anywhere}
.table-list-more{white-space:nowrap}
.table-list-measure{position:fixed;visibility:hidden;pointer-events:none;inset:0 auto auto 0;line-height:inherit;font:inherit;overflow-wrap:inherit}
</style>
