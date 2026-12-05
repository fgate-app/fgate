<script setup>
import {computed,nextTick,ref,watch} from 'vue';
import AppButton from './AppButton.vue';
import AppIcon from './AppIcon.vue';
import AppPopupList from './AppPopupList.vue';
import {useHelpPopupEvents} from '../composables/useHelpPopupEvents.js';
import {placeHelpPopup} from '../lib/help-popup.js';
import {sectionHelp} from '../lib/section-help.js';
import {usePreferences} from '../preferences.js';
const props=defineProps({page:{type:String,required:true}});
const {t,locale}=usePreferences();
const sections=computed(()=>sectionHelp[props.page] || []);
const open=ref(false),trigger=ref(),popup=ref(),content=ref(),position=ref({});
function place(element=popup.value?.element){if(open.value && element instanceof HTMLElement)position.value=placeHelpPopup(trigger.value?.$el,element,{maxHeightRatio:.65}) || {};}
function reposition(event){if(event?.target instanceof Node && popup.value?.element?.contains(event.target))return;place();}
async function toggle(){
 open.value=!open.value;
 if(open.value){place();await nextTick();place();content.value?.focus({preventScroll:true});}
}
function outside(event){if(!trigger.value?.$el.contains(event.target) && !popup.value?.element?.contains(event.target))open.value=false;}
function escape(event){if(open.value && event.key==='Escape'){event.preventDefault();event.stopPropagation();open.value=false;trigger.value?.$el.focus({preventScroll:true});}}
watch([locale,()=>props.page],async()=>{await nextTick();place();});
useHelpPopupEvents({outside,escape,reposition});
</script>
<template>
 <template v-if="sections.length">
  <AppButton ref="trigger" class="section-help-trigger" variant="blanc" size="s" icon-only data-testid="section-help" :aria-label="t('sectionHelp.label')" :title="t('sectionHelp.label')" :aria-expanded="open" aria-haspopup="dialog" @click="toggle"><AppIcon name="help" /></AppButton>
  <AppPopupList ref="popup" :open="open" class="user-popup section-help-popup" data-testid="section-help-popup" role="dialog" tabindex="-1" :aria-label="t('sectionHelp.label')" :style="position" :upward="position['--popup-flip']==='1'" @prepare="place">
   <template #content><div ref="content" class="section-help-content" role="dialog" tabindex="-1" :aria-label="t('sectionHelp.label')"><section v-for="item in sections" :key="item.text"><h2 v-if="item.title">{{t(item.title)}}</h2><p>{{t('sectionHelp.'+item.text)}}</p></section></div></template>
  </AppPopupList>
 </template>
</template>
<style>
.section-help-trigger{transform:translate(-4px,3px)}
.section-help-trigger .app-icon{opacity:.45;transition:opacity .15s}
.section-help-trigger:hover .app-icon,.section-help-trigger:focus-visible .app-icon{opacity:.8}
.popup-list.section-help-popup{padding:0;font-size:var(--font-size-body)}
.section-help-content{display:grid;gap:var(--space-4);padding:var(--space-5)}
.section-help-content section{margin:0;display:grid;gap:var(--space-2)}
.section-help-content h2{margin:0;font-size:var(--font-size-body);font-weight:500;line-height:1.5;color:var(--color-text-primary)}
.section-help-content p{margin:0;font-size:var(--font-size-body);line-height:1.6;color:var(--color-text-secondary);overflow-wrap:anywhere}
</style>
