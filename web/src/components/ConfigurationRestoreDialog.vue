<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import {usePreferences} from '../preferences.js';
import {configurationFileLimit,previewConfiguration,restoreConfiguration} from '../lib/configuration-restore.js';
import AppDialog from './AppDialog.vue';
import AppButton from './AppButton.vue';
import AppFileUpload from './AppFileUpload.vue';
import AppPasswordInput from './AppPasswordInput.vue';
import AppCheckbox from './AppCheckbox.vue';
import AppInfoBlock from './AppInfoBlock.vue';
const props=defineProps({open:Boolean,api:Function,backup:{type:Object,default:null}});
const emit=defineEmits(['close','restored']);
const {t,locale}=usePreferences();
const selected=computed(()=>props.backup),pending=ref(false),file=ref(null),secret=ref(''),summary=ref(null),restoreNetwork=ref(true),error=ref('');
let generation=0;
const date=value=>new Date(value).toLocaleString(locale.value);
const source=()=>({backupId:selected.value?.id,file:file.value,secret:secret.value});
async function perform(action){
 if(pending.value)return;
 const cycle=generation,current=()=>props.open && cycle===generation;
 pending.value=true;error.value='';
 try{await action(current);}
 catch(caught){
  if(current()){
   if(caught?.data?.cloudAccess&&summary.value)summary.value={...summary.value,cloudAccess:caught.data.cloudAccess};
   error.value=t(caught?.message || 'Configuration restore is unavailable.');
  }
 }finally{if(cycle===generation)pending.value=false;}
}
async function preview(){
 await perform(async current=>{
  const result=await previewConfiguration(props.api,source(),{isCurrent:current});
  if(!result)return;
  summary.value=result;restoreNetwork.value=result.missingInterfaces.length===0;
 });
}
async function replace(){
 if(!summary.value)return;
 await perform(async current=>{
  const restored=await restoreConfiguration(props.api,source(),summary.value,{restoreNetwork:restoreNetwork.value,isCurrent:current});
  if(!restored)return;
  clearInput();emit('restored');
 });
}
function clearInput(){file.value=null;secret.value='';summary.value=null;}
function close(){if(!pending.value)emit('close');}
watch([file,secret],()=>{summary.value=null;});
watch([()=>props.open,()=>props.backup?.id],([open])=>{
 generation++;pending.value=false;clearInput();restoreNetwork.value=true;error.value='';
 if(open&&props.backup)preview();
},{immediate:true});
onBeforeUnmount(()=>{generation++;clearInput();});
</script>
<template>
 <AppDialog :open="open" :title="t('Restore configuration')" @close="close">
  <div class="form-section">
     <template v-if="!selected">
      <AppFileUpload v-model="file" :label="t('Configuration file')" accept=".fgconfig,.json" :max-size="configurationFileLimit" :disabled="pending" />
      <label>{{t('Encryption secret')}}<AppPasswordInput v-model="secret" data-testid="configuration-import-secret" :disabled="pending" autocomplete="off" /></label>
     </template>
     <p v-else>{{date(selected.createdAt)}}</p>
     <template v-if="summary">
      <p>{{t('Gateways: {gateways}; routing groups: {rules}; users: {users}.',summary)}}</p>
      <AppInfoBlock v-if="summary.cloudAccess?.reset" variant="warning">{{t(summary.cloudAccess.state==='occupied'?'This cloud instance is already in use. Cloud access will be disabled and a new Instance ID created. Saved cloud user keys will not be restored. Enter a new cloud access token to connect later.':'Cloud availability could not be confirmed. Cloud access will be disabled and a new Instance ID created. Saved cloud user keys will not be restored. Enter a new cloud access token to connect later.')}}</AppInfoBlock>
      <AppInfoBlock v-if="summary.missingInterfaces.length" variant="warning">{{t('Missing network interfaces: {interfaces}. Restore without network settings and configure them separately.',{interfaces:summary.missingInterfaces.join(', ')})}}</AppInfoBlock>
      <AppCheckbox v-if="summary.network" v-model="restoreNetwork" :disabled="pending||summary.missingInterfaces.length>0" :label="t('Restore network settings')" />
      <AppInfoBlock v-if="summary.network&&!restoreNetwork">{{t('The current device network settings and DHCP reservations will be kept.')}}</AppInfoBlock>
      <AppInfoBlock variant="warning">{{t('This replaces the current configuration and signs out all users. A safety backup will be created first.')}}</AppInfoBlock>
     </template>
   <p v-if="error" class="alert" role="alert">{{error}}</p>
  </div>
  <template #footer>
   <AppButton variant="secondary" :disabled="pending" @click="close">{{t('Отмена')}}</AppButton>
   <AppButton v-if="!summary" :disabled="pending||(!selected&&(!file||secret.length<16))" data-testid="configuration-preview" @click="preview">{{t('Review configuration')}}</AppButton>
   <AppButton v-else :disabled="pending" data-testid="configuration-replace" @click="replace">{{t('Restore')}}</AppButton>
  </template>
 </AppDialog>
</template>
