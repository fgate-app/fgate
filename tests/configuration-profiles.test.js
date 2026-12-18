import {randomUUID} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ConfigurationBackups,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
import {createConfigurationGatewayValidator,validateConfigurationProfiles,validateConfigurationRepositories} from '../server/configuration-repositories.js';
import {nativeFixtures} from './fixtures/mihomo-proxies.js';
import {gatewayEditor} from '../server/gateway-editor.js';
import {normalizeTorSettings} from '../shared/tor.js';
import {createServer} from '../server/index.js';
const password='Synthetic profile backup password',secret='Synthetic profile encryption secret';
async function fixture(work){
 const dir=mkdtempSync(join(tmpdir(),'fg-profile-backup-')),store=new Store(':memory:'),auth=new Auth(store.db);await auth.create({username:'admin',password},true);
 const socks=store.importProfile({value:'socks5://user:synthetic@proxy.example:1080#Synthetic'}),vless=store.importProfile({value:'vless://00000000-0000-4000-8000-000000000001@vless.example:443?security=none&type=xhttp&path=%2F#VLESS'});
 try{await work({dir,store,auth,socks,vless,backups:new ConfigurationBackups(store,{stateDir:dir})});}finally{store.close();rmSync(dir,{recursive:true,force:true});}
}

test('standalone and builtin malformed configs fail validation without changing working data or sessions',()=>fixture(async({store,auth,backups,socks,vless})=>{
 const original=backups.capture(),session=await auth.login('admin',password,'synthetic');
 const cfg=(s,id)=>s.tables.profile_configs.find(row=>row.profile_id===id),builtin=(s,engine)=>s.tables.profiles.find(row=>row.engine===engine);
 const cases=[
  s=>cfg(s,socks.id).config='not a proxy configuration',
  s=>{s.tables.profiles.find(p=>p.id===socks.id).enabled=0;cfg(s,socks.id).config='not a proxy configuration';},s=>cfg(s,socks.id).config='',s=>cfg(s,socks.id).config='http://proxy.example:1080',
  s=>cfg(s,socks.id).config='ss://not-a-socks-config',s=>cfg(s,socks.id).engine='unsupported-engine',
  s=>s.tables.profiles.find(row=>row.id===socks.id).engine='unsupported-engine',s=>s.tables.profiles.find(row=>row.id===socks.id).engine='xray',
  s=>s.tables.profile_configs=s.tables.profile_configs.filter(row=>row.profile_id!==socks.id),
  s=>cfg(s,socks.id).profile_id='missing-profile',s=>s.tables.profiles.find(row=>row.id===socks.id).enabled=7,
  s=>cfg(s,vless.id).config='{',s=>cfg(s,vless.id).config=JSON.stringify({outbounds:[]}),
  s=>cfg(s,builtin(s,'tor').id).config='[]',s=>cfg(s,builtin(s,'tor').id).config='{',
  s=>cfg(s,builtin(s,'tor').id).config=JSON.stringify({mode:'unsupported'}),
  s=>cfg(s,builtin(s,'lantern').id).config='null',s=>cfg(s,builtin(s,'lantern').id).config='[]',
  s=>cfg(s,builtin(s,'geph').id).config=JSON.stringify({keyRevision:42}),
  s=>cfg(s,builtin(s,'zapret').id).config='not-a-service-config',
  s=>s.tables.profile_configs.push({profile_id:builtin(s,'direct').id,engine:'direct',config:'not-json'}),
  s=>s.tables.profiles.find(row=>row.id===socks.id).builtin=1,
  s=>{const row=cfg(s,socks.id);row.engine='mihomo';s.tables.profiles.find(p=>p.id===socks.id).engine='mihomo';row.config=JSON.stringify({mihomo:{type:'trojan',server:'proxy.example',port:443,password:'synthetic','dialer-proxy':'DIRECT'}});},
 ];
 for(const [index,damage] of cases.entries()){const snapshot=structuredClone(original);damage(snapshot);assert.throws(()=>backups.validate(snapshot),error=>error.status===400 && error.message==='Invalid configuration file.',String(index));}
 assert.deepEqual(backups.capture().tables,original.tables);assert.ok(auth.session(session.token));
}));

