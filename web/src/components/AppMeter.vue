<script setup>
import {computed} from 'vue';
const props=defineProps({value:{type:Number,default:0},max:{type:Number,default:100},label:{type:String,required:true},valueText:String});
const maximum=computed(()=>Number.isFinite(props.max)&&props.max>0?props.max:1);
const current=computed(()=>Number.isFinite(props.value)?Math.max(0,Math.min(props.value,maximum.value)):0);
const percentage=computed(()=>100*current.value/maximum.value);
</script>
<template><div class="app-meter" role="meter" :aria-label="label" :aria-valuenow="current" :aria-valuemax="maximum" aria-valuemin="0" :aria-valuetext="valueText"><span class="app-meter-value" :style="{width:percentage+'%'}"/></div></template>
<style scoped>
.app-meter{display:block;width:100%;min-width:0;height:var(--space-2);background:var(--color-accent-soft);border-radius:var(--radius-pill);overflow:hidden}
.app-meter-value{display:block;height:100%;background:var(--color-primary);border-radius:0;transition:width .2s ease}
@media(prefers-reduced-motion:reduce){.app-meter-value{transition:none}}
</style>
