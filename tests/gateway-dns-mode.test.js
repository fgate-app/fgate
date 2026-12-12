import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';

for(const mode of ['redir-host','fake-ip'])test(`gateway switches, wrapping and route assignments preserve ${mode} DNS`,()=>{
 const settings={...structuredClone(defaultDnsSettings),enhancedMode:mode,fakeIpRange:'198.19.0.1/24'},before=structuredClone(settings);
 const routes={devices:[],groups:[],configs:[],profiles:[]};
 const options={controllerSecret:'isolated-fixture'};
 const expected=parse(buildMihomoConfig(settings,options,routes)).dns;
 for(const engine of ['tor','lantern','geph'])for(const enabled of [false,true])for(const assigned of [false,true]){
  const id='gateway-fixture',policy={...routes,profiles:[{id,engine,enabled}],configs:[{profile_id:id,engine,config:'{}'}],bridges:{[id]:{port:12345,udp:false}},groups:assigned?[{id:'rule',entries:['example.com'],route_id:id}]:[]};
  assert.deepEqual(parse(buildMihomoConfig(settings,options,policy)).dns,expected,`${engine}/${enabled}/${assigned}`);
  policy.profiles.push({id:'wrapped-fixture',engine:'mihomo',enabled:true,gatewayId:id});policy.configs.push({profile_id:'wrapped-fixture',engine:'mihomo',config:JSON.stringify({type:'socks5',server:'192.0.2.1',port:1080})});
  assert.deepEqual(parse(buildMihomoConfig(settings,options,policy)).dns,expected,`wrapped in ${engine}/${enabled}`);
 }
 assert.deepEqual(settings,before,'generation must not rewrite saved settings');
});
