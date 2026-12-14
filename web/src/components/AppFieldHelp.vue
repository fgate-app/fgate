<script setup>
import {usesTouchInput} from '../lib/mobile-input.js';
import {nextTick,onBeforeUnmount,ref,useId,watch} from 'vue';
import AppButton from './AppButton.vue';
import AppIcon from './AppIcon.vue';
import AppPopupList from './AppPopupList.vue';
import {useHelpPopupEvents} from '../composables/useHelpPopupEvents.js';
import {placeHelpPopup} from '../lib/help-popup.js';
import {usePreferences} from '../preferences.js';
defineOptions({inheritAttrs:false});
const props=defineProps({text:{type:String,required:true},label:String,icon:{type:String,default:'help'},hover:Boolean});
let hideTimer;
const {t}=usePreferences(),id=useId(),open=ref(false),trigger=ref(),popup=ref(),position=ref({}),host=ref('body');
function place(element=popup.value?.element){if(open.value && element instanceof HTMLElement)position.value=placeHelpPopup(trigger.value?.$el,element) || {};}
function reposition(event){if(event?.target instanceof Node && popup.value?.element?.contains(event.target))return;place();}
async function show(){host.value=trigger.value?.$el.closest('dialog')?.querySelector('[data-popup-host]') || 'body';open.value=true;await nextTick();place();}
function hide(){clearTimeout(hideTimer);open.value=false;}
function keepOpen(){clearTimeout(hideTimer);}
function hoverEnter(){clearTimeout(hideTimer);if(props.hover && !usesTouchInput())show();}
function hoverLeave(){if(props.hover)hideTimer=setTimeout(hide,120);}
function toggle(event){if(props.hover && event.pointerType==='mouse')show();else if(open.value)hide();else show();}
function focus(event){if(props.hover && event.target.matches(':focus-visible'))show();}
function outside(event){if(!trigger.value?.$el.contains(event.target) && !popup.value?.element?.contains(event.target))hide();}
function escape(event){if(open.value && event.key==='Escape'){event.preventDefault();hide();event.stopPropagation();}}
watch(()=>props.text,async()=>{await nextTick();place();});
useHelpPopupEvents({outside,escape,reposition});
onBeforeUnmount(hide);
</script>
<template>
 <AppButton v-bind="$attrs" ref="trigger" :class="['field-help-trigger',{'is-warning':icon==='warning'}]" @pointerenter="hoverEnter" @pointerleave="hoverLeave" @focus="focus" variant="blanc" size="s" icon-only :aria-label="label?t('Help for {label}',{label}):t('sectionHelp.label')" :aria-describedby="open?id:undefined" :aria-expanded="open" @click.stop.prevent="toggle"><AppIcon :name="icon" /></AppButton>
 <AppPopupList ref="popup" :to="host" :open="open" class="field-help-popup" @pointerenter="keepOpen" @pointerleave="hoverLeave" :style="position" :upward="position['--popup-flip']==='1'" @prepare="place">
  <template #content><div :id="id" role="tooltip" class="field-help-content">{{props.text}}</div></template>
 </AppPopupList>
</template>
<style>
.field-help-trigger.is-warning .app-icon{opacity:1;color:var(--color-danger)}
.field-help-trigger{vertical-align:middle;flex-shrink:0}
.field-help-trigger .app-icon{opacity:.45;transition:opacity .15s}
.field-help-trigger:hover .app-icon,.field-help-trigger:focus-visible .app-icon{opacity:.8}
.field-help-content{padding:var(--space-5);font-size:var(--font-size-body);line-height:1.6;color:var(--color-text-secondary);overflow-wrap:anywhere;white-space:pre-line}
.field-label{display:inline-flex;align-items:center;gap:var(--space-1);align-self:start;justify-self:start;min-width:0}
</style>
