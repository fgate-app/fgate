<script setup>
import {isRegionalGroup} from '../../../shared/geography.js';
import RegionPicker from './RegionPicker.vue';
import AppSelect from './AppSelect.vue';
import {isAutoGroup} from '../../../shared/auto-group.js';
import AppSwitch from './AppSwitch.vue';
import {connectionGroupContains} from '../../../shared/connection-groups.js';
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
const name=ref(''), members=ref([]),wakeDisabled=ref(false),allowDirect=ref(false);
const locations=ref([]),reserveEnabled=ref(false),reserve=ref('');
const regional=computed(()=>isRegionalGroup(props.group) || !props.group && props.kind==='region');
const fallbackOptions=computed(()=>[...props.groups.filter(g=>g.enabled!==false && (!props.group?.id || !connectionGroupContains(props.groups,g.id,props.group.id))).map(g=>({value:g.id,label:t('gatewayGroups.option',{name:g.name})})),...props.profiles.filter(p=>p.enabled!==false).map(p=>({value:p.id,label:p.builtin?t(p.name):p.name}))]);
const automatic=computed(()=>isAutoGroup(props.group));
const options=computed(()=>[...props.profiles.map(profile=>({value:profile.id,label:profile.builtin?t(profile.name):profile.name})),...props.groups.filter(group=>!props.group?.id || !connectionGroupContains(props.groups,group.id,props.group.id)).map(group=>({value:group.id,label:t('gatewayGroups.option',{name:group.name}),tone:'preset'}))]);
watch(()=>props.open,open=>{if(open){name.value=props.group?.name || '';members.value=[...(props.group?.members || [])];wakeDisabled.value=props.group?.autoSettings?.wakeDisabled ?? false;allowDirect.value=props.group?.autoSettings?.allowDirect ?? false;locations.value=[...(props.group?.regionSettings?.locations || [])];reserve.value=props.group?.regionSettings?.fallbackId || '';reserveEnabled.value=!!reserve.value;}});
function submit() {
  if(props.disabled)return;
  if(automatic.value){emit('save',{autoSettings:{wakeDisabled:wakeDisabled.value,allowDirect:allowDirect.value}});return;}
  if(regional.value){if(!validate([[!!name.value.trim(),'Specify a group name of up to 100 characters.'],[locations.value.length>0,'Select valid countries or regions.'],[!reserveEnabled.value || fallbackOptions.value.some(row=>row.value===reserve.value),'Select an enabled reserve gateway or group.']]))return;emit('save',{kind:'region',name:name.value.trim(),regionSettings:{locations:locations.value,fallbackId:reserveEnabled.value?reserve.value:null}});return;}
  if(!validate([
    [!!name.value.trim(),'Specify a group name of up to 100 characters.'],
    [members.value.length>0 && members.value.every(id=>options.value.some(option=>option.value===id)),'Select gateways or groups.']
  ]))return;
  emit('save',{name:name.value.trim(),members:members.value});
}
</script>
<template>
  <AppDialog :form-state="[name,members,wakeDisabled,allowDirect,locations,reserveEnabled,reserve]" :open="open" :title="group?t('Редактировать группу подключений'):regional?t('New regional group'):t('Новая группа подключений')" @close="emit('close')">
    <div class="form-section">
      <template v-if="!automatic"><label>{{t('Название группы')}}<AppInput v-model="name" maxlength="100" :disabled="disabled" /></label>
      <template v-if="regional"><RegionPicker v-model="locations" :disabled="disabled" /><AppSwitch v-model="reserveEnabled" :label="t('Allow reserve gateway')" :disabled="disabled" /><label v-if="reserveEnabled">{{t('Reserve gateway')}}<AppSelect v-model="reserve" :options="fallbackOptions" :label="t('Reserve gateway')" :disabled="disabled" /></label></template>
      <label v-else>{{t('Подключения')}}<AppTagInput v-model="members" :label="t('Добавить подключение в группу')" :options="options" :disabled="disabled" :max-tags="100" /></label></template>
      <template v-else><AppSwitch v-model="wakeDisabled" :disabled="disabled" :label="t('Try disabled gateways when enabled gateways are unavailable')" /><AppSwitch v-model="allowDirect" :disabled="disabled" :label="t('Allow Direct and DPI bypass when other gateways are unavailable')" /></template>
    </div>
    <template #footer>
      <AppButton variant="secondary" :disabled="disabled" @click="emit('close')">{{t('Отмена')}}</AppButton>
      <AppButton data-testid="save-connection-group" :disabled="disabled" @click="submit">{{t('Сохранить')}}</AppButton>
    </template>
  </AppDialog>
</template>

