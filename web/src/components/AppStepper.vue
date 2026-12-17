<script setup>
import {computed} from 'vue';
import AppIcon from './AppIcon.vue';
import {usePreferences} from '../preferences.js';
const props=defineProps({
 modelValue:{type:String,required:true},
 steps:{type:Array,required:true},
 label:{type:String,default:''},
 orientation:{type:String,default:'horizontal',validator:value=>['horizontal','vertical'].includes(value)},
 interactive:Boolean,
 disabled:Boolean,
});
const emit=defineEmits(['update:modelValue']);
const {t}=usePreferences();
const current=computed(()=>props.steps.findIndex(step=>step.id===props.modelValue));
const active=computed(()=>props.steps[current.value]);
function state(step,index){return step.status==='error'?'error':index===current.value?'current':index<current.value?'complete':'upcoming';}
function selectable(index){return props.interactive && !props.disabled && !props.steps[index]?.disabled && index<current.value;}
function select(index){if(selectable(index))emit('update:modelValue',props.steps[index].id);}
</script>
<template>
 <nav class="app-stepper" :class="{'is-vertical':orientation==='vertical'}" :aria-label="label || t('stepper.label')">
  <div v-if="active" class="stepper-compact" aria-hidden="true"><span>{{t('stepper.count',{current:current+1,total:steps.length})}}</span><strong>{{active.label}}</strong></div>
  <ol class="stepper-track">
   <li v-for="(step,index) in steps" :key="step.id" class="stepper-item" :class="'stepper-'+state(step,index)">
    <component :is="interactive?'button':'div'" :type="interactive?'button':undefined" class="stepper-control" :disabled="interactive && !selectable(index)" :aria-current="index===current?'step':undefined" :aria-label="[step.label,t('stepper.'+state(step,index))].join(' · ')" @click="select(index)">
     <span class="stepper-marker" aria-hidden="true"><AppIcon v-if="state(step,index)==='complete'" name="check"/><AppIcon v-else-if="state(step,index)==='error'" name="warning"/><span v-else>{{index+1}}</span></span>
     <span class="stepper-copy"><span class="stepper-title">{{step.label}}</span><span v-if="step.description" class="stepper-description">{{step.description}}</span></span>
    </component>
   </li>
  </ol>
 </nav>
</template>
<style scoped>
.app-stepper{--stepper-completed-line:color-mix(in srgb,var(--color-primary) 35%,var(--color-surface));display:block;margin:0;padding:0;min-width:0}
.stepper-track{display:flex;list-style:none;margin:0;padding:0;gap:0}
.stepper-item{position:relative;flex:1;min-width:0}
.stepper-item:not(:last-child)::after{content:'';position:absolute;z-index:0;top:calc(var(--space-4) - 1px);inset-inline-start:50%;width:100%;height:2px;background:var(--color-border-subtle)}
.stepper-item.stepper-complete::after{background:var(--stepper-completed-line)}
.stepper-control{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:var(--space-3);width:100%;margin:0;padding:0 var(--space-1);border:0;background:none;color:var(--color-text-secondary);font:inherit;text-align:center;box-shadow:none;border-radius:var(--radius-control)}
button.stepper-control{min-height:0;cursor:pointer}button.stepper-control:disabled{opacity:1;cursor:default}button.stepper-control:hover:not(:disabled){background:none;color:var(--color-primary);filter:none}button.stepper-control:focus-visible{outline:2px solid var(--color-primary);outline-offset:var(--space-1)}
.stepper-marker{display:grid;place-items:center;line-height:1;flex:none;width:var(--space-8);height:var(--space-8);box-sizing:border-box;border:2px solid var(--color-border);border-radius:var(--radius-pill);background:var(--color-surface);font-size:var(--font-size-body);font-weight:500;transition:background .18s,color .18s,border-color .18s}
.stepper-control span{margin:0}
.stepper-marker>span{display:block;margin:0;line-height:1}
.stepper-marker .app-icon{width:var(--space-4);height:var(--space-4)}
.stepper-copy{display:grid;gap:var(--space-1);min-width:0}.stepper-title{display:block;font-size:var(--font-size-body);line-height:1.4;overflow-wrap:anywhere}.stepper-description{display:block;font-size:var(--font-size-caption);line-height:1.4;color:var(--color-text-secondary)}
.stepper-current .stepper-marker{background:var(--color-primary);border-color:var(--color-primary);color:var(--color-on-accent)}.stepper-current .stepper-title{color:var(--color-text-primary);font-weight:500}
.stepper-complete .stepper-marker{background:var(--color-accent-soft);border-color:var(--stepper-completed-line);color:var(--color-primary)}.stepper-error .stepper-marker{background:var(--color-critical-surface);border-color:transparent;color:var(--color-critical-text)}.stepper-error .stepper-title{color:var(--color-critical-text)}
.stepper-compact{display:none}
.is-vertical .stepper-track{flex-direction:column}
.is-vertical .stepper-item{flex:none;padding-block-end:var(--space-6)}.is-vertical .stepper-item:last-child{padding-block-end:0}
.is-vertical .stepper-item:not(:last-child)::after{top:var(--space-4);inset-inline-start:calc(var(--space-4) - 1px);width:2px;height:100%}
.is-vertical .stepper-control{flex-direction:row;justify-content:flex-start;align-items:flex-start;gap:var(--space-3);padding:0;text-align:start}
.is-vertical .stepper-copy{padding-block-start:calc((var(--space-8) - var(--font-size-body) * 1.4)/2)}
@media(max-width:600px){.app-stepper:not(.is-vertical) .stepper-compact{display:flex;justify-content:space-between;align-items:baseline;gap:var(--space-4);margin-bottom:var(--space-4);font-size:var(--font-size-body);color:var(--color-text-secondary)}.stepper-compact strong{color:var(--color-text-primary);font-weight:500;text-align:end}.app-stepper:not(.is-vertical) .stepper-copy{display:none}.app-stepper:not(.is-vertical) .stepper-control{padding:0}}
@media(prefers-reduced-motion:reduce){.stepper-marker{transition:none}}
</style>
