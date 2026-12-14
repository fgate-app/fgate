<script setup>
import {ref,computed,onMounted,onUnmounted,watch} from 'vue';
import {demoTrafficAt} from './traffic.js';
import {createDemoStore} from './store.js';
import {usePreferences} from '../src/preferences.js';
import {buildNetworkArchitectureLayout} from '../src/lib/network-architecture-layout.js';
import {isInteractive} from '../src/lib/interactions.js';
import {gatewayActions,architectureCreateActions} from '../src/lib/entity-actions.js';
import AppNavigation from '../src/components/AppNavigation.vue';
import BrandLogo from '../src/components/BrandLogo.vue';
import AppButton from '../src/components/AppButton.vue';
import AppIcon from '../src/components/AppIcon.vue';
import AppSelect from '../src/components/AppSelect.vue';
import AppTabBar from '../src/components/AppTabBar.vue';
import AppTab from '../src/components/AppTab.vue';
import AppToast from '../src/components/AppToast.vue';
import ConfirmDialog from '../src/components/ConfirmDialog.vue';
import NetworkArchitectureCard from '../src/components/NetworkArchitectureCard.vue';
import OverviewDashboard from '../src/components/OverviewDashboard.vue';
import TrafficChart from '../src/components/TrafficChart.vue';
import GatewaysPage from '../src/pages/GatewaysPage.vue';
import ConnectionGroupsPage from '../src/pages/ConnectionGroupsPage.vue';
import GatewaySubscriptions from '../src/components/GatewaySubscriptions.vue';
import ExitDialog from '../src/components/ExitDialog.vue';
import RoutesPage from '../src/pages/RoutesPage.vue';
import ClientsSection from '../src/pages/ClientsSection.vue';
import ConnectionJournalPage from '../src/pages/ConnectionJournalPage.vue';
import {notify} from '../src/lib/toasts.js';
const {t,locale,theme,languageOptions}=usePreferences();
const text=(en,ru)=>locale.value==='ru'?ru:en;
const store=createDemoStore(localStorage),revision=ref(0),busy=ref(false),mobile=ref(false);
const pages=['Обзор','Архитектура сети','Подключения','Клиенты','Маршруты','Журнал'];
const paths={'Обзор':'overview','Архитектура сети':'architecture','Подключения':'gateways','Клиенты':'devices','Маршруты':'rules','Журнал':'connections'};
const page=ref('Обзор'),section=ref('gateways'),routeSection=ref('Домены и IP');
function restore(){const [p,s]=location.hash.slice(1).split('/');page.value=pages.find(key=>paths[key]===p)||'Обзор';section.value=['groups','subscriptions'].includes(s)?s:'gateways';}
restore();window.addEventListener('hashchange',restore);watch([page,section],()=>{location.hash=paths[page.value]+(page.value==='Подключения'&&section.value!=='gateways'?'/'+section.value:'');mobile.value=false;});
const profiles=ref([]),groups=ref([]),telemetry=ref(null),metrics=ref(null),samples=ref([]),graph=ref({nodes:[],edges:[]});
const filter=ref({query:'',status:'',type:''}),filterOpen=ref(false),routeFilter=ref({connection:'',query:''}),clientFilter=ref({query:'',status:'',address:'',accessPoint:''}),journalFilter=ref({client:'',query:'',status:'',network:'',route:''});
const editor=ref(false),editing=ref(null),subscriptions=ref(),groupPage=ref(),routePage=ref(),confirm=ref(null);
const can=permission=>['read','profiles:write','settings:write'].includes(permission);
async function refresh(){profiles.value=await store.api('profiles');groups.value=await store.api('connection-groups');await tick();}
async function tick(){telemetry.value=await store.api('profiles/telemetry');metrics.value=await store.api('dashboard');graph.value=buildNetworkArchitectureLayout(await store.api('dashboard/architecture'));const m=metrics.value;samples.value=[...samples.value,{time:Date.now(),cpu:m.cpu.percent,memory:m.memory.percent,upload:m.traffic.uploadRate,download:m.traffic.downloadRate}].slice(-61);}
const api=async(...args)=>{const before=store.revision;const data=await store.api(...args);if(before!==store.revision){revision.value++;await refresh();}return data;};
async function run(action){if(busy.value)return;busy.value=true;try{return await action();}catch(error){notify(error.message,'error');}finally{busy.value=false;}}
const askConfirm=(title,message,action,confirmLabel)=>{confirm.value={title,message,action,confirmLabel};};
async function confirmed(){const item=confirm.value;confirm.value=null;await run(item.action);}
function reset(){askConfirm(text('Reset demo?','Сбросить демо?'),text('Your local demo changes will be removed.','Ваши локальные изменения демо будут удалены.'),()=>{store.reset();location.reload();});}
const name=p=>p.builtin?t(p.name):p.name;
const actions=p=>gatewayActions(p,{t,can}).filter(a=>a.value!=='diagnostics'&&(!p.builtin||a.value!=='edit'));
function row(p,event){if(!isInteractive(event)&&!p.builtin){editing.value=p;editor.value=true;}}
function gatewayAction(p,value){if(value==='edit'){editing.value=p;editor.value=true;}else if(value==='delete')askConfirm(t('Удалить'),p.name,()=>api('profiles/'+p.id,{method:'DELETE'}));else if(value==='routes'){routeFilter.value={connection:p.id,query:''};page.value='Маршруты';}else if(value==='journal')page.value='Журнал';else if(value==='subscription-refresh')run(()=>api('gateway-subscriptions/'+p.subscriptionId+'/refresh',{method:'POST'}));}
async function add(payload){await run(async()=>{await api(editing.value?'profiles/'+editing.value.id:'profiles/import',{method:editing.value?'PUT':'POST',body:JSON.stringify(payload)});editor.value=false;});}
const count=id=>{revision.value;return store.snapshot().routes.groups.filter(r=>r.routeId===id).length;};
function create(value){if(value==='gateway'){editing.value=null;editor.value=true;}if(value==='group'){page.value='Подключения';section.value='groups';setTimeout(()=>groupPage.value?.createEntity(),0);}if(value==='rule'){page.value='Маршруты';setTimeout(()=>routePage.value?.createEntity?.('group'),0);}}
let timer;onMounted(async()=>{await refresh();const now=Date.now();samples.value=Array.from({length:61},(_,i)=>{const time=now-(60-i)*5000,traffic=demoTrafficAt(time);return {time,cpu:14+traffic.downloadRate/800000,memory:31,upload:traffic.uploadRate,download:traffic.downloadRate};});timer=setInterval(()=>tick().catch(e=>notify(e.message,'error')),5000);});onUnmounted(()=>{clearInterval(timer);window.removeEventListener('hashchange',restore);});
const modeLabel=computed(()=>text('Interactive demo · Changes stay in this browser. No real connections.','Интерактивное демо · Изменения только в этом браузере. Подключения имитируются.'));
</script>
<template>
<div class="shell demo-shell" :class="{'demo-menu-open':mobile}">
 <aside><a class="brand" href="#overview" @click="page='Обзор'"><BrandLogo/><span class="brand-wordmark">FreedomGate</span></a><AppNavigation :pages="pages" v-model="page"/><div class="aside-bottom"><TrafficChart compact :samples="samples"/><div class="form-section demo-preferences"><AppSelect v-model="locale" :label="t('Язык')" :options="languageOptions"/><AppSelect v-model="theme" :label="t('Тема')" :options="[{value:'dark',label:t('Тёмная')},{value:'light',label:t('Светлая')}]"/><AppButton variant="secondary" @click="reset">{{text('Reset demo','Сбросить демо')}}</AppButton></div></div></aside>
 <header class="mobile-topbar"><AppButton variant="blanc" icon-only :aria-label="t('Открыть меню')" @click="mobile=!mobile"><AppIcon name="menu"/></AppButton><a class="mobile-brand" href="#overview">FreedomGate Demo</a><AppButton variant="blanc" @click="locale=locale==='ru'?'en':'ru'">{{locale==='ru'?'EN':'RU'}}</AppButton></header>
 <main :class="{'architecture-page':page==='Архитектура сети'}"><header><div class="page-heading"><h1>{{t(page)}}</h1></div><div v-if="page==='Архитектура сети'" id="architecture-page-actions" /></header><div class="demo-notice" role="note">{{modeLabel}}</div>
 <OverviewDashboard v-if="page==='Обзор'" :metrics="metrics" :samples="samples" />
 <NetworkArchitectureCard v-if="page==='Архитектура сети'" full-page :graph="graph" :create-actions="architectureCreateActions({t,can})" :node-actions="()=>[]" @create="create" />
 <template v-if="page==='Подключения'"><AppTabBar class="settings-tabs" v-model="section" :label="t('Подключения')" id="demo-gateways"><AppTab value="gateways">{{t('Подключения')}}</AppTab><AppTab value="subscriptions">{{t('Подписки')}}</AppTab><AppTab value="groups">{{t('Группы')}}</AppTab></AppTabBar>
 <GatewaysPage v-if="section==='gateways'" v-model:filter="filter" v-model:filter-open="filterOpen" :profiles="profiles" :busy="busy" :can="p=>p==='profiles:write'" :telemetry="telemetry" :api="api" :route-count="count" :actions="actions" :display-name="name" :exit-type="p=>p.engine==='direct'?t('прямой выход'):p.protocol.toUpperCase()" @add="editing=null;editor=true" @subscription="section='subscriptions';subscriptions.add()" @row="row" @toggle="(p,enabled)=>run(()=>api('profiles/'+p.id,{method:'PUT',body:JSON.stringify({enabled})}))" @action="gatewayAction"/>
 <ConnectionGroupsPage v-if="section==='groups'" ref="groupPage" :groups="groups" :profiles="profiles" :telemetry="telemetry" :api="api" :run="run" :can="can" :ask-confirm="askConfirm" :busy="busy" :route-count="count" @changed="refresh" @routes="id=>{routeFilter={connection:id,query:''};page='Маршруты'}"/>
 <GatewaySubscriptions ref="subscriptions" :api="api" :revision="profiles" :telemetry="telemetry" :active="section==='subscriptions'" @changed="refresh" @created="section='subscriptions'"/>
 </template>
 <RoutesPage v-if="page==='Маршруты'" ref="routePage" v-model="routeSection" v-model:filter="routeFilter" :api="api" :run="run" :can="can" :ask-confirm="askConfirm" :profiles="profiles" :connection-groups="groups" :telemetry="telemetry" :busy="busy"/>
 <ClientsSection v-if="page==='Клиенты'" v-model="clientFilter" :api="api" :run="run" :can="can" :busy="busy" @journal="c=>{journalFilter.client=c.ip;page='Журнал'}"/>
 <ConnectionJournalPage v-if="page==='Журнал'" v-model="journalFilter" :api="api" :can="can" :ask-confirm="askConfirm"/>
 </main>
 <ExitDialog :open="editor" :profile="editing" :profiles="profiles" :load-config="id=>api('profiles/'+id+'/config')" :disabled="busy" @close="editor=false" @add="add"/>
 <ConfirmDialog :open="!!confirm" :title="confirm?.title" :message="confirm?.message" :confirm-label="confirm?.confirmLabel" @close="confirm=null" @confirm="confirmed"/>
 <AppToast/>
</div>
</template>
