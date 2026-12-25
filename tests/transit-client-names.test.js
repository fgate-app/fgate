import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {createServer} from '../server/index.js';
import {ConfigurationBackups,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
import {createTransitClients} from '../server/transit-clients.js';
const setup={client:{enabled:false},transit:{enabled:true,mode:'manual',subnets:['192.0.2.0/24']}};
const observations={available:true,paths:[{sourceIP:'192.0.2.24',upload:30,download:50}]};
test('transit aliases survive restart and retain offline routed clients without DHCP or MAC mapping',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-name-')),file=join(dir,'db.sqlite');let store=new Store(file);
 try{
  store.renameTransitClient({ip:'192.0.2.24',hostname:' Телефон '});store.close();store=new Store(file);
  const view=createTransitClients();const [client]=view(setup,[],observations,store.transitClientNames());
  assert.equal(client.hostname,'Телефон');assert.equal(client.mac,'');assert.equal(client.staticIp,null);assert.deepEqual(store.staticLeases(),[]);
  assert.equal(client.traffic.download,50);const [offline]=createTransitClients()(setup,[],{available:true,paths:[]},store.transitClientNames());assert.equal(offline.hostname,'Телефон');assert.equal(offline.online,false);assert.equal(offline.traffic,null);
  const local={ip:client.ip,hostname:'Local DHCP',mac:'aa:bb:cc:dd:ee:ff'};assert.deepEqual(view(setup,[local],observations,store.transitClientNames()),[local]);
  store.renameTransitClient({ip:client.ip,hostname:''});assert.deepEqual(store.transitClientNames(),[]);
  for(const input of [{ip:'bad',hostname:'x'},{ip:'::1',hostname:'x'},{ip:client.ip,hostname:'x'.repeat(101)},{ip:client.ip,hostname:'a\nb'},{ip:client.ip,hostname:4}])assert.throws(()=>store.renameTransitClient(input));
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('named transit clients remain after expiry and restart, respecting scope, local clients and name removal',()=>{
 let clock=0;const view=createTransitClients({now:()=>clock}),names=[{ip:'192.0.2.24',hostname:'Phone'}],empty={available:true,paths:[]};
 assert.equal(view(setup,[],observations,names)[0].online,true);
 clock=300001;const [offline]=view(setup,[],empty,names);assert.equal(offline.online,false);assert.equal(offline.hostname,'Phone');assert.equal(offline.traffic,null);
 assert.equal(createTransitClients()(setup,[],empty,names)[0].online,false);
 assert.equal(view(setup,[],{available:false},names)[0].online,null);
 const online=view(setup,[],observations,names);assert.equal(online.length,1);assert.equal(online[0].online,true);
 clock+=300001;assert.deepEqual(view(setup,[],empty,[]),[]);
 assert.equal(view(setup,[],empty,[],['192.0.2.24']).length,1);
 const local={ip:'192.0.2.24',hostname:'Local client',mac:'aa:bb:cc:dd:ee:ff'};
 assert.deepEqual(view(setup,[local],empty,names,['192.0.2.24']),[local]);
 assert.deepEqual(view({...setup,transit:{...setup.transit,enabled:false}},[],empty,names),[]);
 assert.deepEqual(view({...setup,transit:{...setup.transit,subnets:['203.0.113.0/24']}},[],empty,names),[]);
 assert.deepEqual(view({...setup,transit:{...setup.transit,mode:'auto',excludedSources:['192.0.2.24/32']}},[],empty,names),[]);
});
test('encrypted configuration restores transit aliases; older backups default to none and malformed aliases are rejected',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-name-backup-')),store=new Store(':memory:');
 try{
  await new Auth(store.db).create({username:'owner',password:'Alias backup fixture password'},true);
  store.renameTransitClient({ip:'192.0.2.24',hostname:'Living room'});const backups=new ConfigurationBackups(store,{stateDir:dir}),snapshot=backups.capture();
  const secret='Alias backup secret phrase',decoded=await decryptConfiguration(await encryptConfiguration(snapshot,secret),secret);
  store.renameTransitClient({ip:'192.0.2.24',hostname:'Changed'});backups.apply(backups.validate(decoded));assert.equal(store.transitClientNames()[0].hostname,'Living room');
  const legacy=structuredClone(snapshot);delete legacy.tables.transit_client_names;assert.deepEqual(backups.validate(legacy).tables.transit_client_names,[]);
  for(const rows of [[{ip:'invalid',hostname:'x'}],[{ip:'192.0.2.24',hostname:''}],null]){const invalid=structuredClone(snapshot);invalid.tables.transit_client_names=rows;assert.throws(()=>backups.validate(invalid));}
  backups.apply(backups.factory());assert.deepEqual(store.transitClientNames(),[]);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('transit rename API checks authentication, CSRF, permissions and scope without changing leases',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-name-api-')),store=new Store(':memory:'),auth=new Auth(store.db);
 await auth.create({username:'owner',password:'Alias API fixture password'},true);
 const supervisor={networkSetup:setup,status:()=>({state:'stopped'}),architecturePaths:()=>observations};
 const server=createServer(store,{supervisor,resourceFetch:async()=>{throw Error('Fixture offline.');},telegramOptions:{stateDir:dir}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const req=(cookie='',csrf='',body={ip:'192.0.2.24',hostname:'Phone'})=>fetch(base+'/api/clients/name',{method:'PUT',headers:{'Content-Type':'application/json',cookie,'x-csrf-token':csrf},body:JSON.stringify(body)});
 try{
  assert.equal((await req()).status,401);const session=await auth.login('owner','Alias API fixture password','fixture'),cookie='fg_session='+session.token;
  assert.equal((await req(cookie)).status,403);assert.equal((await req(cookie,session.csrf)).status,200);
  const view=await(await fetch(base+'/api/clients',{headers:{cookie}})).json();assert.equal(view.clients.find(c=>c.ip==='192.0.2.24').hostname,'Phone');assert.deepEqual(store.staticLeases(),[]);
  supervisor.architecturePaths=()=>({available:true,paths:[]});
  const offline=(await(await fetch(base+'/api/clients',{headers:{cookie}})).json()).clients.find(c=>c.ip==='192.0.2.24');
  assert.equal(offline.hostname,'Phone');assert.equal(offline.online,false);assert.equal(offline.trackState,false);
  assert.equal((await req(cookie,session.csrf,{ip:'203.0.113.24',hostname:'Outside'})).status,400);
  const viewer=await auth.create({username:'viewer',password:'Alias viewer fixture password',role:'viewer'}),login=await auth.login(viewer.username,'Alias viewer fixture password','fixture');assert.equal((await req('fg_session='+login.token,login.csrf)).status,403);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}
});
