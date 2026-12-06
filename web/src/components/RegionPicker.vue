<script setup>
import {computed,ref,watch} from 'vue';
import {geographyOptions,regionCountries} from '../../../shared/geography.js';
import {usePreferences} from '../preferences.js';
import AppTagInput from './AppTagInput.vue';
import AppTextarea from './AppTextarea.vue';
import AppButton from './AppButton.vue';
import AppIcon from './AppIcon.vue';
const props=defineProps({modelValue:{type:Array,default:()=>[]},disabled:Boolean});
const emit=defineEmits(['update:modelValue']);
const {t,locale}=usePreferences(),preview=ref(false);
const options=computed(()=>geographyOptions(locale.value).map(row=>({...row,label:row.kind==='region'?row.label+' · '+t('Region'):row.label})).sort((a,b)=>(a.kind==='region'?0:1)-(b.kind==='region'?0:1) || a.label.localeCompare(b.label,locale.value)));
const text=computed(()=>props.modelValue.map(id=>{
 const label=options.value.find(row=>row.value===id)?.label || id;
 if(!id.startsWith('region:'))return label;
 const countries=(regionCountries[id.slice(7)] || []).map(code=>options.value.find(row=>row.value==='country:'+code)?.label || code).sort((a,b)=>a.localeCompare(b,locale.value));
 return [label,...countries].join('\n');
}).join('\n\n'));
watch(()=>props.disabled,()=>{preview.value=false;});
</script>
<template>
 <label>{{t('Countries and regions')}}
  <AppTextarea v-if="preview" :model-value="text" :rows="7" readonly :aria-label="t('Countries and regions')" data-testid="region-preview" action-icon="mdiTagMultiple" :action-label="t('Edit location tags')" @action="preview=false" />
  <AppTagInput v-else :model-value="modelValue" :options="options" :label="t('Countries and regions')" :disabled="disabled" :max-tags="64" suffix-align="start" @update:model-value="emit('update:modelValue',$event)">
   <template #suffix><AppButton variant="blanc" size="s" icon-only :aria-label="t('Preview countries and regions')" :title="t('Preview countries and regions')" :disabled="disabled" @click.stop="preview=true"><AppIcon name="mdiCardTextOutline" /></AppButton></template>
  </AppTagInput>
 </label>
</template>
