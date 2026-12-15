<script setup>
import RuleTrafficCard from './RuleTrafficCard.vue';
import {useRuleTraffic} from '../composables/useRuleTraffic.js';
import {useFormFeedback} from '../composables/useFormFeedback.js';
const props=defineProps({api:{type:Function,required:true},userId:{type:String,required:true}});
const {preferences,ready,history,periods,loading,error,save}=useRuleTraffic((...args)=>props.api(...args),()=>props.userId),{reportError}=useFormFeedback();
async function period(value){try{await save({period:value});}catch(failure){if(failure.name!=='AbortError')reportError(failure.message);}}
</script>
<template>
 <RuleTrafficCard :rules="history?.rules || []" :periods="periods" :model-value="preferences.period" :hidden-rule-ids="preferences.hiddenRuleIds" :persist-visibility="ids=>save({hiddenRuleIds:ids})" :disabled="!ready" :loading="loading" :error="error" :started-at="history?.startedAt" :available="history?.available" @update:model-value="period" />
</template>
