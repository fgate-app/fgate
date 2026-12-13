// Ephemeral credentials enter through stdin; YAML stays in the private fixture.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parse,stringify} from 'yaml';
import {configRecords} from '../shared/gateway-config.js';
import {Store} from '../server/store.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
export function sshNativeConfig({username,privateKey,hostKey}){
 const store=new Store(':memory:');
 try{
  const profile=store.importProfile({value:configRecords(JSON.stringify({proxies:[{name:'SSH acceptance',type:'ssh',server:'127.0.0.1',port:18443,username,'private-key':privateKey,'host-key':[hostKey]}]}))[0]});
  const data=parse(buildMihomoConfig(defaultDnsSettings,{}, {profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all(),groups:[],devices:[]}));
  const proxy=data.proxies.find(p=>p.type==='ssh');
  data.tun.enable=false;data['mixed-port']=0;data['external-controller']='127.0.0.1:19090';data.secret='isolated-ssh-acceptance';
  data.listeners=[{name:'ssh-acceptance',type:'socks',listen:'127.0.0.1',port:18080,udp:true,proxy:proxy.name}];
  data.dns={enable:true,listen:'127.0.0.1:1053','enhanced-mode':'redir-host',nameserver:['tcp://127.0.0.2:15353#'+proxy.name]};
  data.rules=['MATCH,REJECT'];data['log-level']='warning';return stringify(data);
 }finally{store.close();}
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.stdout.write(sshNativeConfig(JSON.parse(readFileSync(0,'utf8'))));
