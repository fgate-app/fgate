import {nativeFixtures} from './fixtures/mihomo-proxies.js';
import {gatewayEditor} from '../server/gateway-editor.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ConfigurationBackups,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
import {AccessPointService} from '../server/access-points/service.js';
import {AccessPointRepository} from '../server/access-points/repository.js';
import {managedPoint} from '../server/access-points/managed.js';
import {newServer,clientConfig} from '../server/access-points/model.js';
import {fingerprint} from '../server/access-points/ssh.js';
import {newDeployment,deploymentLink} from '../server/gateway-deployments/model.js';
import {GatewayDeploymentService} from '../server/gateway-deployments/service.js';
import {GatewaySubscriptions} from '../server/gateway-subscriptions.js';
import {createServer} from '../server/index.js';
const password='Synthetic backup administrator password',secret='Synthetic portable configuration secret';
const hostKey='ssh-ed25519 '+randomBytes(32).toString('base64');
const vps={name:'Synthetic VPS',host:'192.0.2.10',username:'root',sshPort:22,publicPort:443,transportPort:7443,serverName:'www.example.com',hostKey,fingerprint:fingerprint(hostKey),sshKey:'-----BEGIN OPENSSH PRIVATE KEY-----\nsynthetic-private\n-----END OPENSSH PRIVATE KEY-----'};
async function fixture(action){
 const dir=mkdtempSync(join(tmpdir(),'fg-repository-backup-')),store=new Store(':memory:'),auth=new Auth(store.db);await auth.create({username:'admin',password},true);
 const subscriptions=new GatewaySubscriptions(store,{stateDir:dir,fetchImpl:async()=>new Response('socks5://user:password@proxy.example:1080#Synthetic%20proxy')});
 try{
  const preview=await subscriptions.preview({name:'Synthetic subscription',url:'https://subscription.example/SECRET_URL'});await subscriptions.save(null,{token:preview.token,selected:preview.selected});
  const points=new AccessPointRepository(store.db,{stateDir:dir,present:value=>value}),cloud=managedPoint(),point=newServer(vps);point.clients=[{id:randomUUID(),name:'Synthetic client',enabled:true,createdAt:new Date().toISOString()}];points.save(cloud);points.save(point);
  const deployments=new AccessPointRepository(store.db,{stateDir:dir,table:'gateway_deployments',present:value=>value});
  for(const protocol of ['vless','shadowsocks']){const row=newDeployment({...vps,host:protocol==='vless'?'192.0.2.20':'192.0.2.21',protocol});if(protocol==='vless'){row.profileId=store.importProfile({value:deploymentLink(row)}).id;row.state='completed';row.stage=null;delete row.secrets.sshKey;delete row.secrets.sshPassphrase;}deployments.save(row);}
  const backups=new ConfigurationBackups(store,{stateDir:dir});await action({dir,store,auth,backups,subscriptions,points,deployments});
 }finally{await subscriptions.close();store.close();rmSync(dir,{recursive:true,force:true});}
}

test('real models survive encrypted export and restore; service views remain usable without network access',()=>fixture(async({dir,backups})=>{
 const targetDir=mkdtempSync(join(tmpdir(),'fg-repository-target-')),target=new Store(':memory:');new Auth(target.db);let points,deployments,subscriptions;
 try{
  const source=backups.capture(),file=await encryptConfiguration(source,secret),restore=new ConfigurationBackups(target,{stateDir:targetDir});restore.apply(restore.validate(await decryptConfiguration(file,secret)));
  assert.deepEqual(restore.capture().repositories,source.repositories);
  subscriptions=new GatewaySubscriptions(target,{stateDir:targetDir});assert.equal(subscriptions.list().length,1);assert.equal(subscriptions.details(subscriptions.list()[0].id).records.length,1);
  points=new AccessPointService(target,{stateDir:targetDir,runtime:{entries:new Map(),status:async()=>'stopped',close:async()=>{}}});assert.equal((await points.list()).length,2);const local=points.repository.all().find(point=>!point.managed);assert.match(clientConfig(local,local.clients[0]).link,/^vless:/);
  deployments=new GatewayDeploymentService(target,{stateDir:targetDir});assert.equal(deployments.list().length,2);const completed=deployments.list().find(row=>row.state==='completed');assert.match(deployments.key(completed.id).link,/^vless:/);
 }finally{await points?.close();await deployments?.close();await subscriptions?.close();target.close();rmSync(targetDir,{recursive:true,force:true});}
}));

