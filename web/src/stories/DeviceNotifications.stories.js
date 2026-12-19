import {onMounted,ref,toRaw,watch} from 'vue';
import PinDialog from '../components/PinDialog.vue';
import TelegramPage from '../pages/TelegramPage.vue';
import AppButton from '../components/AppButton.vue';
import {usePreferences} from '../preferences.js';

const client={ip:'10.20.0.115',mac:'02:00:00:00:00:15',hostname:'Living room TV'};

export default {
 title:'Settings/Device notifications',
 parameters:{layout:'padded'},
};

function deviceStory(args){
 return {
  components:{PinDialog,AppButton},
  setup(){
   const {t}=usePreferences(),open=ref(false),savedClient=ref(structuredClone(toRaw(args.client)));
   function show(){open.value=true;}
   function save(value){savedClient.value={...savedClient.value,...value};open.value=false;}
   watch(()=>args.client,value=>{savedClient.value=structuredClone(toRaw(value));},{deep:true});
   onMounted(show);
   return {args,t,open,savedClient,show,save};
  },
  template:`<div><AppButton @click="show">{{t('Изменить')}}</AppButton>
   <PinDialog :open="open" :client="savedClient" :disabled="args.readOnly" @close="open=false" @save="save" />
  </div>`,
 };
}
export const Client={args:{client,readOnly:false},render:deviceStory};
export const ClientTrackingEnabled={args:{client:{...client,trackState:true},readOnly:false},render:deviceStory};
export const TransitDevice={args:{client:{ip:'192.0.2.24',hostname:'Work laptop',transit:true},readOnly:false},render:deviceStory};
export const ReadOnlyDevice={args:{client:{...client,trackState:true},readOnly:true},render:deviceStory};

function telegramStory(args){
 return {
  components:{TelegramPage},
  setup(){
   const {t}=usePreferences();
   let saved={enabled:args.enabled,chatId:'123456',chatIds:['123456'],chatNames:{'123456':'Home'},language:'en',categories:['gateways','services',...(args.deviceEvents?['devices']:[])]};
   const delivery={pending:0,lastDelivered:null,error:''};
   async function api(path,options={}){
    if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');
    if(path==='telegram'){
     if(options.method==='PUT'){
      const {token,...settings}=JSON.parse(options.body);
      saved=structuredClone(settings);
     }
     return {...structuredClone(saved),hasToken:true,delivery:{...delivery}};
    }
    if(path==='telegram/chats')return {chats:[{id:'123456',name:'Home'},{id:'789012',name:'Family'}]};
    if(path==='telegram/test')return {ok:true};
    throw Error('Unexpected story API request.');
   }
   return {t,api};
  },
  template:'<TelegramPage :api="api" />',
 };
}
export const Telegram={args:{enabled:true,deviceEvents:false},render:telegramStory};
export const TelegramDeviceEventsEnabled={args:{enabled:true,deviceEvents:true},render:telegramStory};
export const TelegramDisabled={args:{enabled:false,deviceEvents:true},render:telegramStory};
