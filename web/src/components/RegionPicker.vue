<script setup>
import {computed,ref,watch} from 'vue';
import {geographyOptions,regionCountries} from '../../../shared/geography.js';
import {usePreferences} from '../preferences.js';
import AppTagInput from './AppTagInput.vue';
import AppAccordion from './AppAccordion.vue';
const props=defineProps({modelValue:{type:Array,default:()=>[]},disabled:Boolean});
const emit=defineEmits(['update:modelValue']);
const {t,locale}=usePreferences(),expanded=ref(false);
const options=computed(()=>geographyOptions(locale.value).map(row=>({...row,label:row.kind==='region'?row.label+' · '+t('Region'):row.label})).sort((a,b)=>(a.kind==='region'?0:1)-(b.kind==='region'?0:1) || a.label.localeCompare(b.label,locale.value)));
const selectedRegions=computed(()=>props.modelValue.filter(id=>id.startsWith('region:')).map(id=>({id,label:options.value.find(row=>row.value===id)?.label,countries:(regionCountries[id.slice(7)] || []).map(code=>geographyOptions(locale.value).find(row=>row.value==='country:'+code)?.label || code).sort((a,b)=>a.localeCompare(b,locale.value))})));
watch(()=>props.modelValue,()=>{if(!selectedRegions.value.length)expanded.value=false;});
</script>
<template>
 <label>{{t('Countries and regions')}}<AppTagInput :model-value="modelValue" :options="options" :label="t('Countries and regions')" :disabled="disabled" :max-tags="64" @update:model-value="emit('update:modelValue',$event)" /></label>
 <AppAccordion v-if="selectedRegions.length" v-model:open="expanded" :title="t('Countries in selected regions')"><div class="form-section"><div v-for="region in selectedRegions" :key="region.id" class="region-country-list"><strong>{{region.label}}</strong><span>{{region.countries.join(', ')}}</span></div></div></AppAccordion>
</template>
<style scoped>
.region-country-list{display:grid;gap:var(--space-2)}
</style>
