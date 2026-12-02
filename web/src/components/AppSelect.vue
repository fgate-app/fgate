<script setup>
import {popupSelection} from '../lib/popup-selection.js';
import {usesTouchInput} from '../lib/mobile-input.js';
const optionEvents=popupSelection(choose);
import { ref, computed, nextTick, watch, onMounted, onUnmounted, useId } from 'vue';
import { mdiChevronDown, mdiCheck } from '@mdi/js';
import {popupPlacement,usePopupViewport,usePopupBlur} from '../lib/popup-viewport.js';
import AppPopupList from './AppPopupList.vue';
import { usePreferences } from '../preferences.js';
import { useProgressiveList } from '../lib/progressive.js';
defineOptions({inheritAttrs:false});
const props=defineProps({size:{type:String,default:'m',validator:v=>['m','s'].includes(v)},modelValue:String,popupAnchor:Object,options:{type:Array,default:()=>[]},editable:Boolean,searchable:{type:Boolean,default:undefined},minSearchLength:{type:Number,default:0},hideChevron:Boolean,disabled:Boolean,label:String,placeholder:String});
const emit=defineEmits(['update:modelValue','select']);
const {t}=usePreferences();
const root=ref(),input=ref(),popupView=ref(),open=ref(false),query=ref(''),active=ref(-1),position=ref({}),teleportTarget=ref('body');
const popup=computed(()=>popupView.value?.element);
const id=useId(),listId=id+'-list';
// Count source options, not filtered rows; dynamic callers can force search.
const canSearch=computed(()=>props.editable || (props.searchable ?? props.options.length>=10));
const touchInput=usesTouchInput(),searchActive=ref(false);
const readOnly=computed(()=>!canSearch.value || (touchInput && !props.editable && !searchActive.value));
const selected=computed(()=>props.options.find(o=>o.value===props.modelValue));
const filtered=computed(()=>{const q=query.value.trim().toLocaleLowerCase(),rows=props.options.filter(o=>String(o.searchText ?? o.label).toLocaleLowerCase().includes(q));const rank=o=>q && o.searchAliases?.some(alias=>String(alias).toLocaleLowerCase()===q)?0:1;return rows.sort((a,b)=>rank(a)-rank(b));});
const {visible,ensure,onScroll}=useProgressiveList(filtered);
watch(active,index=>ensure(index));
function place(){
 if(!open.value || !root.value)return;
 let anchor=root.value;
 if(props.popupAnchor){const field=props.popupAnchor.getBoundingClientRect(),control=root.value.getBoundingClientRect();anchor={getBoundingClientRect:()=>({left:field.left,right:field.right,width:field.width,top:control.top,bottom:control.bottom})};}
 position.value=popupPlacement(anchor,Math.max(44,filtered.value.length*44));
}
usePopupViewport(place);
const keepPopup=usePopupBlur(()=>popup.value,event=>{if(!open.value)return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();}close();});
function blur(event){if(!root.value?.contains(event.relatedTarget) && !keepPopup(event))close();}
function focusControl(){if(!touchInput && canSearch.value)input.value?.focus({preventScroll:true});else root.value?.focus({preventScroll:true});}
function pointerdown(event){
 if(touchInput && !props.editable && canSearch.value && open.value){searchActive.value=true;nextTick(()=>input.value?.focus({preventScroll:true}));return;}
 if(!readOnly.value)return;event.preventDefault();document.activeElement?.blur?.();
}
function popupHost(){teleportTarget.value=root.value?.closest('dialog')?.querySelector('[data-popup-host]') || 'body';}
async function show(){if(props.disabled || open.value || (props.editable && String(props.modelValue || '').trim().length<props.minSearchLength))return;popupHost();query.value=props.editable?(props.modelValue || ''):'';open.value=true;active.value=filtered.value.findIndex(o=>o.value===props.modelValue && !o.disabled);if(active.value<0)active.value=filtered.value.findIndex(o=>!o.disabled);place();await nextTick();focusControl();scrollActive();}
function close(){open.value=false;query.value='';searchActive.value=false;if(touchInput && document.activeElement===input.value)input.value.blur();}
function choose(option){if(!option || option.disabled)return;emit('update:modelValue',option.value);emit('select',option);close();focusControl();}
function scrollActive(){nextTick(()=>document.getElementById(id+'-option-'+active.value)?.scrollIntoView({block:'nearest'}));}
function move(step){const options=filtered.value;if(!options.length)return;let index=active.value;for(let n=0;n<options.length;n++){index=(index+step+options.length)%options.length;if(!options[index].disabled){active.value=index;scrollActive();return;}}}
function keydown(event){if(event.isComposing)return;if(!props.editable && !open.value && event.key.length===1 && !event.ctrlKey && !event.metaKey && !event.altKey){event.preventDefault();show();if(canSearch.value){query.value=event.key;active.value=filtered.value.findIndex(o=>!o.disabled);}else active.value=filtered.value.findIndex(o=>!o.disabled && String(o.label).toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()));place();scrollActive();return;}if(event.key==='Escape'){if(open.value){event.preventDefault();event.stopPropagation();close();}return;}if(event.key==='Tab'){close();return;}if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();if(!open.value)show();else move(event.key==='ArrowDown'?1:-1);return;}if(event.key==='Enter'){event.preventDefault();if(open.value)choose(filtered.value[active.value]);else show();return;}if(open.value && ['Home','End'].includes(event.key)){event.preventDefault();const indices=filtered.value.map((o,i)=>!o.disabled?i:-1).filter(i=>i>=0);active.value=event.key==='Home'?indices[0]:indices.at(-1);scrollActive();}}
function search(event){popupHost();query.value=event.target.value;open.value=query.value.trim().length>=props.minSearchLength;if(props.editable)emit('update:modelValue',query.value);active.value=filtered.value.findIndex(o=>!o.disabled);place();}
function outside(event){if(!root.value?.contains(event.target) && !popup.value?.contains(event.target))close();}
watch(()=>props.disabled,value=>{if(value)close();});
watch(filtered,()=>{place();});
onMounted(()=>{document.addEventListener('pointerdown',outside);});
onUnmounted(()=>{document.removeEventListener('pointerdown',outside);});
</script>
<template><div ref="root" tabindex="-1" @keydown.self="keydown" class="custom-select" :class="[{disabled,open},'control-'+size]"><input ref="input" v-bind="$attrs" class="select-input" :class="['control-'+size,{'editable-input':editable}]" role="combobox" :readonly="readOnly" :inputmode="readOnly?'none':undefined" type="text" autocomplete="off" :disabled="disabled" :aria-label="label || $attrs['aria-label']" :aria-autocomplete="canSearch?'list':'none'" aria-haspopup="listbox" :aria-expanded="open" :aria-controls="open?listId:undefined" :aria-activedescendant="open && active>=0?id+'-option-'+active:undefined" :value="open && canSearch?query:(editable?(modelValue || ''):(selected?.label || ''))" :placeholder="open && canSearch && !editable?t('Поиск…'):placeholder" @pointerdown="pointerdown" @click="show" @focus="editable && show()" @keydown="keydown" @input="search" @blur="blur"/><span v-if="!editable && !hideChevron" class="select-chevron" aria-hidden="true" @pointerdown.prevent @click="open?close():show()"><svg viewBox="0 0 24 24"><path :d="mdiChevronDown" fill="currentColor"/></svg></span><AppPopupList :open="open" ref="popupView" :to="teleportTarget" :style="position" :upward="position['--popup-flip']==='1'" :list-id="listId" :label="label || $attrs['aria-label']" :empty-text="!filtered.length?t('Нет результатов'):undefined" @scroll="onScroll" @keydown="keydown"><li v-for="(option,index) in visible" :id="id+'-option-'+index" :key="option.value" role="option" :aria-selected="option.value===modelValue" :aria-disabled="!!option.disabled" :class="{highlighted:index===active,disabled:option.disabled}" v-on="optionEvents(option,()=>!option.disabled && (active=index))"><span>{{option.label}}</span><svg v-if="option.value===modelValue" viewBox="0 0 24 24" aria-hidden="true"><path :d="mdiCheck" fill="currentColor"/></svg></li></AppPopupList></div></template>

<style scoped>
.editable-input{cursor:text;padding-inline:var(--space-3)}
</style>