test('damaged repository schemas and mandatory references are rejected without changing source state',()=>fixture(async({store,auth,backups})=>{
 const before=backups.capture(),login=await auth.login('admin',password,'synthetic'),sessions=store.db.prepare('SELECT * FROM sessions').all();
 const mutations=[
  s=>s.repositories.gateway_subscriptions=[{id:'broken'}],
  s=>delete s.repositories.access_points,s=>delete s.repositories.gateway_subscriptions,s=>s.repositories=[],
  s=>s.repositories.gateway_subscriptions[0].secrets=[],s=>s.repositories.gateway_subscriptions[0].secrets.url='file:///secret',
  s=>s.repositories.gateway_subscriptions[0].members=null,s=>s.repositories.gateway_subscriptions[0].members[0].profileId='unknown',
  s=>s.repositories.gateway_subscriptions[0].members.push({...s.repositories.gateway_subscriptions[0].members[0]}),
  s=>s.repositories.gateway_subscriptions.push({...structuredClone(s.repositories.gateway_subscriptions[0]),id:'duplicate-owner'}),
  s=>s.repositories.gateway_subscriptions[0].intervalHours=5,s=>s.repositories.gateway_subscriptions[0].enabled='yes',
  s=>s.repositories.gateway_subscriptions[0].secrets.records={},s=>s.repositories.gateway_subscriptions[0].secrets.records[0].snapshot=null,
  s=>s.repositories.gateway_subscriptions[0].secrets.records[0].snapshot.config.config='not a config',
  s=>s.repositories.gateway_subscriptions[0].secrets.records[0].snapshot.config.engine='tor',
  s=>s.repositories.gateway_subscriptions[0].secrets.records[0].snapshot.config.profile_id='unrelated',
  s=>s.repositories.gateway_subscriptions[0].secrets.records[0].type='other',
  s=>{const r=s.repositories.gateway_subscriptions[0].secrets.records[0];r.type='mihomo:trojan';r.snapshot.profile.engine='mihomo';r.snapshot.config.engine='mihomo';r.snapshot.config.config=JSON.stringify({mihomo:{type:'trojan',server:'proxy.example',port:443,password:'synthetic','dialer-proxy':'DIRECT'}});},
  s=>s.repositories.gateway_subscriptions[0].secrets.records[0].location={countryCode:'wrong'},
  s=>s.repositories.access_points[0].secrets=null,s=>s.repositories.access_points[0].secrets.instanceId='-'.repeat(36),
  s=>s.repositories.access_points[0].clients={},s=>s.repositories.access_points[0].clients[0].password=[],
  s=>s.repositories.access_points[0].clients[0].enabled='no',s=>s.repositories.access_points[0].clients.push({...s.repositories.access_points[0].clients[0]}),
  s=>s.repositories.access_points[0].publicPort='wrong',s=>s.repositories.access_points[0].secrets.cloudSsh={},
  s=>s.repositories.access_points[1].host='not-an-ip',s=>s.repositories.access_points[1].fingerprint='changed',
  s=>s.repositories.access_points[1].secrets.realityPrivate='bad',s=>s.repositories.access_points[1].clients[0].id='../client',s=>s.repositories.access_points[1].clients[0].id='invalid-vless-id',
  s=>s.repositories.access_points[1].secrets.sshPassphrase=5,
  s=>s.repositories.gateway_deployments[0].protocol='unsupported',s=>s.repositories.gateway_deployments[0].secrets=null,
  s=>s.repositories.gateway_deployments[0].secrets.clientId='bad',s=>s.repositories.gateway_deployments[1].secrets.password=[],
  s=>s.repositories.gateway_deployments[0].state={},s=>s.repositories.gateway_deployments[0].id='../deployment'
 ];
 for(const [index,mutate] of mutations.entries()){const bad=structuredClone(before);mutate(bad);assert.throws(()=>backups.validate(bad),error=>error.status===400 && !error.message.includes('SECRET_URL'),String(index));}
 assert.deepEqual(backups.capture().tables,before.tables);assert.deepEqual(backups.capture().repositories,before.repositories);assert.deepEqual(store.db.prepare('SELECT * FROM sessions').all(),sessions);assert.ok(auth.session(login.token));
}));

