<script setup>
import AppFieldLabel from '../components/AppFieldLabel.vue';
import AppFieldHelp from '../components/AppFieldHelp.vue';
import {DEVICE_EVENT_LABEL,DEVICE_EVENT_HELP} from '../../../shared/device-tracking.js';
import {ref,computed,onMounted,onUnmounted,watch} from 'vue';
import {usePreferences} from '../preferences.js';
import {notify} from '../lib/toasts.js';
import AppDataCard from '../components/AppDataCard.vue';
import AppButton from '../components/AppButton.vue';
import AppTagInput from '../components/AppTagInput.vue';
import AppPasswordInput from '../components/AppPasswordInput.vue';
import AppSelect from '../components/AppSelect.vue';
import AppSwitch from '../components/AppSwitch.vue';
import AppCheckbox from '../components/AppCheckbox.vue';
import AppInfoBlock from '../components/AppInfoBlock.vue';
const props=defineProps({api:Function});const {t}=usePreferences();
const saved=ref(''),settings=ref(null),token=ref(''),busy=ref(false),error=ref(''),delivery=ref(null),hasToken=ref(false);
const chats=ref([]),chatNotice=ref(''),chatQuery=ref('');
let discoveryTask=null,discoveryController,discoveryGeneration=0,discoveryTimer,lastDiscovery=0,lastChatFetch=0;
function cancelDiscovery(){discoveryGeneration++;discoveryController?.abort();discoveryTask=null;clearTimeout(discoveryTimer);}
watch(token,()=>{cancelDiscovery();chats.value=[];chatNotice.value='';lastChatFetch=0;});
const chatOptions=computed(()=>chats.value.filter(chat=>!settings.value?.chatIds.includes(chat.id) && (chat.name+' '+chat.id).toLocaleLowerCase().includes(chatQuery.value.trim().toLocaleLowerCase())).map(chat=>({value:chat.id,label:(chat.name || t('Telegram chat'))+' · '+chat.id})));
const chatTags=computed(()=>settings.value?.chatIds.map(id=>{const name=settings.value.chatNames?.[id] || chats.value.find(chat=>chat.id===id)?.name;return {value:id,label:name?name+' · '+id:id};}) || []);
function selectRecipients(ids){
 if(ids.length>20){error.value=t('Select up to 20 chats using numeric Telegram chat IDs.');return;}
 if(ids.some(id=>! /^-?[0-9]{1,20}$/.test(id))){error.value=t('Enter a numeric Telegram chat ID.');return;}
 settings.value.chatIds=[...new Set(ids)];settings.value.chatId=settings.value.chatIds[0] || '';
 settings.value.chatNames=Object.fromEntries(settings.value.chatIds.map(id=>[id,chats.value.find(chat=>chat.id===id)?.name || settings.value.chatNames?.[id] || '']).filter(([,name])=>name));error.value='';
}
function selectChat(option){selectRecipients([...settings.value.chatIds,option.value]);}

