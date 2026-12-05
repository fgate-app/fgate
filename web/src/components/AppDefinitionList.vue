<script setup>
defineProps({
 items:{type:Array,default:()=>[]},
 direction:{type:String,default:'horizontal',validator:value=>['horizontal','vertical'].includes(value)},
});
const hasValue=value=>value!==null && value!==undefined && value!=='';
</script>
<template>
 <dl class="app-definition-list" :class="{'is-vertical':direction==='vertical'}">
  <div v-for="(item,index) in items" :key="item.id ?? index" class="definition-row">
   <dt class="definition-term"><span><slot name="label" :item="item" :index="index">{{item.label}}</slot></span></dt>
   <dd class="definition-value"><slot name="value" :item="item" :index="index">{{hasValue(item.value)?item.value:'—'}}</slot></dd>
  </div>
 </dl>
</template>
<style scoped>
.app-definition-list{container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:var(--space-3) var(--space-3);margin:0;padding:0;font-size:var(--font-size-body);font-weight:400;line-height:1.5}
.definition-row{display:grid;grid-template-columns:subgrid;grid-column:1 / -1;align-items:baseline;min-width:0;margin:0;padding:0}
.definition-term{display:flex;align-items:baseline;gap:var(--space-1);min-width:0;margin:0;color:var(--color-text-secondary);overflow-wrap:anywhere}
.definition-term>span{min-width:0}
.definition-term::after{content:'';flex:1;min-width:var(--space-4);height:1px;background:repeating-linear-gradient(to right,color-mix(in srgb,var(--color-text-secondary) 55%,transparent) 0 1px,transparent 1px 3px);transform:translateY(-.2em)}
.definition-value{min-width:0;margin:0;color:var(--color-text-primary);overflow-wrap:anywhere}
.is-vertical{grid-template-columns:minmax(0,1fr)}
.is-vertical>.definition-row{grid-template-columns:minmax(0,1fr);gap:var(--space-1)}
.is-vertical .definition-term::after{display:none}
@media(max-width:600px){.definition-row{grid-template-columns:minmax(0,1fr);gap:var(--space-1)}.definition-term::after{display:none}}
@container(max-width:28rem){.definition-row{grid-template-columns:minmax(0,1fr);gap:var(--space-1)}.definition-term::after{display:none}}
</style>
