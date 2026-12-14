<script setup>
import {computed} from 'vue';
import AppFieldHelp from './AppFieldHelp.vue';
import {usePreferences} from '../preferences.js';
const props=defineProps({notices:{type:Array,default:()=>[]},text:{type:String,default:''},testId:{type:String,default:'connection-warning'}}),{t}=usePreferences();
const helpText=computed(()=>[...new Set([...props.notices.map(row=>t('connectionWarning.'+row.code,row.params)),props.text].filter(Boolean))].join('\n\n'));
</script>
<template><AppFieldHelp v-if="notices.length || text" icon="warning" hover :label="t('connectionWarning.label')" :text="helpText" :data-testid="testId" /></template>
