import {ref,watch,toRaw} from 'vue';
import NetworkPage from '../pages/NetworkPage.vue';
import {normalizeNetworkSetup} from '../../../shared/network.js';
import {usePreferences} from '../preferences.js';

const interfaces=[
 {name:'eth0',type:'ethernet',state:'up',carrier:true,addresses:['192.0.2.2/24']},
 {name:'eth1',type:'ethernet',state:'up',carrier:true,addresses:[]},
 {name:'wlan0',type:'wifi',state:'up',carrier:true,addresses:[]},
];
const base=normalizeNetworkSetup({
 uplink:{interface:'eth0'},
 client:{interface:'wlan0',type:'ap',ssid:'FreedomGate Demo',password:'demo-wifi-password',subnet:'10.20.0.1/24'},
 dhcp:{start:'10.20.0.100',end:'10.20.0.200'},
 wired:{interface:'eth1'},
 transit:{interface:'eth0',returnGateway:'192.0.2.1',routeId:'builtin-auto'},
});

export default {
 title:'Settings/Network settings',
 component:NetworkPage,
 args:{setup:base,interfaces,readOnly:false},
 argTypes:{setup:{control:'object'},interfaces:{control:'object'},readOnly:{control:'boolean'}},
 render:args=>({
  components:{NetworkPage},
  setup(){
   const {t}=usePreferences(),notice=ref('');
   // Each mounted story owns its configuration. No requests reach the host.
   let saved=structuredClone(toRaw(args.setup));
   watch(()=>args.setup,value=>{saved=structuredClone(toRaw(value));notice.value='';},{deep:true});
   const api=async(path,options={})=>{
    if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');
    if(path==='network/apply'){saved=normalizeNetworkSetup(JSON.parse(options.body));notice.value='';}
    else if(path!=='network')throw Error('Unexpected story API request.');
    return {setup:structuredClone(saved),interfaces:structuredClone(toRaw(args.interfaces)),plan:[],warnings:[]};
   };
   return {args,t,notice,api,run:action=>action(),can:()=>!args.readOnly,
    groups:[{id:'builtin-auto',name:'Auto'},{id:'demo-europe',name:'Europe'}],
    profiles:[{id:'builtin-direct',name:'Direct'},{id:'demo-vpn',name:'Demo VPN'}]};
  },
  template:`<div class="card-stack" style="max-width:1200px;min-width:0">
   <NetworkPage :key="JSON.stringify([args.setup,args.interfaces])" :api="api" :run="run" :can="can" :busy="false" :groups="groups" :profiles="profiles" @notice="notice='Changes applied.'" />
   <output v-if="notice" role="status">{{t(notice)}}</output>
  </div>`,
 }),
};

export const AccessPoint={};
export const TransitAndAccessPoint={args:{setup:{...base,transit:{...base.transit,enabled:true}}}};
export const RestrictedTransit={args:{setup:{...base,transit:{...base.transit,enabled:true,mode:'manual',subnets:['192.0.2.0/24','198.51.100.0/24']}}}};
export const AccessPointAndWiredVlan={args:{setup:{...base,wired:{...base.wired,enabled:true,interface:'eth0',vlanId:'20'}}}};
export const EthernetVlan={args:{setup:{...base,client:{...base.client,type:'ethernet',interface:'eth0',vlanId:'20'}}}};
export const ReadOnly={args:{readOnly:true,setup:{...base,transit:{...base.transit,enabled:true}}}};

export const InterfaceStatuses={args:{interfaces:interfaces.map(item=>({...item,...(item.name==='eth0'?{state:'unknown',carrier:null}:item.name==='eth1'?{state:'down',carrier:false}:{} )}))}};

export const WithoutWifiAdapter={args:{interfaces:interfaces.filter(item=>item.type!=='wifi'),setup:{...base,wired:{...base.wired,enabled:true}}}};
export const WiredOnly={args:{interfaces:interfaces.filter(item=>item.type!=='wifi'),setup:{...base,client:{...base.client,type:'ethernet',interface:'eth1'}}}};
export const DisconnectedWifiAdapter={args:{setup:{...base,client:{...base.client,interface:'wlx001122334455'}},interfaces:interfaces.map(item=>item.type==='wifi'?{...item,name:'wlx001122334455',state:'down',carrier:false}:item)}};

export const WirelessDisabled={args:{setup:{...base,client:{...base.client,enabled:false}}}};
