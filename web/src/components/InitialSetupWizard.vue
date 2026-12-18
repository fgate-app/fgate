<script setup>
import {computed,ref,watch,onBeforeUnmount,nextTick} from 'vue';
import AppDialog from './AppDialog.vue';
import NetworkSettingsFields from './NetworkSettingsFields.vue';
import AppProgress from './AppProgress.vue';
import {chooseSetupNetwork} from '../../../shared/setup-network.js';
import ConfigurationRestoreDialog from './ConfigurationRestoreDialog.vue';
import SetupConnectionsStep from './SetupConnectionsStep.vue';
import UserCredentialsFields from './UserCredentialsFields.vue';
import {validUsername,validPassword} from '../../../shared/account-validation.js';
import {notify} from '../lib/toasts.js';
import AppStepper from './AppStepper.vue';
import AppButton from './AppButton.vue';
import AppRadio from './AppRadio.vue';
import AppSelect from './AppSelect.vue';
import AppInfoBlock from './AppInfoBlock.vue';
import AppDefinitionList from './AppDefinitionList.vue';
import AppSwitch from './AppSwitch.vue';
import SetupServicesStep from './SetupServicesStep.vue';
import ConnectionWarning from './ConnectionWarning.vue';
import {setupGatewayOptions} from '../lib/setup-gateways.js';
import {usePreferences} from '../preferences.js';
import {setupStepsFor,setupResumeStep,createSetupDraft,createSetupPlan,setupIssues,setupServices,setupServiceRoute,setupOtherRoute} from '../lib/initial-setup.js';
const props=defineProps({open:Boolean,setupRequired:Boolean,initial:Boolean,context:Object,preparePlan:Function,applyPlan:Function,createUser:Function,configurationApi:Function,scenario:{type:String,default:'success'},hasWifi:{type:Boolean,default:true},hasEthernet:{type:Boolean,default:true},hasTransit:{type:Boolean,default:true},resumeStep:{type:Number,default:0},connectionAdapter:{type:Object,required:true}});
const emit=defineEmits(['close','skip','complete','restored']);
const {t,locale,languageOptions}=usePreferences(),draft=ref(createSetupDraft()),step=ref(0),servicePending=ref(false),serviceResults=ref({}),completed=ref(false),focusTarget=ref(),connectionCatalog=ref([]),connectionPending=ref(true),resumeNeedsConnections=ref(false),connectionSummary=ref('checking'),initialConnectionCheck=ref(true),requireAccount=ref(false),userCreated=ref(false),creatingUser=ref(false),account=ref({username:'',password:'',confirmation:''});
const restoreOpen=ref(false),initialLaunch=ref(false),reviewPending=ref(false),applying=ref(false),prepared=ref(null),applyProgress=ref({value:0,label:''});let reviewGeneration=0,reviewController;
function chooseNetwork(value){draft.value.network=value;if(draft.value.networkSetup&&props.context)draft.value.networkSetup=chooseSetupNetwork(value,draft.value.networkSetup,props.context.interfaces,{fresh:props.context.fresh});}
watch(()=>props.context,value=>{if(!value||draft.value.networkSetup)return;draft.value.networkSetup=JSON.parse(JSON.stringify(value.network));draft.value.network=value.mode;draft.value.services=draft.value.services.filter(id=>!value.existingServices?.includes(id));},{immediate:true});
function restored(){restoreOpen.value=false;emit('restored');close();}
let initialized=false,accountGeneration=0;
const steps=computed(()=>setupStepsFor(requireAccount.value));
const key=computed(()=>steps.value[step.value]),issues=computed(()=>setupIssues(draft.value,props));
const availableGateways=computed(()=>connectionCatalog.value.filter(row=>draft.value.availableGateways.includes(row.id)));
const gatewayOptions=computed(()=>setupGatewayOptions(availableGateways.value,t,{includeDirect:true}));
const summaryItems=computed(()=>[
 {id:'network',label:t('setup.step.network'),value:t('setup.network.'+draft.value.network)},
 {id:'ads',label:t('setup.blockAds'),value:t(draft.value.blockAds?'setup.enabled':'setup.disabled')},
 {id:'trackers',label:t('setup.blockTrackers'),value:t(draft.value.blockTrackers?'setup.enabled':'setup.disabled')},
 ...setupServices.filter(item=>draft.value.services.includes(item.id)).map(service=>({id:service.id,label:service.name,value:routeName(setupServiceRoute(draft.value,service.id)),warning:draft.value.serviceWarnings[service.id]})),
 {id:'other',label:t('setup.otherTraffic'),value:routeName(setupOtherRoute(draft.value))},
]);
function routeName(id){return gatewayOptions.value.find(row=>row.value===id)?.label || '—';}
function connectionsChanged(selection){connectionSummary.value=selection.summary;connectionCatalog.value=selection.gateways;connectionPending.value=selection.pending;draft.value.gateway=selection.gateway;draft.value.availableGateways=selection.availableGateways;if(!selection.pending)resumeNeedsConnections.value=false;}
const canCreateUser=computed(()=>validUsername(account.value.username.trim()) && validPassword(account.value.password) && account.value.password===account.value.confirmation);
const canFinish=computed(()=>!completed.value && !reviewPending.value && !applying.value && (!props.preparePlan || !!prepared.value) && key.value==='review' && userCreated.value && !connectionPending.value && !servicePending.value && issues.value.length===0);
function clearAccountSecrets(){account.value.password='';account.value.confirmation='';}
function cancelAccountCreation(){accountGeneration++;creatingUser.value=false;clearAccountSecrets();}
const canNext=computed(()=>!creatingUser.value && userCreated.value && (key.value!=='connection'||!connectionPending.value && !issues.value.includes('gateway')) && (key.value!=='network'||!issues.value.includes('network')) && (key.value!=='services'||!connectionPending.value && !servicePending.value && !issues.value.includes('route')));
watch(()=>props.open,open=>{
 if(!open){reviewGeneration++;reviewController?.abort();restoreOpen.value=false;cancelAccountCreation();return;}
 initialLaunch.value=props.initial || props.setupRequired;
 if(!initialized){
  initialized=true;draft.value=createSetupDraft();
  if(!props.hasTransit)draft.value.network=props.hasWifi?'wifi':'wired';
  requireAccount.value=props.setupRequired;userCreated.value=!props.setupRequired;
  step.value=requireAccount.value?0:setupResumeStep(props.resumeStep);
  resumeNeedsConnections.value=step.value>0;serviceResults.value={};servicePending.value=false;completed.value=false;
 }else if(!props.setupRequired && requireAccount.value){
  userCreated.value=true;requireAccount.value=false;step.value=Math.max(0,step.value-1);
 }
},{immediate:true});
watch(step,async()=>{reviewGeneration++;reviewController?.abort();reviewPending.value=false;prepared.value=null;await nextTick();focusTarget.value?.focus();if(key.value==='review'&&props.preparePlan){const cycle=reviewGeneration;reviewController=new AbortController();reviewPending.value=true;try{const value=await props.preparePlan(createSetupPlan(draft.value),{signal:reviewController.signal});if(cycle===reviewGeneration&&props.open)prepared.value=value;}catch(error){if(cycle===reviewGeneration)notify(error.message,'error');}finally{if(cycle===reviewGeneration)reviewPending.value=false;}}});
onBeforeUnmount(()=>{reviewGeneration++;reviewController?.abort();cancelAccountCreation();});
async function createAccount(){
 if(creatingUser.value || !canCreateUser.value)return;
 const cycle=++accountGeneration;creatingUser.value=true;
 try{
  if(!props.createUser)throw Error('Missing account creation handler.');
  await props.createUser({username:account.value.username.trim(),password:account.value.password});
  if(cycle!==accountGeneration || !props.open)return;
  userCreated.value=true;clearAccountSecrets();step.value=1;
 }catch{
  if(cycle===accountGeneration && props.open)notify(t('setup.userCreationFailed'),'error');
 }finally{
  if(cycle===accountGeneration)creatingUser.value=false;
 }
}
function navigateStep(id){const index=steps.value.indexOf(id);if(index<0 || requireAccount.value && userCreated.value && index===0)return;step.value=index;}
function leave(event){reviewGeneration++;reviewController?.abort();cancelAccountCreation();emit(event);}
function close(){if(!applying.value && !creatingUser.value)leave('close');}
function skip(){if(!applying.value)leave('skip');}
async function finish(){if(!canFinish.value)return;const plan=createSetupPlan(draft.value);applying.value=true;try{if(props.applyPlan)await props.applyPlan(prepared.value,{onProgress:value=>{applyProgress.value=value;}});completed.value=true;emit('complete',plan);}catch(error){notify(error.message,'error');}finally{applying.value=false;}}
function serviceResult(id,value){serviceResults.value={...serviceResults.value,[id]:value};draft.value.serviceStrategies[id]=value.strategy;draft.value.serviceWarnings[id]=value.fallback;}
function serviceChange(id,on){draft.value.services=on?[...new Set([...draft.value.services,id])]:draft.value.services.filter(x=>x!==id);}

