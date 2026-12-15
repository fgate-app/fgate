<script setup>
import {ref,watch} from 'vue';
import {defaultSectionAccess,normalizeSectionAccess} from '../../../shared/section-access.js';
import {usePreferences} from '../preferences.js';
import {useFormAction} from '../composables/useFormAction.js';
import AppDialog from './AppDialog.vue';
import AppButton from './AppButton.vue';
import AppSelect from './AppSelect.vue';
import AppSpinner from './AppSpinner.vue';
import SectionAccessTable from './SectionAccessTable.vue';
const props=defineProps({open:Boolean,user:Object,api:{type:Function,required:true}}),emit=defineEmits(['close','saved']),{t}=usePreferences();
const owner=ref(false);
const role=ref('viewer'),access=ref(defaultSectionAccess('viewer')),loading=ref(false),ready=ref(false),{pending:busy,run}=useFormAction();
let generation=0;
watch(()=>[props.open,props.user?.id],async([open,id])=>{const cycle=++generation;ready.value=false;if(!open||!id)return;loading.value=true;await run(async()=>{try{const user=await props.api('users/'+id);if(cycle===generation){owner.value=user.isOwner===true;role.value=user.role;access.value=normalizeSectionAccess(user.role,user.sectionAccess);ready.value=true;}}finally{if(cycle===generation)loading.value=false;}});},{immediate:true});
function changeRole(value){role.value=value;access.value=defaultSectionAccess(value);}
function save(){if(!ready.value||busy.value||owner.value)return;run(async()=>{await props.api('users/'+props.user.id,{method:'PUT',body:JSON.stringify({role:role.value,sectionAccess:access.value})});emit('saved');emit('close');});}
</script>
<template>
 <AppDialog :open="open" :title="t('access.title')" :form-state="ready?[role,access]:null" @close="!busy && emit('close')">
  <div class="form-section">
   <AppSpinner v-if="loading" :label="t('Загрузка…')" />
   <template v-else-if="ready">
    <label>{{t('Роль')}}<AppSelect :model-value="role" :label="t('Роль')" :options="[{value:'admin',label:t('Администратор')},{value:'operator',label:t('Оператор')},{value:'viewer',label:t('Наблюдатель')}]" :disabled="busy || owner" @update:model-value="changeRole" /></label>
    <SectionAccessTable v-if="!owner" v-model="access" :role="role" :disabled="busy" />
   </template>
  </div>
  <template #footer><AppButton variant="secondary" :disabled="busy" @click="emit('close')">{{t(owner?'Закрыть':'Отмена')}}</AppButton><AppButton v-if="!owner" :disabled="!ready||busy" data-testid="save-user-access" @click="save">{{t('Сохранить')}}</AppButton></template>
 </AppDialog>
</template>
