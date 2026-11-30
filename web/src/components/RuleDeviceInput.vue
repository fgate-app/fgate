<script setup>
import {computed,ref,watch} from 'vue';
import AppTagInput from './AppTagInput.vue';
import {usePreferences} from '../preferences.js';
import {useFormFeedback} from '../composables/useFormFeedback.js';
const props=defineProps({modelValue:{type:Array,default:()=>[]},api:Function,active:Boolean,disabled:Boolean});
const emit=defineEmits(['update:modelValue']);const {t}=usePreferences(),{reportError}=useFormFeedback(),clients=ref([]),query=ref('');
watch(()=>props.active,async(open,previous,onCleanup)=>{let current=true;onCleanup(()=>{current=false;});clients.value=[];query.value='';if(!open)return;try{const result=await props.api?.('clients');if(current)clients.value=result?.clients || [];}catch(error){if(current)reportError(error);}},{immediate:true});
const options=computed(()=>[...new Map(clients.value.filter(c=>c.staticIp || c.online===true || (c.online==null && c.expiresAt>Date.now())).map(c=>{const ip=c.staticIp || c.ip;return [ip,{value:ip,label:[c.hostname,ip].filter(Boolean).join(' · ')}];})).values()].filter(c=>c.value));
const suggestions=computed(()=>options.value.filter(c=>!props.modelValue.includes(c.value) && c.label.toLowerCase().includes(query.value.trim().toLowerCase())));
</script>
<template>
 <AppTagInput :model-value="modelValue" :disabled="disabled" :label="t('Devices')" :placeholder="t('All devices')" :tag-meta="options" suggest-on-focus :suggestions="suggestions" @search="query=$event" @suggestion="emit('update:modelValue',[...new Set([...modelValue,$event.value])])" @update:model-value="emit('update:modelValue',$event)" />
</template>