</script>
<template>
 <AppDialog :open="open" :title="t('setup.title')" :backdrop="initialLaunch?'auth':'default'" wide @close="close">
  <div class="setup-wizard" data-testid="setup-wizard">
   <template v-if="!completed">
    <div class="setup-stepper-column"><div class="setup-stepper-panel data-card">
     <AppStepper orientation="vertical" :model-value="key" :steps="steps.map(id=>({id,label:t('setup.step.'+id),disabled:id==='account' && userCreated}))" :label="t('setup.steps')" interactive :disabled="creatingUser||applying" @update:model-value="navigateStep"/>
    </div></div>
    <section class="form-section setup-content">
     <h2 v-show="key!=='connection' || !initialConnectionCheck" ref="focusTarget" tabindex="-1">{{t('setup.step.'+key)}}</h2>
     <p v-if="key==='services'" data-testid="setup-services-description">{{t('setup.servicesDescription')}}</p>
     <p v-if="key==='connection' && !initialConnectionCheck" data-testid="setup-connection-summary" aria-live="polite">{{t('setup.connectionSummary.'+connectionSummary)}}</p>
     <div v-show="key==='connection'"><SetupConnectionsStep :active="open && !restoreOpen && userCreated && !completed && (key==='connection' || resumeNeedsConnections && connectionPending)" :adapter="connectionAdapter" @change="connectionsChanged" @initial-check="initialConnectionCheck=$event"/></div>
     <template v-if="key==='account'"><p>{{t('setup.accountIntro')}}</p><div class="form-section setup-account-fields"><label>{{t('Язык')}}<AppSelect v-model="locale" data-testid="setup-language" :label="t('Язык')" :options="languageOptions" :disabled="creatingUser"/></label><UserCredentialsFields v-model:username="account.username" v-model:password="account.password" v-model:confirmation="account.confirmation" :disabled="creatingUser" show-help confirm-password/></div></template>
     <template v-else-if="key==='network'">
      <p>{{t('setup.networkQuestion')}}</p>
      <AppRadio :model-value="draft.network" @update:model-value="chooseNetwork" value="transit" :disabled="!hasTransit" :label="t('setup.network.transit')" />
      <AppRadio :model-value="draft.network" @update:model-value="chooseNetwork" value="wifi" :disabled="!hasWifi" :label="t('setup.network.wifi')" />
      <AppRadio :model-value="draft.network" @update:model-value="chooseNetwork" value="wired" :disabled="!hasEthernet" :label="t('setup.network.wired')" />
      <AppInfoBlock>{{t('setup.network.'+draft.network+'.help')}}</AppInfoBlock>
      <NetworkSettingsFields v-if="draft.networkSetup && context" v-model="draft.networkSetup" :interfaces="context.interfaces" :routes="context.profiles.map(row=>({value:row.profileId||row.id,label:row.name}))"/>
      <AppInfoBlock v-if="issues.includes('network')" variant="warning">{{t('setup.noInterface')}}</AppInfoBlock>
     </template>
     <div v-else-if="key==='dns'" class="form-section setup-dns-settings">
      <AppSwitch v-model="draft.blockAds" :label="t('setup.blockAds')"/>
      <AppSwitch v-model="draft.blockTrackers" :label="t('setup.blockTrackers')"/>
     </div>
     <template v-else-if="key==='services'">
      <SetupServicesStep :active="open && !restoreOpen" :waiting="connectionPending" :gateways="availableGateways" :selected="draft.services" :routes="draft.serviceRoutes" :results="serviceResults" :other-traffic="setupOtherRoute(draft)" :adapter="connectionAdapter" @service="serviceChange" @route="(id,value)=>draft.serviceRoutes[id]=value" @result="serviceResult" @other="draft.otherTraffic=$event" @pending="servicePending=$event"/>
     </template>
     <template v-else-if="key==='review'">
      <div v-if="reviewPending||applying" class="form-section" role="status"><p>{{applying?applyProgress.label || t('setup.applying'):t('setup.preparingPlan')}}</p><AppProgress :indeterminate="reviewPending||!applyProgress.value" :value="applyProgress.value" :label="applying?applyProgress.label || t('setup.applying'):t('setup.preparingPlan')"/></div>
      <AppButton v-if="preparePlan && !reviewPending && !prepared && !applying" variant="secondary" @click="step=steps.indexOf('services')">{{t('Повторить')}}</AppButton>
      <AppDefinitionList class="setup-summary" :items="summaryItems">
       <template #label="{item}">{{item.label}} <ConnectionWarning v-if="item.warning" :text="t('setup.serviceFallback')"/></template>
      </AppDefinitionList>
      <AppInfoBlock>{{t('setup.clientCheck')}}</AppInfoBlock>
     </template>
    </section>
   </template>
   <section v-else class="form-section setup-content setup-complete" role="status"><h2>{{t(applyPlan?'setup.applied':'setup.finished')}}</h2><p>{{t('setup.finishedHelp')}}</p></section>
  </div>
  <template #footer>
   <AppButton v-if="!completed && initialLaunch" class="setup-restore" variant="secondary" data-testid="setup-restore" :disabled="creatingUser||applying" @click="restoreOpen=true">{{t('setup.restoreFromBackup')}}</AppButton>
   <AppButton v-if="userCreated" variant="blanc" :disabled="applying" @click="completed?close():skip()">{{t(completed?'setup.close':'setup.skip')}}</AppButton>
   <AppButton v-if="!completed && key!=='review' && key!=='account'" :disabled="!canNext" @click="step++">{{t('setup.next')}}</AppButton>
   <AppButton v-else-if="!completed && key==='account'" :disabled="!canCreateUser || creatingUser" @click="createAccount">{{t(creatingUser?'setup.creatingUser':'setup.createUser')}}</AppButton>
   <AppButton v-else-if="!completed" :disabled="!canFinish" @click="finish">{{t(applyPlan?'Применить':'setup.previewPlan')}}</AppButton>
  </template>
 </AppDialog>
 <ConfigurationRestoreDialog :open="open&&initialLaunch&&restoreOpen" :api="configurationApi" @close="restoreOpen=false" @restored="restored"/>
