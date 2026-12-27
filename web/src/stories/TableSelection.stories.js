import {ref,computed} from 'vue';
import AppTableSelection from '../components/AppTableSelection.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import AppTable from '../components/AppTable.vue';
import ClientsPage from '../pages/ClientsPage.vue';
import {bulkClientId} from '../../../shared/table-bulk.js';
import AppSwitch from '../components/AppSwitch.vue';
import AppDataCard from '../components/AppDataCard.vue';
import AppGridFilterToggle from '../components/AppGridFilterToggle.vue';
import {useTableSelection} from '../composables/useTableSelection.js';
import {usePreferences} from '../preferences.js';
const base=[{id:'direct',name:'Direct',engine:'direct',builtin:true},{id:'tor',name:'Tor',engine:'tor',builtin:true,enabled:true},{id:'a',name:'Europe',engine:'mihomo',enabled:true,subscriptionId:'demo'},{id:'b',name:'USA',engine:'mihomo',enabled:false,subscriptionId:'demo'}];
export default {title:'Components/Table selection',component:AppTableSelection,args:{mode:'off',busy:false,many:false,filterOpen:false,filterActive:false},render:args=>({components:{AppTableSelection,AppTable,AppDataCard,AppGridFilterToggle,ConfirmDialog,AppSwitch},setup(){const {t}=usePreferences(),confirm=ref(false),filterOpen=ref(args.filterOpen),rows=ref(args.many?[...base,...Array.from({length:40},(_,i)=>({id:'row-'+i,name:'Gateway '+(i+1),engine:'mihomo',enabled:true,subscriptionId:'demo'}))]:base.map(row=>({...row}))),selection=useTableSelection(computed(()=>rows.value),'profiles');if(args.mode!=='off'){selection.toggle();if(args.mode==='all')selection.setAll(true);else if(args.mode==='mixed')selection.set(rows.value[1],true);else if(args.mode!=='empty')selection.set(rows.value[2],true);}function action(value){if(value==='delete'){confirm.value=true;return;}else if(value==='enable'||value==='disable')for(const row of rows.value)if(selection.ids.has(row.id))row.enabled=value==='enable';selection.clear();}function remove(){rows.value=rows.value.filter(row=>!selection.ids.has(row.id));selection.clear();confirm.value=false;}return {args,rows,selection,action,t,confirm,remove,filterOpen};},template:`<div style="max-width:1000px;margin:auto"><AppDataCard :title="t('Подключения')" :count="rows.length"><AppTable class="data-table"><thead><tr><AppTableSelection part="header" :selection="selection" :busy="args.busy"/><th class="toggle-col"></th><th>{{t('Название')}}</th><th>{{t('Статус')}}</th><th class="actions-col filter-column-head"><AppTableSelection :selection="selection" :busy="args.busy"/><AppGridFilterToggle :open="filterOpen" :active="args.filterActive" @toggle="filterOpen=!filterOpen" /></th></tr></thead><tbody><tr v-for="row in rows" :key="row.id"><AppTableSelection part="row" :selection="selection" :row="row" :busy="args.busy"/><td class="toggle-cell"><AppSwitch v-if="row.engine!=='direct'" size="s" :label="row.name" hide-label :model-value="row.enabled!==false" :disabled="args.busy" @update:model-value="row.enabled=$event" /></td><td class="name-cell">{{row.name}}</td><td>{{t(row.enabled===false?'Отключено':'Включено')}}</td><td class="actions-cell"></td></tr></tbody></AppTable><AppTableSelection part="actions" :selection="selection" :busy="args.busy" @action="action" /></AppDataCard><ConfirmDialog :open="confirm" :title="t('tableSelection.deleteTitle')" :message="t('tableSelection.deleteMessage',{count:selection.selected.length,names:selection.selected.map(row=>row.name).join(', ')})" @close="confirm=false" @confirm="remove" /></div>`})};
export const Default={};
export const EmptySelection={args:{mode:'empty'}};
export const PartialSelection={args:{mode:'partial'}};
export const SelectAll={args:{mode:'all'}};
export const ProtectedRows={args:{mode:'mixed'}};
export const Working={args:{mode:'partial',busy:true}};
export const LongTable={args:{mode:'partial',many:true}};
export const Mobile={args:{mode:'partial'},globals:{viewport:{value:'mobile1',isRotated:false}}};

export const Clients={render:()=>({components:{ClientsPage},setup(){const clients=ref([{mac:'02:00:00:00:00:01',ip:'192.0.2.10',hostname:'Laptop',staticIp:'192.0.2.10',online:true},{mac:'02:00:00:00:00:02',ip:'192.0.2.11',hostname:'TV',staticIp:'192.0.2.11',online:false},{mac:'02:00:00:00:00:03',ip:'192.0.2.12',hostname:'Phone',online:true,expiresAt:Date.now()+3600000},{mac:'',ip:'192.0.2.13',hostname:'Transit device',transit:true,online:true},{id:'key1',remote:true,accessPointId:'demo',accessPointName:'Demo access point',hostname:'Remote device',online:true}]);const api=async(path,options)=>{if(path==='clients/bulk'){const {ids}=JSON.parse(options.body);for(const row of clients.value)if(ids.includes(bulkClientId(row)))row.staticIp=null;return {succeeded:ids,failed:[]};}return {clients:clients.value.map(row=>({...row}))};};return {api,run:action=>action(),can:()=>true};},template:'<ClientsPage :api="api" :run="run" :can="can" :busy="false" />'})};

export const FilterOpen={args:{filterOpen:true}};
export const FilterAppliedClosed={args:{filterActive:true}};
