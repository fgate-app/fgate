<script setup>
import {ref,onMounted} from 'vue';
import {usePreferences} from '../preferences.js';
import {useFormFeedback} from '../composables/useFormFeedback.js';
import ApiTokenDialog from '../components/ApiTokenDialog.vue';
import AppDataCard from '../components/AppDataCard.vue';
import AppTable from '../components/AppTable.vue';
import AppButton from '../components/AppButton.vue';
import AppIcon from '../components/AppIcon.vue';
import AppRowMenu from '../components/AppRowMenu.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
const props=defineProps({api:{type:Function,required:true}});
const {t}=usePreferences(),{reportError}=useFormFeedback();
const tokens=ref([]),allowed=ref([]),secret=ref(''),busy=ref(false),target=ref(null),creating=ref(false);
async function load(){const data=await props.api('auth/tokens');tokens.value=data.tokens;allowed.value=data.scopes;}
onMounted(async()=>{busy.value=true;try{await load();}catch(error){reportError(error);}finally{busy.value=false;}});
function openCreate(){secret.value='';creating.value=true;}
function closeCreate(){if(busy.value)return;creating.value=false;secret.value='';}
async function create(input){if(busy.value || secret.value)return;busy.value=true;try{const result=await props.api('auth/tokens',{method:'POST',body:JSON.stringify(input)});secret.value=result.token;await load();}catch(error){reportError(error);}finally{busy.value=false;}}
async function revoke(){busy.value=true;try{await props.api('auth/tokens/'+target.value.id,{method:'DELETE'});target.value=null;await load();}catch(error){reportError(error);}finally{busy.value=false;}}

</script>
<template>
 <AppDataCard :title="t('API tokens')" :count="tokens.length" data-testid="api-settings">
  <template #actions><AppButton variant="secondary" icon-only :disabled="busy" data-testid="api-token-add" :aria-label="t('Create token')" :title="t('Create token')" @click="openCreate"><AppIcon name="plus" /></AppButton></template>
  <div class="table-wrap"><AppTable class="data-table" :loading="busy"><thead><tr><th>{{t('Название')}}</th><th>{{t('Expires')}}</th><th class="actions-col"></th></tr></thead><tbody>
   <tr v-for="row in tokens" :key="row.id"><td>{{row.name}}</td><td>{{new Date(row.expiresAt).toLocaleDateString()}}</td><td class="actions-col"><AppRowMenu :actions="[{id:'revoke',label:t('Revoke token')}]" :disabled="busy" @select="target=row" /></td></tr>
   <tr v-if="!tokens.length && !busy" class="table-empty"><td colspan="3">{{t('No API tokens yet.')}}</td></tr>
  </tbody></AppTable></div>
 </AppDataCard>
 <ApiTokenDialog :open="creating" :busy="busy" :scopes="allowed" :token="secret" @close="closeCreate" @create="create" />
 <ConfirmDialog :open="!!target" :title="t('Revoke token')" :message="t('Applications using this token will lose access.')" :confirm-label="t('Revoke token')" :disabled="busy" @close="target=null" @confirm="revoke" />
</template>
