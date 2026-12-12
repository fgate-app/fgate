import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import net from 'node:net';
import {Store} from '../server/store.js';
import {gatewayEditor} from '../server/gateway-editor.js';
import {gatewayUsesTcpOnly,validateGatewayWrap} from '../shared/gateway-wrap.js';
import {GephGateway,GephSupervisor,gephRpc} from '../server/geph/runtime.js';
import {ConfigurationBackups,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
import {Auth} from '../server/auth.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
import {parse} from 'yaml';
import {applyRoutesIfReady} from '../server/route-runtime.js';
const key='fixture-geph-account-secret';
test('Geph readiness RPC works through a private Unix socket',async()=>{
 const dir=mkdtempSync('/tmp/fg-geph-control-test-'),path=join(dir,'control.sock');let request;
 const server=net.createServer(socket=>socket.once('data',bytes=>{request=JSON.parse(bytes.toString());socket.end(JSON.stringify({jsonrpc:'2.0',id:'fg',result:{state:'Connected',sessions:[{}]}})+'\n');}));await new Promise(resolve=>server.listen(path,resolve));
 try{assert.equal((await gephRpc(path,'conn_info')).state,'Connected');assert.equal(request.method,'conn_info');}
 finally{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
function fixture(fn){const dir=mkdtempSync(join(tmpdir(),'fg-geph-test-'));const store=new Store(':memory:',{stateDir:dir});return Promise.resolve().then(()=>fn(store,dir)).finally(()=>{store.close();rmSync(dir,{recursive:true,force:true});});}
test('Geph is a single disabled protected built-in and the account key never enters public config',()=>fixture((store)=>{
 const profile=store.profiles().find(row=>row.engine==='geph');assert.ok(profile.builtin);assert.equal(profile.enabled,false);assert.throws(()=>store.addProfile({name:'Second',engine:'geph',protocol:'geph'}));assert.throws(()=>store.removeProfile(profile.id));assert.throws(()=>store.updateProfile(profile.id,{enabled:true}),/account key/);
 store.updateProfile(profile.id,{settings:{secret:key}});assert.equal(store.gephKey(profile.id),key);const snapshot=store.profileSnapshot(profile.id);assert.ok(!JSON.stringify(snapshot).includes(key));assert.ok(!JSON.stringify(store.profiles()).includes(key));assert.equal(gatewayEditor(snapshot).hasKey,true);assert.ok(!JSON.stringify(gatewayEditor(snapshot)).includes(key));
 const old=store.profileSnapshot(profile.id);store.updateProfile(profile.id,{settings:{secret:'replacement'}});store.restoreProfile(old);assert.equal(store.gephKey(profile.id),key);assert.throws(()=>store.updateProfile(profile.id,{settings:{secret:'bad\nkey'}}));assert.throws(()=>store.updateProfile(profile.id,{settings:{secret:key,endpoint:'untrusted'}}));
}));
test('Geph wraps TCP and rejects cycles and UDP-only consumers',()=>fixture(store=>{
 const geph=store.profiles().find(p=>p.engine==='geph'),proxy=store.importProfile({value:'socks5://proxy.example.com:1080#Proxy'});store.updateProfile(geph.id,{settings:{secret:key},enabled:true,gatewayId:proxy.id});assert.ok(gatewayUsesTcpOnly(store.profiles(),geph.id));assert.throws(()=>store.updateProfile(proxy.id,{gatewayId:geph.id}),/cycle/);
 const profiles=[{id:'g',engine:'geph',enabled:true},{id:'wg',engine:'mihomo',protocol:'wireguard'}];assert.throws(()=>validateGatewayWrap(profiles,'wg','g'),/UDP-only/);
}));
test('disabled Geph does not decrypt an unused account key while applying unrelated routes',()=>fixture(async store=>{
 const geph=store.profiles().find(p=>p.engine==='geph');store.gephKey=()=>{throw Error('Unreadable fixture key');};let applied=false;
 const supervisor={status:()=>({state:'running'}),setRoutes:()=>{},reapply:async()=>{applied=true;return {ok:true};}};
 await applyRoutesIfReady(store,supervisor);assert.equal(applied,true);supervisor.diagnosticEnabledIds=new Set([geph.id]);await assert.rejects(applyRoutesIfReady(store,supervisor),/Unreadable fixture key/);
}));
test('portable backup re-encrypts the Geph key on another device, disables it and accepts older backups',()=>fixture(async(source,dir)=>{
 await new Auth(source.db).create({username:'admin',password:'Fixture password 12345'},true);const geph=source.profiles().find(p=>p.engine==='geph');source.updateProfile(geph.id,{settings:{secret:key},enabled:true});const backup=new ConfigurationBackups(source,{stateDir:dir});const captured=backup.capture();assert.equal(captured.repositories.geph_credentials[0].secrets.key,key);const local=await backup.create();assert.ok(!readFileSync(backup.path(local.id),'utf8').includes(key));assert.equal((await backup.read(local.id)).repositories.geph_credentials[0].secrets.key,key);const file=await encryptConfiguration(captured,'long portable backup passphrase');assert.ok(!JSON.stringify(file).includes(key));const decoded=await decryptConfiguration(file,'long portable backup passphrase');
 const other=mkdtempSync(join(tmpdir(),'fg-geph-restore-')),target=new Store(':memory:',{stateDir:other});try{
  new Auth(target.db);const restore=new ConfigurationBackups(target,{stateDir:other}),validated=restore.validate(decoded);restore.apply(validated);assert.equal(target.gephKey(geph.id),key);assert.equal(target.profiles().find(p=>p.id===geph.id).enabled,false);assert.notDeepEqual(source.gephCredentials.key(),target.gephCredentials.key());assert.ok(!target.db.prepare('SELECT value FROM geph_credentials').get().value.includes(key));
  const legacy=structuredClone(captured);delete legacy.repositories.geph_credentials;assert.deepEqual(restore.validate(legacy).repositories.geph_credentials,[]);
  const cache=join(other,'geph','old-account');mkdirSync(cache,{recursive:true});writeFileSync(join(cache,'cache.sqlite'),'old session fixture');
  const reset=restore.factory();restore.apply(reset);assert.equal(target.gephKey(geph.id),'');assert.equal(target.profiles().find(p=>p.engine==='geph').enabled,false);assert.equal(existsSync(cache),false);
  const corrupt=structuredClone(captured);corrupt.repositories.geph_credentials[0].secrets.key='bad\nkey';assert.throws(()=>restore.validate(corrupt));
  const duplicate=structuredClone(captured);duplicate.tables.profiles.push({...duplicate.tables.profiles.find(row=>row.engine==='geph'),id:'duplicate-geph'});assert.throws(()=>restore.validate(duplicate),/Geph gateway/);
 }finally{target.close();rmSync(other,{recursive:true,force:true});}
}));
test('runtime writes only private TCP config, defers launch, observes connectivity and removes secret files on stop',()=>fixture(async(_store,dir)=>{
 let child,options,pollState='Connecting';const gateway=new GephGateway({id:'fixture',stateDir:dir,secret:key,wrapEndpoint:{port:1234,username:'fg',password:'fixture-egress-password'},binary:'/fixture/geph-client',verify:()=>{},poll:async()=>({state:pollState,sessions:pollState==='Connected'?[{}]:[]}),spawnProcess:(_binary,args,opts)=>{options={args,opts};child=new EventEmitter();child.kill=()=>{child.exitCode=0;child.emit('exit');};return child;}});
 await gateway.start({deferLaunch:true});assert.equal(child,undefined);const config=JSON.parse(readFileSync(gateway.configPath));assert.equal(config.socks5_listen,null);assert.equal(config.control_listen,null);assert.equal(config.control_listen_unix,gateway.controlPath);assert.equal(config.allow_lan,false);assert.equal(config.passthrough_china,false);assert.equal(config.credentials.secret,key);assert.equal(config.http_proxy_listen.split(':')[0],'127.0.0.1');gateway.activate();assert.ok(!JSON.stringify(options).includes(key));pollState='Connected';await gateway.tick();assert.equal(gateway.snapshot().state,'running');await gateway.stop();assert.ok(!existsSync(gateway.configPath));assert.ok(!existsSync(gateway.egressPath));assert.ok(!existsSync(gateway.controlDir));assert.equal(gateway.snapshot().state,'stopped');
}));
test('a late readiness response from an exited Geph process cannot mark its replacement ready',()=>fixture(async(_store,dir)=>{
 const children=[],polls=[],gateway=new GephGateway({id:'late-poll',stateDir:dir,secret:key,wrapEndpoint:{port:1234,username:'fg',password:'fixture-password'},binary:'/fixture/geph-client',verify:()=>{},poll:()=>new Promise(resolve=>polls.push(resolve)),spawnProcess:()=>{const child=new EventEmitter();child.kill=()=>{child.exitCode=0;child.emit('exit');};children.push(child);return child;}});
 try{
  await gateway.start();children[0].emit('exit');clearTimeout(gateway.restart);gateway.activate();assert.equal(children.length,2);
  polls[0]({state:'Connected',sessions:[{}]});await new Promise(setImmediate);assert.equal(gateway.state,'connecting');
  polls[1]({state:'Connected',sessions:[{}]});await new Promise(setImmediate);assert.equal(gateway.state,'running');
 }finally{await gateway.stop();}
}));
test('supervisor rolls back failed preparation, preserves unchanged workers and restarts changed secrets',()=>fixture(async(_store,dir)=>{
 const stale=join(dir,'geph','id','f'.repeat(24));mkdirSync(stale,{recursive:true});writeFileSync(join(stale,'cache.sqlite'),'obsolete account fixture');
 const created=[];const supervisor=new GephSupervisor({stateDir:dir,create:options=>{const row={...options,dir:join(dir,'geph',options.id,created.length.toString(16).padStart(24,'0')),port:30000+created.length,start:async()=>{mkdirSync(row.dir,{recursive:true});writeFileSync(join(row.dir,'cache.sqlite'),'account cache fixture');},activate:()=>{row.active=true;},stop:async()=>{row.stopped=true;},snapshot:()=>({state:'running'})};created.push(row);return row;}}),config={profile_id:'id',engine:'geph',secret:key,config:'{}',wrapEndpoint:{port:1234}};
 let prepared=await supervisor.prepare([config]);await prepared.rollback();assert.equal(created[0].stopped,true);assert.equal(existsSync(created[0].dir),false);prepared=await supervisor.prepare([config]);await prepared.commit();assert.equal(existsSync(stale),false);assert.equal(existsSync(created[1].dir),true);prepared=await supervisor.prepare([config]);await prepared.commit();assert.equal(created.length,2);prepared=await supervisor.prepare([{...config,secret:'new-key'}]);await prepared.commit();assert.equal(created.length,3);assert.equal(created[1].stopped,true);assert.equal(existsSync(created[1].dir),false);await supervisor.stop();assert.equal(created[2].stopped,true);
}));
test('Geph routing uses HTTP/TCP, preserves names and pins authenticated egress outside user rules',()=>fixture(store=>{
 const geph=store.profiles().find(p=>p.engine==='geph'),direct=store.profiles().find(p=>p.engine==='direct');store.updateProfile(geph.id,{settings:{secret:key},enabled:true});
 const config=parse(buildMihomoConfig({...structuredClone(defaultDnsSettings),enhancedMode:'redir-host'},{wrapperEndpoints:new Map([[direct.id,{port:12346,username:'fg',password:'fixture-auth'}]])},{profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all(),groups:[{id:'fixture',entries:['example.com'],route_id:geph.id}],devices:[],bridges:{[geph.id]:{address:'127.0.0.1',port:12345,type:'http',udp:false}}}));
 assert.equal(config.dns['enhanced-mode'],'redir-host');const bridge=config.proxies.find(p=>p.type==='http');assert.equal(bridge.port,12345);assert.equal(bridge.udp,false);assert.ok(config.rules.some(rule=>rule==='PROCESS-NAME,geph-client,REJECT'));assert.equal(config.listeners.find(row=>row.name==='fg-wrap-'+direct.id).proxy,'DIRECT');
}));

test('Geph API protects account keys with permissions and CSRF and hides saved secrets',()=>fixture(async store=>{
 const {createServer}=await import('../server/index.js');const server=createServer(store);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/',profile=store.profiles().find(p=>p.engine==='geph');
 try{
  const setup=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Fixture password 12345'})}),auth=await setup.json(),headers={'Content-Type':'application/json',Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':auth.csrf};
  const change=body=>fetch(base+'profiles/'+profile.id,{method:'PUT',headers,body:JSON.stringify(body)});
  assert.equal((await fetch(base+'profiles/'+profile.id,{method:'PUT',headers:{'Content-Type':'application/json',Cookie:headers.Cookie},body:JSON.stringify({settings:{secret:key}})})).status,403);
  const saved=await change({settings:{secret:key}});assert.equal(saved.status,200);assert.ok(!JSON.stringify(await saved.json()).includes(key));assert.equal(store.gephKey(profile.id),key);
  const editor=await(await fetch(base+'profiles/'+profile.id+'/config',{headers})).json();assert.ok(!JSON.stringify(editor).includes(key));
  assert.equal((await change({settings:{secret:'invalid\nkey'}})).status,400);assert.equal(store.gephKey(profile.id),key);
  await fetch(base+'users',{method:'POST',headers,body:JSON.stringify({username:'viewer',password:'Fixture password 12345',role:'viewer'})});const login=await fetch(base+'auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'viewer',password:'Fixture password 12345'})}),viewer=await login.json();
  assert.equal((await fetch(base+'profiles/'+profile.id,{method:'PUT',headers:{'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':viewer.csrf},body:JSON.stringify({settings:{secret:'replacement'}})})).status,403);assert.equal(store.gephKey(profile.id),key);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await server.cleanup;}
}));
test('a failed Geph API apply rolls back its key before a concurrent edit commits',()=>fixture(async store=>{
 const {createServer}=await import('../server/index.js');let state='stopped',first,started,calls=0;const waiting=new Promise(resolve=>started=resolve),supervisor={status:()=>({state}),setRoutes:()=>{},reapply:async()=>{if(calls++===0){started();return new Promise(resolve=>first=resolve);}return {ok:true};}};
 const server=createServer(store,{supervisor});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/',profile=store.profiles().find(p=>p.engine==='geph');
 try{
  store.updateProfile(profile.id,{settings:{secret:key}});const setup=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Fixture password 12345'})}),auth=await setup.json(),headers={'Content-Type':'application/json',Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':auth.csrf};state='running';
  const edit=secret=>fetch(base+'profiles/'+profile.id,{method:'PUT',headers,body:JSON.stringify({settings:{secret}})}),failed=edit('first-fixture-key');await waiting;const committed=edit('second-fixture-key');first({ok:false,error:'Fixture apply failed'});
  assert.equal((await failed).status,400);assert.equal((await committed).status,200);assert.equal(store.gephKey(profile.id),'second-fixture-key');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await server.cleanup;}
}));

test('private account cache survives restarts, egress credential changes and disable without sharing launch files',()=>fixture(async(_store,dir)=>{
 const options={id:'stable-cache',stateDir:dir,secret:key,binary:'/fixture/geph-client',verify:()=>{},poll:async()=>({state:'Connecting'}),spawnProcess:()=>{const child=new EventEmitter();child.kill=()=>{child.exitCode=0;child.emit('exit');};return child;}};
 const a=new GephGateway({...options,wrapEndpoint:{port:1234,username:'old',password:'old-auth'}}),b=new GephGateway({...options,wrapEndpoint:{port:4321,username:'new',password:'new-auth'}});
 assert.equal(a.cacheDir,b.cacheDir);assert.notEqual(a.dir,b.dir);assert.notEqual(a.cacheDir,new GephGateway({...options,secret:'other-account',wrapEndpoint:{port:4321}}).cacheDir);
 await a.start({deferLaunch:true});const cached=join(a.cacheDir,'cache.sqlite');writeFileSync(cached,'persisted account cache fixture');await a.stop();await b.start({deferLaunch:true});assert.equal(JSON.parse(readFileSync(b.configPath)).cache,cached);assert.equal(readFileSync(cached,'utf8'),'persisted account cache fixture');await b.stop();
 const supervisor=new GephSupervisor({stateDir:dir,create:values=>new GephGateway({...values,...options,secret:values.secret,wrapEndpoint:values.wrapEndpoint})});
 const config={profile_id:options.id,engine:'geph',secret:key,wrapEndpoint:{port:1234,username:'fixture',password:'fixture-auth'}};
 await(await supervisor.prepare([config])).commit();await(await supervisor.prepare([])).commit();assert.ok(existsSync(cached));
 await(await supervisor.prepare([{...config,wrapEndpoint:{...config.wrapEndpoint,port:4321}}])).commit();assert.ok(existsSync(cached));
 const changed=await supervisor.prepare([{...config,secret:'other-account'}]);await changed.rollback();assert.ok(existsSync(cached),'Rollback cannot remove the old account cache');
 await(await supervisor.prepare([{...config,secret:'other-account'}])).commit();assert.ok(!existsSync(cached),'A successful account switch prunes the old account cache');await supervisor.stop();
}));