</template>
<style scoped>
.setup-restore{margin-inline-end:auto}
:global(.app-dialog-actions:has(>.setup-restore)){flex-wrap:wrap}
:global(.app-dialog-body:has(>.setup-wizard)){--wizard-body-padding:var(--space-6);--wizard-stepper-width:calc(var(--space-12) * 5);padding:0;display:flex;overflow:hidden}
.setup-wizard{display:grid;flex:1;min-height:0;width:100%;grid-template-rows:minmax(0,1fr);grid-template-columns:calc(var(--wizard-stepper-width) + var(--wizard-body-padding) * 2) minmax(0,1fr);gap:0;align-items:start;min-width:0}
.setup-stepper-column{display:flex;align-self:stretch;min-height:0;padding:var(--wizard-body-padding)}
.setup-stepper-panel{flex:1;position:sticky;top:0;min-height:0;align-self:stretch;margin:0;padding:var(--space-6);overflow:visible}
.setup-stepper-panel>.app-stepper{position:static}.setup-complete{grid-column:1/-1}
.setup-content{display:flex;flex-direction:column;justify-content:flex-start;align-self:stretch;min-width:0;min-height:0;max-height:100%;overflow:auto;padding:var(--wizard-body-padding);scrollbar-gutter:stable;align-content:start}.setup-content>*{flex-shrink:0}.setup-content h2{font-size:var(--font-size-heading-dialog);margin:0}.setup-content h2:focus{outline:none}.setup-content p{margin:0;color:var(--color-text-secondary);line-height:1.5}
.setup-wizard :deep(.setup-table){border-top:1px solid var(--color-divider)}
.setup-wizard :deep(.setup-table>thead){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.setup-dns-settings{align-content:start;grid-auto-rows:max-content}
.setup-account-fields{width:100%}
@media(min-width:601px){.setup-account-fields{max-width:50%}}
@media(max-width:600px){:global(.app-dialog-body:has(>.setup-wizard)){--wizard-body-padding:var(--space-4)}.setup-content{min-height:0}}

@media(max-width:760px){
 :global(.app-dialog-body:has(>.setup-wizard)){--wizard-stepper-width:var(--space-12)}
 .setup-stepper-panel{padding:var(--wizard-body-padding) var(--space-1)}
 .setup-stepper-panel>.app-stepper{inline-size:var(--space-8);margin-inline:auto;top:var(--wizard-body-padding)}
 .setup-stepper-panel>.app-stepper :deep(.stepper-copy){display:none}
 .setup-stepper-panel>.app-stepper :deep(.stepper-item){padding-block-end:var(--space-4)}
 .setup-stepper-panel>.app-stepper :deep(.stepper-item:last-child){padding-block-end:0}
 .setup-wizard :deep(.setup-service-table>tbody>tr>td:last-child){grid-template-columns:minmax(0,1fr)}
 .setup-wizard :deep(.setup-service-table>tbody>tr>td:last-child>*),.setup-wizard :deep(.setup-service-table>tbody>tr>td:last-child::before){grid-column:1}
}
</style>