test('all imported transport shapes, disabled/wrapped gateways and builtins survive encrypted restore',()=>fixture(async({store,backups,socks})=>{
 store.importProfile({value:'ss://'+Buffer.from('aes-128-gcm:synthetic').toString('base64url')+'@outline.example:8388#Outline'});
 for(const [type,fields] of Object.entries(nativeFixtures)){
  const proxy={type,server:'192.0.2.1',port:443,...fields};if(['tailscale','zerotier','easytier'].includes(type)){delete proxy.server;delete proxy.port;}
  store.importMihomoProfile({name:'Synthetic '+type},proxy);
 }
 store.importNativeProfile({name:'Legacy Hysteria'},{type:'hysteria2',server:'proxy.example',port:443,password:'synthetic'});
 store.importNativeProfile({name:'Legacy WireGuard'},{type:'wireguard',server:'proxy.example',port:443,ip:'10.0.0.2','private-key':Buffer.alloc(32,1).toString('base64'),'public-key':Buffer.alloc(32,2).toString('base64'),udp:true});
 const tor=store.profiles().find(row=>row.engine==='tor'),copy={...store.profileSnapshot(tor.id).profile,id:randomUUID(),name:'Alternate Tor',builtin:0,enabled:0};
 // Legacy custom Tor snapshots remain editable even though new Tor is built in.
 const columns=Object.keys(copy);store.db.prepare('INSERT INTO profiles ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')').run(...columns.map(key=>copy[key]));
 store.db.prepare('INSERT INTO profile_configs VALUES (?,?,?)').run(copy.id,'tor',JSON.stringify(normalizeTorSettings({mode:'auto'})));
 store.updateProfile(socks.id,{gatewayId:tor.id,enabled:false});
 const snapshot=backups.capture(),file=await encryptConfiguration(snapshot,secret),targetDir=mkdtempSync(join(tmpdir(),'fg-profile-target-')),target=new Store(':memory:');new Auth(target.db);
 try{const restore=new ConfigurationBackups(target,{stateDir:targetDir});restore.apply(restore.validate(await decryptConfiguration(file,secret)));assert.deepEqual(restore.capture().tables,snapshot.tables);assert.equal(target.profileSnapshot(socks.id).profile.gateway_id,tor.id);assert.equal(target.profileSnapshot(socks.id).profile.enabled,0);assert.equal(gatewayEditor(target.profileSnapshot(copy.id)).settings.mode,'auto');}finally{target.close();rmSync(targetDir,{recursive:true,force:true});}
}));

test('legacy engine inference, missing default module configs and unconfigured drafts remain restorable',()=>fixture(async({store,backups,socks})=>{
 const draft=store.addProfile({name:'SSTP draft',protocol:'sstp'}),snapshot=backups.capture();
 snapshot.tables.profiles.find(row=>row.id===socks.id).engine=null;
 const direct=snapshot.tables.profiles.find(row=>row.engine==='direct');delete direct.engine;
 const modules=snapshot.tables.profiles.filter(row=>['tor','lantern','geph'].includes(row.engine));snapshot.tables.profile_configs=snapshot.tables.profile_configs.filter(row=>!modules.some(p=>p.id===row.profile_id));
 for(const row of modules)delete row.engine;
 const normalized=backups.validate(snapshot);assert.equal(normalized.tables.profiles.find(row=>row.id===socks.id).engine,'socks5');assert.ok(!normalized.tables.profile_configs.some(row=>row.profile_id===draft.id));
 for(const row of modules){const config=normalized.tables.profile_configs.find(c=>c.profile_id===row.id);assert.equal(config.engine,row.protocol);assert.equal(config.config,row.protocol==='tor'?JSON.stringify(normalizeTorSettings()):'{}');}
 assert.equal(direct.engine,'direct');normalized.tables.profile_configs.push({profile_id:direct.id,engine:'direct',config:'{}'});assert.doesNotThrow(()=>backups.validate(normalized));
 const targetDir=mkdtempSync(join(tmpdir(),'fg-legacy-profile-')),target=new Store(':memory:');new Auth(target.db);
 try{const restore=new ConfigurationBackups(target,{stateDir:targetDir});restore.apply(normalized);const editor=gatewayEditor(target.profileSnapshot(socks.id));assert.equal(editor.type,'socks5');target.updateProfile(socks.id,{name:'Restored proxy'});assert.equal(target.profileSnapshot(socks.id).profile.name,'Restored proxy');assert.ok(target.profiles().some(p=>p.id===draft.id));}finally{target.close();rmSync(targetDir,{recursive:true,force:true});}
}));