test('legacy subscription cache, missing provider records, disabled nodes and detached deployments retain supported meanings',()=>fixture(async({store,backups})=>{
 const snapshot=backups.capture(),sub=snapshot.repositories.gateway_subscriptions[0];delete sub.secrets.records;delete sub.secrets.recordsComplete;delete sub.intervalHours;delete sub.enabled;delete sub.members[0].providerName;
 delete snapshot.repositories.access_points[0].clients[0].enabled;
 const deployment=snapshot.repositories.gateway_deployments[0];deployment.profileId='previously-deleted-gateway';
 snapshot.repositories.access_points[0].enabled=true;snapshot.repositories.access_points[0].state='connecting';
 snapshot.repositories.access_points[1].secrets.sshKey='';snapshot.repositories.access_points[1].name='Synthetic\tVPS';
 const normalized=backups.validate(snapshot);assert.equal(normalized.repositories.gateway_subscriptions[0].intervalHours,6);assert.equal(normalized.repositories.gateway_subscriptions[0].enabled,true);assert.equal(normalized.repositories.access_points[0].clients[0].enabled,true);assert.equal(normalized.repositories.gateway_deployments[0].profileId,null);
 const unknownCountry=backups.capture();unknownCountry.repositories.gateway_subscriptions[0].secrets.records[0].location={};assert.equal(backups.validate(unknownCountry).repositories.gateway_subscriptions[0].secrets.records[0].location,null);
 for(const enabled of [0,1]){const missing=backups.capture(),row=missing.repositories.gateway_subscriptions[0];row.members[0].missing=true;row.secrets.records=[];missing.tables.profiles.find(p=>p.id===row.members[0].profileId).enabled=enabled;assert.equal(backups.validate(missing).tables.profiles.find(p=>p.id===row.members[0].profileId).enabled,enabled);}
}));

test('cached imported protocols use the same supported model shapes as gateway import',()=>fixture(async({store,backups,subscriptions})=>{
 const row=subscriptions.repository.all()[0],add=profile=>{const snapshot=store.profileSnapshot(profile.id),editor=gatewayEditor(snapshot),key='synthetic-'+profile.id;row.members.push({key,profileId:profile.id,providerName:profile.name,missing:false});row.secrets.records.push({key,label:profile.name,type:editor.type,snapshot});};
 for(const [type,fields] of Object.entries(nativeFixtures)){
  const proxy={type,server:'192.0.2.1',port:443,...fields};if(['tailscale','zerotier','easytier'].includes(type)){delete proxy.server;delete proxy.port;}
  add(store.importMihomoProfile({name:'Synthetic '+type},proxy));
 }
 add(store.importNativeProfile({name:'Legacy Hysteria'},{type:'hysteria2',server:'proxy.example',port:443,password:'synthetic'}));
 add(store.importNativeProfile({name:'Legacy WireGuard'},{type:'wireguard',server:'proxy.example',port:443,ip:'10.0.0.2','private-key':Buffer.alloc(32,1).toString('base64'),'public-key':Buffer.alloc(32,2).toString('base64'),udp:true}));
 add(store.importProfile({value:'ss://'+Buffer.from('aes-128-gcm:synthetic-password').toString('base64url')+'@proxy.example:8388#Outline'}));
 add(store.importProfile({value:'vless://00000000-0000-4000-8000-000000000001@proxy.example:443?security=none&type=xhttp&path=%2F#VLESS'}));
 subscriptions.repository.save(row);assert.doesNotThrow(()=>backups.validate(backups.capture()));
}));

