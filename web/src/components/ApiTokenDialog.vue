<script setup>
import {computed,ref,watch} from 'vue';
import {API_TOKEN_MAX_DAYS,API_TOKEN_DEFAULT_DAYS,API_TOKEN_SCOPES} from '../../../shared/api-tokens.js';
import {usePreferences} from '../preferences.js';
import AppDialog from './AppDialog.vue';
import AppButton from './AppButton.vue';
import AppInput from './AppInput.vue';
import AppCheckbox from './AppCheckbox.vue';
const props=defineProps({open:Boolean,busy:Boolean,token:{type:String,default:''},scopes:{type:Array,default:()=>[]}});
const emit=defineEmits(['close','create']),{t}=usePreferences();
const name=ref(''),days=ref(API_TOKEN_DEFAULT_DAYS),selected=ref(['read']);
const options=computed(()=>API_TOKEN_SCOPES.filter(scope=>props.scopes.includes(scope.value)));
const valid=computed(()=>!!name.value.trim() && selected.value.length>0 && Number.isInteger(Number(days.value)) && Number(days.value)>=1 && Number(days.value)<=API_TOKEN_MAX_DAYS);
watch(()=>props.open,open=>{if(open){name.value='';days.value=API_TOKEN_DEFAULT_DAYS;selected.value=['read'];}});
function select(scope,value){selected.value=value?[...new Set([...selected.value,scope])]:selected.value.filter(item=>item!==scope);}
function submit(){if(props.busy || props.token || !valid.value)return;emit('create',{name:name.value.trim(),scopes:[...selected.value],expiresAt:new Date(Date.now()+Number(days.value)*86400000).toISOString()});}
</script>
<template>
 <AppDialog :open="open" :title="t('Create token')" @close="!busy && emit('close')">
  <div v-if="token" class="form-section"><label>{{t('Copy this token now. It will not be shown again.')}}<AppInput :model-value="token" readonly copyable data-testid="api-token-secret" /></label></div>
  <form v-else id="api-token-form" class="form-section" @submit.prevent="submit">
   <label>{{t('Название')}}<AppInput v-model="name" maxlength="80" required :disabled="busy" data-testid="api-token-name" /></label>
   <label>{{t('Token lifetime (days)')}}<AppInput v-model="days" type="number" min="1" :max="API_TOKEN_MAX_DAYS" required :disabled="busy" data-testid="api-token-days" /></label>
   <AppCheckbox v-for="scope in options" :key="scope.value" :model-value="selected.includes(scope.value)" :label="t(scope.label)" :disabled="busy" @update:model-value="select(scope.value,$event)" />
  </form>
  <template #footer>
   <AppButton variant="secondary" :disabled="busy" @click="emit('close')">{{t(token?'Закрыть':'Отмена')}}</AppButton>
   <AppButton v-if="!token" type="submit" form="api-token-form" :disabled="busy || !valid" data-testid="api-token-create">{{t('Create token')}}</AppButton>
  </template>
 </AppDialog>
</template>