const categories={gateways:'Gateway failures, recovery and failover',services:'Service failures and recovery',cloud:'Cloud access changes',updates:'Update installation results',backups:'Configuration backup failures',devices:DEVICE_EVENT_LABEL};
const dirty=computed(()=>!!token.value || JSON.stringify(settings.value)!==saved.value);
let timer,closed=false;const controller=new AbortController();
async function load(){
 try{
  const {delivery:state,hasToken:tokenSaved,...config}=await props.api('telegram',{signal:controller.signal});
  if(closed)return;
  delivery.value=state;
  if(!settings.value){
   settings.value={...config,chatIds:config.chatIds || (config.chatId?[config.chatId]:[]),chatNames:config.chatNames || {}};
   hasToken.value=tokenSaved;saved.value=JSON.stringify(settings.value);
  }
 }catch(e){if(!closed)error.value=e.message;}
}
async function save(){busy.value=true;error.value='';cancelDiscovery();selectRecipients(settings.value.chatIds);try{const data=await props.api('telegram',{method:'PUT',body:JSON.stringify({...settings.value,token:token.value})});hasToken.value=data.hasToken;token.value='';delivery.value=data.delivery;saved.value=JSON.stringify(settings.value);notify(t('Telegram settings saved.'),'success');}catch(e){error.value=e.message;}finally{busy.value=false;}}
async function detectChats(){
 if(closed || busy.value || !settings.value || (!token.value && !hasToken.value) || token.value && !/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(token.value))return;
 if(discoveryTask)return discoveryTask;
 const at=Date.now();if(chats.value.length && at-lastChatFetch<60000)return;
 if(at-lastDiscovery<6000){clearTimeout(discoveryTimer);discoveryTimer=setTimeout(()=>{void detectChats();},6000-(at-lastDiscovery));return;}
 const generation=discoveryGeneration;lastDiscovery=at;discoveryController=new AbortController();chatNotice.value='';
 discoveryTask=(async()=>{
  try{const data=await props.api('telegram/chats',{method:'POST',body:JSON.stringify({token:token.value}),signal:discoveryController.signal});if(closed || generation!==discoveryGeneration)return;chats.value=data.chats;lastChatFetch=Date.now();chatNotice.value=chats.value.length?'':'No chats found. Send /start to your bot in Telegram, then focus the recipient field again.';}
  catch(e){if(!closed && generation===discoveryGeneration)chatNotice.value=e.message;}
  finally{if(generation===discoveryGeneration)discoveryTask=null;}
 })();
 return discoveryTask;
}
async function test(){busy.value=true;error.value='';try{await props.api('telegram/test',{method:'POST',body:'{}'});notify(t('Test notification sent.'),'success');await load();}catch(e){error.value=e.message;}finally{busy.value=false;}}
onMounted(async()=>{await load();if(!closed)timer=setInterval(load,5000);});onUnmounted(()=>{closed=true;cancelDiscovery();controller.abort();clearInterval(timer);});
</script>
<template>
 <AppDataCard :title="t('Telegram notifications')">
  <form v-if="settings" class="telegram-form form-section" @submit.prevent="save" data-testid="telegram-settings">
   <AppSwitch v-model="settings.enabled" :label="t('Enable Telegram notifications')" :disabled="busy" />
   <label>{{t('Bot token')}}<AppPasswordInput v-model="token" autocomplete="new-password" :placeholder="hasToken?t('Saved token — leave empty to keep it'):''" :disabled="busy" /></label>
   <label><AppFieldLabel :text="t('Notification recipients')" :help="t('Send /start to your bot in the desired Telegram chat. Available chats appear in the suggestions. The token stays hidden after saving.')" /><AppTagInput suggest suggest-on-focus :model-value="settings.chatIds" :tag-meta="chatTags" :suggestions="chatOptions" :label="t('Notification recipients')" :placeholder="t('Choose a chat or enter its numeric ID')" :max-tags="20" :disabled="busy" data-testid="telegram-recipients" @focus="detectChats" @search="chatQuery=$event" @suggestion="selectChat" @update:model-value="selectRecipients" /></label>

   <p v-if="chatNotice" role="status">{{t(chatNotice)}}</p>
   <label>{{t('Notification language')}}<AppSelect v-model="settings.language" :options="[{value:'en',label:'English'},{value:'ru',label:'Русский'},{value:'zh',label:'中文'}]" :disabled="busy" /></label>
   <fieldset class="form-section"><legend>{{t('Events')}}</legend><AppCheckbox v-for="(label,key) in categories" :key="key" :label="t(label)" :model-value="settings.categories.includes(key)" :disabled="busy" @update:model-value="settings.categories=$event?[...settings.categories,key]:settings.categories.filter(x=>x!==key)"><AppFieldHelp v-if="key==='devices'" :label="t(DEVICE_EVENT_LABEL)" :text="t(DEVICE_EVENT_HELP)" /></AppCheckbox></fieldset>
   <AppInfoBlock variant="warning">{{t('Notifications cannot be sent while the internet or FreedomGate is down. Recent queued events are delivered after recovery. Restoring a configuration disables this integration until you enable it again.')}}</AppInfoBlock>
   <p v-if="delivery" role="status">{{delivery.error?t(delivery.error):delivery.pending?t('Notifications queued: {count}',{count:delivery.pending}):delivery.lastDelivered?t('Last notification: {time}',{time:new Date(delivery.lastDelivered).toLocaleString()}):t('No notifications sent yet.')}}</p>
   <p v-if="error" class="alert" role="alert">{{error}}</p>
   <div class="telegram-actions"><AppButton type="submit" :disabled="busy">{{t('Сохранить')}}</AppButton><AppButton type="button" variant="secondary" :disabled="busy || !hasToken || dirty || !settings.enabled" @click="test">{{t('Send test notification')}}</AppButton></div>
  </form>
  <p v-else class="telegram-form" role="status">{{error || t('Загрузка…')}}</p>
 </AppDataCard>
</template>
<style scoped>
.telegram-form{padding:var(--space-6);max-width:calc(var(--space-12)*16);margin:0}
.telegram-form fieldset{border:0;padding:0;min-width:0;margin:0}
.telegram-form legend{padding:0;margin-bottom:var(--space-4)}
.telegram-actions{display:flex;gap:var(--space-3);flex-wrap:wrap}
</style>
