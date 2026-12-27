// Fixture builder only. The Python runner starts binaries in isolated namespaces.
import {writeFileSync} from 'node:fs';
import {parse} from 'yaml';
import {Store} from '../server/store.js';
import {FilterPolicy} from '../server/filter-policy.js';
import {buildAdGuardConfig} from '../server/adguard.js';
import {buildMihomoConfig} from '../server/mihomo.js';
const store=new Store(':memory:');let rules=[];
const network={uplink:{interface:'lan0'},transit:{enabled:true,interface:'lan0'},client:{interface:'own0',enabled:true,subnet:'10.20.0.1/24'}};
const interfaces={lan0:[{address:'192.168.77.2'}],own0:[{address:'10.20.0.1'}]};
const filter={userRules:async()=>rules,reconcileUserRules:async(_,desired)=>{rules=desired;}};
try{
 store.addLocalRoute({alias:'fgate.home',target:'10.99.99.1'});
 const custom=store.addLocalRoute({alias:'printer.home',target:'192.168.77.2'});
 store.addLocalRoute({alias:'printer6.home',target:'2001:db8::2'});
 store.addLocalRoute({alias:'alias.home',target:'printer.home'});
 store.addLocalRoute({alias:'external.home',target:'external.test'});
 const policy=new FilterPolicy(store,filter,{network:()=>network,interfaces:()=>interfaces});
 await policy.change(()=>{});const first=[...rules];
 await policy.change(()=>store.updateLocalRoute(custom.id,{target:'10.20.0.1'}));const changed=[...rules];
 await policy.change(()=>store.removeLocalRoute(custom.id));const removed=[...rules];
 const empty=new FilterPolicy(store,filter,{network:()=>network,interfaces:()=>({})});await empty.change(()=>{});const unavailable=[...rules];
 store.setSystemLocalNameEnabled(false);await policy.change(()=>{});const disabled=[...rules];
 const adguard=parse(buildAdGuardConfig({listenPort:53}));adguard.filters=[];adguard.user_rules=first;
 const configs={};for(const mode of ['fake-ip','redir-host']){
  const config=parse(buildMihomoConfig({...store.dnsSettings(),enhancedMode:mode},{controllerSecret:'isolated-test'},{profiles:[],configs:[],devices:[],groups:[]}));
  config.tun.enable=false;config.dns.nameserver=['udp://127.0.0.1:15354'];config.dns['default-nameserver']=['127.0.0.1'];config.dns['proxy-server-nameserver']=['udp://127.0.0.1:15354'];config.dns.ipv6=true;configs[mode]=config;
 }
 writeFileSync(process.argv[2],JSON.stringify({adguard,configs,first,changed,removed,unavailable,disabled}));
}finally{store.close();}
