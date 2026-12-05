<script setup>
import AppFieldLabel from './AppFieldLabel.vue';
import {groupHealthDefaults,normalizeGroupHealth,readGroupHealth} from '../../../shared/group-health.js';
import AppAccordion from './AppAccordion.vue';

import {groupSelectionModes,groupBalanceStrategies,readGroupSelection} from '../../../shared/group-selection.js';
import {isRegionalGroup} from '../../../shared/geography.js';
import RegionPicker from './RegionPicker.vue';
import AppSelect from './AppSelect.vue';
import {autoMembers,isAutoGroup} from '../../../shared/auto-group.js';
import AppSwitch from './AppSwitch.vue';
import {connectionGroupLocalExit,expandConnectionGroup,connectionGroupContains} from '../../../shared/connection-groups.js';
import {useFormFeedback} from '../composables/useFormFeedback.js';
import {computed, ref, watch} from 'vue';
import AppDialog from './AppDialog.vue';
import AppInput from './AppInput.vue';
import AppTagInput from './AppTagInput.vue';
import AppButton from './AppButton.vue';
import {usePreferences} from '../preferences.js';
const {validate}=useFormFeedback();
const props=defineProps({open:Boolean,disabled:Boolean,group:Object,kind:{type:String,default:'manual'},groups:{type:Array,default:()=>[]},profiles:{type:Array,default:()=>[]}});
const emit=defineEmits(['close','save']);
const {t}=usePreferences();
const selection=ref(readGroupSelection()),health=ref(readGroupHealth()),advanced=ref(false);
const modeLabels={'url-test':'Fastest gateway',fallback:'First available gateway',select:'Manual gateway', 'load-balance':'Balance connections'};
const modeDescriptions={'url-test':'Choose the available gateway with the lowest response time.',fallback:'Use the first available gateway in the member order.',select:'Keep the chosen gateway; use an explicitly configured reserve only if unavailable.', 'load-balance':'Distribute separate connections across available gateways; a single download does not combine their speeds.'};
const strategyLabels={'round-robin':'Round robin','consistent-hashing':'Same destination, same gateway','sticky-sessions':'Same device and destination, same gateway'};
const modeOptions=computed(()=>groupSelectionModes.map(value=>({value,label:t(modeLabels[value])})));
const strategyOptions=computed(()=>groupBalanceStrategies.map(value=>({value,label:t(strategyLabels[value])})));
const name=ref(''), members=ref([]),wakeDisabled=ref(false),allowDirect=ref(false);
const locations=ref([]),reserveEnabled=ref(false),reserve=ref('');
const regional=computed(()=>isRegionalGroup(props.group) || !props.group && props.kind==='region');
const fallbackOptions=computed(()=>[...props.groups.filter(g=>g.enabled!==false && (!props.group?.id || !connectionGroupContains(props.groups,g.id,props.group.id))).map(g=>({value:g.id,label:t('gatewayGroups.option',{name:g.name})})),...props.profiles.filter(p=>p.enabled!==false).map(p=>({value:p.id,label:p.builtin?t(p.name):p.name}))]);
const automatic=computed(()=>isAutoGroup(props.group));
const options=computed(()=>[...props.profiles.map(profile=>({value:profile.id,label:profile.builtin?t(profile.name):profile.name})),...props.groups.filter(group=>!props.group?.id || !connectionGroupContains(props.groups,group.id,props.group.id)).map(group=>({value:group.id,label:t('gatewayGroups.option',{name:group.name}),tone:'preset'}))]);
watch(()=>props.open,open=>{if(open){advanced.value=false;health.value=readGroupHealth(props.group?.health);selection.value=readGroupSelection(props.group?.selection);name.value=props.group?.name || '';members.value=[...(props.group?.members || [])];wakeDisabled.value=props.group?.autoSettings?.wakeDisabled ?? false;allowDirect.value=props.group?.autoSettings?.allowDirect ?? false;locations.value=[...(props.group?.regionSettings?.locations || [])];reserve.value=props.group?.regionSettings?.fallbackId || '';reserveEnabled.value=!!reserve.value;}});
const manualOptions=computed(()=>{
 const group={...props.group,id:props.group?.id || '__editing',enabled:true,kind:regional.value?'region':automatic.value?'auto':'manual',members:members.value,selection:selection.value};
 const ids=automatic.value?autoMembers(props.profiles,{allowDirect:allowDirect.value}):regional.value?props.group?.resolvedMembers || []:expandConnectionGroup([...props.groups.filter(g=>g.id!==group.id),group],group.id,{preserveRegionalGroups:true,preserveSelectionGroups:true,preserveGroupId:selection.value.selectedId});
 const candidates=ids.map(id=>props.profiles.find(p=>p.id===id) || props.groups.find(g=>g.id===id)).filter(p=>p && p.enabled!==false);
 const remote=candidates.filter(p=>!connectionGroupLocalExit(props.groups,props.profiles,p.id));
 return (remote.length?remote:candidates).map(p=>({value:p.id,label:p.builtin?t(p.name):p.name}));
});
function submit() {
  if(props.disabled)return;
  let checkedHealth;try{checkedHealth=normalizeGroupHealth({...health.value,interval:Number(health.value.interval),timeout:Number(health.value.timeout),tolerance:Number(health.value.tolerance)});}catch(error){validate([[false,error.message]]);return;}
  if(selection.value.mode==='select' && manualOptions.value.length && !validate([[manualOptions.value.some(p=>p.value===selection.value.selectedId),'Select a gateway for manual mode.']]))return;
  if(automatic.value){emit('save',{health:checkedHealth,selection:selection.value,autoSettings:{wakeDisabled:wakeDisabled.value,allowDirect:allowDirect.value}});return;}
  if(regional.value){if(!validate([[!!name.value.trim(),'Specify a group name of up to 100 characters.'],[locations.value.length>0,'Select valid countries or regions.'],[!reserveEnabled.value || fallbackOptions.value.some(row=>row.value===reserve.value),'Select an enabled reserve gateway or group.']]))return;emit('save',{health:checkedHealth,selection:selection.value,kind:'region',name:name.value.trim(),regionSettings:{locations:locations.value,fallbackId:reserveEnabled.value?reserve.value:null}});return;}
  if(!validate([
    [!!name.value.trim(),'Specify a group name of up to 100 characters.'],
    [members.value.length>0 && members.value.every(id=>options.value.some(option=>option.value===id)),'Select gateways or groups.']
  ]))return;
  emit('save',{health:checkedHealth,selection:selection.value,name:name.value.trim(),members:members.value});
}
</script>
<template>
  <AppDialog :form-state="[health,selection,name,members,wakeDisabled,allowDirect,locations,reserveEnabled,reserve]" :open="open" :title="group?t('Редактировать группу подключений'):regional?t('New regional group'):t('Новая группа подключений')" @close="emit('close')">
    <div class="form-section">
      <template v-if="!automatic"><label>{{t('Название группы')}}<AppInput v-model="name" maxlength="100" :disabled="disabled" /></label>
      <template v-if="regional"><RegionPicker v-model="locations" :disabled="disabled" /><AppSwitch v-model="reserveEnabled" :label="t('Allow reserve gateway')" :disabled="disabled" /><label v-if="reserveEnabled">{{t('Reserve gateway')}}<AppSelect v-model="reserve" :options="fallbackOptions" :label="t('Reserve gateway')" :disabled="disabled" /></label></template>
      <label v-else>{{t('Подключения')}}<AppTagInput v-model="members" :label="t('Добавить подключение в группу')" :options="options" :disabled="disabled" :max-tags="100" /></label></template>
      <template v-else><AppSwitch v-model="wakeDisabled" :disabled="disabled" :label="t('Try disabled gateways when enabled gateways are unavailable')" /><AppSwitch v-model="allowDirect" :disabled="disabled" :label="t('Allow Direct and DPI bypass when other gateways are unavailable')" /></template>
      <label><AppFieldLabel :text="t('Gateway selection')" :help="t(modeDescriptions[selection.mode])+(selection.mode==='load-balance'?' '+t('If custom and shared checks disagree, one confirmed gateway may be used temporarily.'):'')" /><AppSelect v-model="selection.mode" :options="modeOptions" :label="t('Gateway selection')" :disabled="disabled" data-testid="group-selection-mode" /></label>
      <label v-if="selection.mode==='select'">{{t('Selected gateway')}}<AppSelect v-model="selection.selectedId" :options="manualOptions" :label="t('Selected gateway')" :disabled="disabled" /><span v-if="!manualOptions.length" class="muted">{{t('No eligible gateway is available. Only an explicitly configured reserve can be used.')}}</span></label>
      <label v-if="selection.mode==='load-balance'">{{t('Connection distribution')}}<AppSelect v-model="selection.strategy" :options="strategyOptions" :label="t('Connection distribution')" :disabled="disabled" /></label>
      <AppAccordion v-model:open="advanced" :title="t('Дополнительные настройки')">
       <div class="form-section">
        <label><AppFieldLabel :text="t('Health check URL')" :help="t('Only this control URL is tested. A failed check does not prove that the gateway cannot reach other websites.')" /><AppInput v-model="health.url" type="url" :disabled="disabled" :aria-label="t('Health check URL')" maxlength="2048" /></label>
        <label><AppFieldLabel :text="t('Check interval, seconds')" :help="t('Shorter intervals send more test requests. Identical checks reuse results; different URLs or timeouts require separate checks.')" /><AppInput v-model="health.interval" type="number" min="10" max="3600" :disabled="disabled" :aria-label="t('Check interval, seconds')" /></label>
        <label>{{t('Request timeout, ms')}}<AppInput v-model="health.timeout" type="number" min="500" max="30000" :disabled="disabled" :aria-label="t('Request timeout, ms')" /></label>
        <label v-if="selection.mode==='url-test'"><AppFieldLabel :text="t('Switching tolerance, ms')" :help="t('Keep the current gateway while its response time is within this difference from the fastest gateway.')" /><AppInput v-model="health.tolerance" type="number" min="0" max="5000" :disabled="disabled" :aria-label="t('Switching tolerance, ms')" /></label>


        <AppButton variant="secondary" :disabled="disabled" @click="health={...groupHealthDefaults}">{{t('Restore default checks')}}</AppButton>
       </div>
      </AppAccordion>
    </div>
    <template #footer>
      <AppButton variant="secondary" :disabled="disabled" @click="emit('close')">{{t('Отмена')}}</AppButton>
      <AppButton data-testid="save-connection-group" :disabled="disabled" @click="submit">{{t('Сохранить')}}</AppButton>
    </template>
  </AppDialog>
</template>