test('concurrent backup creation rechecks the limit after derivation, including separate class instances',()=>fixture(async({dir,store,backups})=>{
 const localSecret=backups.localSecret({create:true}),file=JSON.stringify(await encryptConfiguration(backups.capture(),localSecret));
 for(let i=0;i<19;i++)writeFileSync(backups.path(randomUUID()),file,{mode:0o600});
 const other=new ConfigurationBackups(store,{stateDir:dir}),results=await Promise.allSettled([backups.create(),other.create()]);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(results.find(result=>result.status==='rejected').reason.status,409);assert.equal(backups.list().length,20);
 backups.remove(backups.list()[0].id);assert.ok((await other.create()).id);assert.equal(backups.list().length,20);
}));

test('HTTP restore rejects corrupted secret repositories before maintenance, safety copy or session revocation',()=>fixture(async({dir,store,backups})=>{
 const previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;let prepared=0,stopped=0,cloudChecks=0;
 const server=createServer(store,{resourceFetch:async()=>new Response('',{status:404}),maintenanceRuntime:{prepare:async()=>{prepared++;},stop:async()=>{stopped++;},restart:async()=>{}},cloudRestoreCheck:async()=>{cloudChecks++;return {state:'available',reset:false};}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{
  const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password})}),session=await response.json(),cookie=response.headers.get('set-cookie').split(';')[0],before=backups.capture();
  const bad=structuredClone(before);bad.repositories.gateway_subscriptions[0].members[0].profileId='missing';const file=await encryptConfiguration(bad,secret);
  for(const endpoint of ['preview','restore']){const res=await fetch(base+'/api/configuration/'+endpoint,{method:'POST',headers:{cookie,'x-csrf-token':session.csrf,'content-type':'application/json'},body:JSON.stringify({file,secret,confirm:true})});assert.equal(res.status,400);assert.ok(!JSON.stringify(await res.json()).includes('SECRET_URL'));}
  assert.equal(prepared,0);assert.equal(stopped,0);assert.equal(cloudChecks,0);assert.equal(backups.list().length,0);assert.deepEqual(backups.capture().tables,before.tables);assert.deepEqual(backups.capture().repositories,before.repositories);const retained=await(await fetch(base+'/api/auth/session',{headers:{cookie}})).json();assert.equal(retained.user.id,session.user.id);assert.equal(retained.csrf,session.csrf);
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}));
test('three-hour subscription interval survives encrypted portable configuration restore',()=>fixture(async({dir,backups,subscriptions})=>{
 const id=subscriptions.list()[0].id,details=subscriptions.details(id);await subscriptions.configure(id,{name:details.name,url:details.url,enabled:true,intervalHours:3,states:details.records.map(row=>({key:row.key,enabled:row.enabled}))});
 const targetDir=mkdtempSync(join(tmpdir(),'fg-subscription-interval-')),target=new Store(':memory:');new Auth(target.db);
 try{
  const file=await encryptConfiguration(backups.capture(),secret),restore=new ConfigurationBackups(target,{stateDir:targetDir});restore.apply(restore.validate(await decryptConfiguration(file,secret)));
  const restored=new GatewaySubscriptions(target,{stateDir:targetDir});try{assert.equal(restored.details(id).intervalHours,3);}finally{await restored.close();}
 }finally{target.close();rmSync(targetDir,{recursive:true,force:true});}
}));