test('backups predating module gateways reopen with disabled defaults and unchanged existing routes',()=>fixture(async({backups,socks})=>{
 const snapshot=backups.capture(),moduleIds=new Set(snapshot.tables.profiles.filter(row=>['tor','lantern','geph'].includes(row.engine)).map(row=>row.id));snapshot.tables.profiles=snapshot.tables.profiles.filter(row=>!moduleIds.has(row.id));snapshot.tables.profile_configs=snapshot.tables.profile_configs.filter(row=>!moduleIds.has(row.profile_id));delete snapshot.repositories.geph_credentials;
 const dir=mkdtempSync(join(tmpdir(),'fg-old-module-backup-'));let target=new Store(join(dir,'db'));new Auth(target.db);
 try{const restore=new ConfigurationBackups(target,{stateDir:dir});restore.apply(restore.validate(snapshot));target.close();target=new Store(join(dir,'db'));for(const engine of ['tor','lantern','geph']){const row=target.profiles().find(p=>p.engine===engine);assert.ok(row);assert.equal(row.enabled,false);}assert.equal(target.profileSnapshot(socks.id).config.config,snapshot.tables.profile_configs.find(c=>c.profile_id===socks.id).config);}finally{target.close();rmSync(dir,{recursive:true,force:true});}
}));

test('payload parsing is shared across tables, members and cache but never bypasses snapshot metadata checks',()=>{
 let parses=0;const parse=snapshot=>{parses++;return snapshot.config.engine==='xray'?'vless':'socks5';};
 const profile={id:'profile-a',name:'Synthetic',protocol:'socks5',engine:'socks5',builtin:0,enabled:0},config={profile_id:profile.id,engine:'socks5',config:'socks5://proxy.example:1080'},tables={profiles:[profile],profile_configs:[config]};
 const validate=createConfigurationGatewayValidator({parse});validateConfigurationProfiles(tables,{validateGateway:validate});
 const cached={profile:{...profile,id:'cached-id'},config:{...config,profile_id:'cached-id'}},repositories={access_points:[],gateway_deployments:[],geph_credentials:[],gateway_subscriptions:[{id:'source',name:'Synthetic',secrets:{url:'https://subscription.example/',records:[{key:'key',label:'Synthetic',type:'socks5',snapshot:cached}]},members:[{key:'key',profileId:profile.id}]}]};
 validateConfigurationRepositories(repositories,tables,{validateGateway:validate});assert.equal(parses,1);
 assert.throws(()=>validate({...cached,config:{...cached.config,profile_id:'mismatched'}}));assert.throws(()=>validate({...cached,profile:{...cached.profile,builtin:1}}));assert.throws(()=>validate(cached,'vless'));assert.equal(parses,1);
 validate({...cached,config:{...cached.config,config:config.config+'/different'}});assert.equal(parses,2);
 validate({profile:{...cached.profile,engine:'xray'},config:{...cached.config,engine:'xray'}},'vless');assert.equal(parses,3);
 createConfigurationGatewayValidator({parse})(cached);assert.equal(parses,4,'a new validation must not retain previous results');
});

test('HTTP preview and restore reject a malformed standalone config before maintenance or revocation',()=>fixture(async({dir,store,backups,socks})=>{
 const previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;let prepared=0,stopped=0,cloudChecked=0;
 const server=createServer(store,{resourceFetch:async()=>new Response('',{status:404}),maintenanceRuntime:{prepare:async()=>{prepared++;},stop:async()=>{stopped++;},restart:async()=>{}},cloudRestoreCheck:async()=>{cloudChecked++;return {reset:false,state:'not-configured'};}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password})}),session=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0],before=backups.capture(),bad=structuredClone(before);bad.tables.profile_configs.find(row=>row.profile_id===socks.id).config='not a proxy configuration';const file=await encryptConfiguration(bad,secret);
  for(const path of ['preview','restore']){const response=await fetch(base+'/api/configuration/'+path,{method:'POST',headers:{cookie,'x-csrf-token':session.csrf,'content-type':'application/json'},body:JSON.stringify({file,secret,confirm:true})});assert.equal(response.status,400);assert.deepEqual(await response.json(),{error:'Invalid configuration file.'});}
  assert.equal(prepared,0);assert.equal(stopped,0);assert.equal(cloudChecked,0);assert.equal(backups.list().length,0);assert.deepEqual(backups.capture().tables,before.tables);assert.deepEqual(backups.capture().repositories,before.repositories);assert.equal((await(await fetch(base+'/api/auth/session',{headers:{cookie}})).json()).user.id,session.user.id);
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}));
