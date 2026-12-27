import {managedPoint} from '../server/access-points/managed.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync,statSync,unlinkSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {updateDomainLists,domainListsStatus} from '../server/domain-lists.js';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {AccessPointRepository} from '../server/access-points/repository.js';
import {ConfigurationBackups,generateBackupSecret,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
import {createServer} from '../server/index.js';
import {localDnsRoutes} from '../server/local-dns.js';
async function fixture(action){const dir=mkdtempSync(join(tmpdir(),'fg-backup-')),store=new Store(':memory:');const auth=new Auth(store.db);await auth.create({username:'admin',password:'Backup fixture password'},true);const backups=new ConfigurationBackups(store,{stateDir:dir,present:value=>value});try{await action({dir,store,auth,backups});}finally{store.close();rmSync(dir,{recursive:true,force:true});}}
test('system local name switch and custom aliases restore without pinning the old device address',()=>fixture(async({dir,store,backups})=>{
 store.addLocalRoute({alias:'fgate.home',target:'10.20.0.1'});store.addLocalRoute({alias:'printer.home',target:'192.0.2.10'});store.setSystemLocalNameEnabled(false);
 const snapshot=backups.capture(),target=new Store(':memory:'),stateDir=join(dir,'target');mkdirSync(stateDir);
 try{new Auth(target.db);const restored=new ConfigurationBackups(target,{stateDir});restored.apply(restored.validate(snapshot));assert.equal(target.systemLocalNameEnabled(),false);assert.equal(target.localRoutes().find(row=>row.alias==='printer.home').target,'192.0.2.10');
  target.setSystemLocalNameEnabled(true);const rows=localDnsRoutes(target.localRoutes(),{uplink:{interface:'lan0'}},{lan0:[{address:'192.168.88.2'}]},{enabled:target.systemLocalNameEnabled()});assert.equal(rows[0].target,'192.168.88.2');assert.equal(rows[0].enabled,true);
 }finally{target.close();}
}));
test('portable backups preserve NaiveProxy secrets, settings, group membership and route references',()=>fixture(async({backups,store})=>{
 const value={type:'naive',server:'proxy.example.com',port:443,username:'fixture',password:'NAIVE_BACKUP_SECRET',protocol:'https','idle-timeout':600};
 const profile=store.importProfile({value:JSON.stringify(value)}),group=store.saveConnectionGroup(null,{name:'Naive group',members:[profile.id]});
 const rule=store.addRouteGroup({name:'Naive rule',entries:['example.org'],routeId:group.id});
 const snapshot=backups.capture(),secret=generateBackupSecret(),encrypted=await encryptConfiguration(snapshot,secret);assert.ok(!JSON.stringify(encrypted).includes(value.password));
 store.updateProfile(profile.id,{name:'Changed',enabled:false});backups.apply(backups.validate(await decryptConfiguration(encrypted,secret)));
 const restored=JSON.parse(store.profileSnapshot(profile.id).config.config).mihomo;assert.equal(restored.password,value.password);assert.equal(restored.protocol,'https');assert.equal(restored['idle-timeout'],600);assert.equal(store.routeGroup(rule.id).routeId,group.id);assert.deepEqual(store.connectionGroups().find(row=>row.id===group.id).members,[profile.id]);
}));
test('portable backups preserve Snell v6 and Sudoku v2 without converting legacy versions',()=>fixture(async({backups,store})=>{
 const values=[{type:'snell',server:'proxy.example.com',port:443,version:6,psk:'SNELL_BACKUP_SECRET',userkey:'USER_BACKUP_SECRET',mode:'default'},{type:'sudoku',server:'proxy.example.com',port:443,key:Buffer.alloc(32,3).toString('base64url'),'server-key':Buffer.alloc(32,4).toString('base64url'),'padding-rate':0.15,'udp-mode':'off',conns:2},{type:'snell',server:'proxy.example.com',port:443,version:3,psk:'legacy'}];
 const profiles=values.map(value=>store.importProfile({value:JSON.stringify(value)})),before=profiles.map(p=>store.profileSnapshot(p.id).config.config),snapshot=backups.capture();
 const secret=generateBackupSecret(),encrypted=await encryptConfiguration(snapshot,secret);assert.ok(!JSON.stringify(encrypted).includes('SNELL_BACKUP_SECRET'));
 backups.apply(backups.validate(await decryptConfiguration(encrypted,secret)));assert.deepEqual(profiles.map(p=>store.profileSnapshot(p.id).config.config),before);
}));
test('portable encrypted configuration restores every configuration table and secrets with a different device key',()=>fixture(async({dir,store,auth,backups})=>{
 const profile=store.importProfile({value:'socks5://account:VERY_SECRET_PASSWORD@proxy.example.com:1080#Fixture'});const group=store.saveConnectionGroup(null,{name:'Group',members:[profile.id]});store.addRouteGroup({name:'Rule',entries:['example.org'],routeId:group.id});
 const lantern=store.profiles().find(row=>row.engine==='lantern');store.updateProfile(lantern.id,{gatewayId:profile.id});
 const source=new AccessPointRepository(store.db,{stateDir:dir,present:value=>value}),point=managedPoint();Object.assign(point.secrets,{password:'SSH_PASSWORD',privateKey:'PRIVATE_KEY'});point.clients[0].password='CLIENT_KEY';source.save(point);
 new AccessPointRepository(store.db,{stateDir:dir,present:value=>value,table:'gateway_subscriptions'}).save({id:'source',name:'Fixture subscription',enabled:false,intervalHours:6,members:[],secrets:{url:'https://example.org/SECRET_TOKEN'}});
 store.db.prepare('INSERT INTO network_settings VALUES (1,?)').run(JSON.stringify({client:{password:'WIFI_PASSWORD'}}));mkdirSync(join(dir,'adguard'));writeFileSync(join(dir,'adguard/AdGuardHome.yaml'),'users:\n - password: HASHED_PASSWORD');
 writeFileSync(join(dir,'system-update-source.json'),JSON.stringify({channel:'alpha'}));
 const before=backups.capture(),secret=generateBackupSecret(),encrypted=await encryptConfiguration(before,secret),serialized=JSON.stringify(encrypted);assert.equal(secret.length,43);for(const sensitive of ['VERY_SECRET_PASSWORD','PRIVATE_KEY','SECRET_TOKEN','WIFI_PASSWORD','HASHED_PASSWORD','password_hash'])assert.ok(!serialized.includes(sensitive));assert.notDeepEqual(await encryptConfiguration(before,secret),encrypted);
 const other=mkdtempSync(join(tmpdir(),'fg-backup-target-')),target=new Store(':memory:');new Auth(target.db);
 try{const repo=new AccessPointRepository(target.db,{stateDir:other,present:value=>value});repo.save({id:'old',secret:'old'});const oldKey=readFileSync(join(other,'access-points.key'));assert.notDeepEqual(oldKey,readFileSync(join(dir,'access-points.key')));const restore=new ConfigurationBackups(target,{stateDir:other,present:value=>value});restore.apply(restore.validate(await decryptConfiguration(encrypted,secret)));const after=restore.capture();assert.deepEqual(after.tables,before.tables);assert.deepEqual(after.repositories,before.repositories);assert.deepEqual(after.files,before.files);assert.deepEqual(readFileSync(join(other,'access-points.key')),oldKey);assert.equal(target.db.prepare('SELECT count(*) n FROM sessions').get().n,0);const login=await new Auth(target.db).login('admin','Backup fixture password','fixture');assert.equal(login.user.username,'admin');}finally{target.close();rmSync(other,{recursive:true,force:true});}
}));
test('wrong secrets, damaged files, foreign versions and invalid rows never replace the current configuration',()=>fixture(async({store,backups})=>{
 const before=backups.capture(),secret=generateBackupSecret(),file=await encryptConfiguration(before,secret);
 await assert.rejects(decryptConfiguration(file,generateBackupSecret()),/incorrect/);await assert.rejects(decryptConfiguration({...file,tag:Buffer.alloc(16).toString('base64')},secret),/damaged/);await assert.rejects(decryptConfiguration({...file,version:2},secret),/version/);await assert.rejects(decryptConfiguration({...file,salt:'?bad'},secret),/Invalid/);
 for(const mutate of [s=>s.tables.users=[],s=>s.tables.settings=[],s=>s.tables.settings[0].value='null',s=>s.tables.settings[0].value='[]',s=>s.tables.profiles[0].untrusted_column='bad',s=>s.files['../../outside']='eA==',s=>s.tables.profiles[0].gateway_id='missing']){const invalid=structuredClone(before);mutate(invalid);assert.throws(()=>backups.validate(invalid));}
 assert.deepEqual(backups.capture().tables,before.tables);
}));
test('local backups are encrypted, private, removable, and factory reset removes users and custom configuration',()=>fixture(async({dir,store,auth,backups})=>{
 await auth.login('admin','Backup fixture password','fixture');const profile=store.importProfile({value:'socks5://secret:password@proxy.example.com:1080#Fixture'});const snapshot=backups.capture(),copy=await backups.create();assert.ok(copy.id);assert.ok(!readFileSync(backups.path(copy.id),'utf8').includes('proxy.example.com'));assert.equal(statSync(backups.path(copy.id)).mode&0o777,0o600);assert.equal(statSync(join(backups.folder,'backup.key')).mode&0o777,0o600);assert.deepEqual((await backups.read(copy.id)).tables,snapshot.tables);assert.throws(()=>backups.remove('../bad'),/not found/);
 backups.apply(backups.factory());assert.equal(auth.needsSetup(),true);assert.equal(store.profiles().some(p=>p.id===profile.id),false);assert.equal(store.profiles().length,5);assert.equal(store.hasNetworkSettings(),false);assert.equal(store.db.prepare('SELECT count(*) n FROM sessions').get().n,0);assert.equal(backups.list().length,1);backups.apply(await backups.read(copy.id));assert.equal(auth.needsSetup(),false);assert.ok(store.profiles().some(p=>p.id===profile.id));backups.remove(copy.id);assert.deepEqual(backups.list(),[]);
}));
test('configuration API protects all secrets with administrator role and CSRF; preview and confirmed restore create a safety backup',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-backup-api-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;const store=new Store(':memory:');let prepared=0,stopped=0,restarted=0;
 const server=createServer(store,{maintenanceRuntime:{prepare:async()=>{prepared++;},stop:async()=>{stopped++;},restart:async()=>{restarted++;}}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const base='http://127.0.0.1:'+server.address().port;const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password:'Backup fixture password'})});const cookie=setup.headers.get('set-cookie').split(';')[0],session=await setup.json();const req=(path,method='GET',body,cs=session.csrf,c=cookie)=>fetch(base+'/api/'+path,{method,headers:{cookie:c,'content-type':'application/json','x-csrf-token':cs||''},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await req('configuration/export','POST',{},'')).status,403);assert.equal((await req('configuration/backups','GET',undefined,'','')).status,401);
 await req('users','POST',{username:'viewer',password:'Viewer fixture password',role:'viewer'});const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'viewer',password:'Viewer fixture password'})});const viewer=login.headers.get('set-cookie').split(';')[0];assert.equal((await req('configuration/backups','GET',undefined,'',viewer)).status,403);
 const secret=(await(await req('configuration/secret','POST',{})).json()).secret;const exported=await(await req('configuration/export','POST',{secret})).json();assert.ok(exported.file);assert.equal((await req('configuration/preview','POST',{file:exported.file,secret:'incorrect secret here'})).status,400);let preview=await(await req('configuration/preview','POST',{file:exported.file,secret})).json();assert.equal(preview.users,2);
 const invalidSnapshot=await decryptConfiguration(exported.file,secret);invalidSnapshot.tables.settings[0].value='null';const invalidFile=await encryptConfiguration(invalidSnapshot,secret);assert.equal((await req('configuration/restore','POST',{file:invalidFile,secret,confirm:true})).status,400);assert.equal(prepared,0);assert.equal(stopped,0);
 const saved=await(await req('configuration/backups','POST',{})).json();const later=store.importProfile({value:'socks5://later.example.com:1080#Later'});
 const savedExport=await req('configuration/backups/'+saved.id+'/export','POST',{secret});assert.equal(savedExport.status,200);const savedFile=(await savedExport.json()).file;const savedSnapshot=await decryptConfiguration(savedFile,secret);assert.ok(!savedSnapshot.tables.profiles.some(row=>row.id===later.id),'export uses the selected backup, not the current state');assert.ok(store.profiles().some(row=>row.id===later.id));assert.equal((await req('configuration/backups/'+saved.id+'/export','POST',{secret},'')).status,403);await req('configuration/backups/'+saved.id,'DELETE');
 assert.equal((await req('configuration/restore','POST',{file:exported.file,secret})).status,400);assert.equal(prepared,0);
 store.importProfile({value:'socks5://extra.example.com:1080#Extra'});const response=await req('configuration/restore','POST',{file:exported.file,secret,confirm:true});assert.equal(response.status,200);assert.equal((await response.json()).restarting,true);assert.equal(prepared,1);assert.equal(stopped,1);assert.equal(store.profiles().some(p=>p.name==='Extra'),false);assert.equal(store.db.prepare('SELECT count(*) n FROM sessions').get().n,0);assert.equal(new ConfigurationBackups(store,{stateDir:dir,present:value=>value}).list().length,1);await new Promise(r=>setTimeout(r,300));assert.equal(restarted,1);
 }finally{await new Promise(r=>server.close(r));await server.cleanup;store.close();if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(dir,{recursive:true,force:true});}
});

test('large configuration payloads validate without recursive regular expressions',async()=>{
 const snapshot={payload:'a'.repeat(8*1024*1024)},secret=generateBackupSecret();
 const encrypted=await encryptConfiguration(snapshot,secret);
 assert.deepEqual(await decryptConfiguration(encrypted,secret),snapshot);
 for(const data of [encrypted.data+'=', '====', 'YQ=A', 'YQ==AAAA', 'YR=='])
  await assert.rejects(decryptConfiguration({...encrypted,data},secret),/Invalid/);
});

test('portable snapshots contain selected lists once and references survive offline restore and module updates',()=>fixture(async({dir,store,backups})=>{
 const old=process.env.FREEDOMGATE_STATE_DIR,other=mkdtempSync(join(tmpdir(),'fg-compact-target-'));let target;
 try{
  process.env.FREEDOMGATE_STATE_DIR=dir;
  const ref='a'.repeat(40);
  await updateDomainLists({ref,sources:{'geosite/youtube':'DOMAIN-SUFFIX,youtube.com\nDOMAIN-SUFFIX,video.example','geoip/youtube':'IP-CIDR,192.0.2.0/24','geosite/unselected':'DOMAIN-SUFFIX,unselected.example'}});
  const group=store.addRouteGroup({name:'Video',entries:['manual.example','exclude:video.example'],routeId:store.profiles().find(p=>p.engine==='direct').id,presetIds:['youtube']});
  store.addRouteGroup({name:'Second',entries:[],routeId:store.profiles().find(p=>p.engine==='direct').id,presetIds:['youtube']});
  const snapshot=backups.capture();assert.equal(snapshot.version,2);
  for(const row of snapshot.tables.route_groups)if(JSON.parse(row.domain_presets).length)assert.deepEqual(JSON.parse(row.domain_presets),[{id:'youtube'}]);
  const catalog=JSON.parse(Buffer.from(snapshot.files['domain-lists/catalog.json'],'base64'));
  assert.deepEqual(Object.keys(catalog.lists),['youtube']);assert.equal(catalog.partial,true);assert.ok(!JSON.stringify(snapshot).includes('unselected.example'));
  const file=await encryptConfiguration(snapshot,generateBackupSecret());assert.ok(JSON.stringify(file).length<20000);
  process.env.FREEDOMGATE_STATE_DIR=other;target=new Store(':memory:');new Auth(target.db);
  const restore=new ConfigurationBackups(target,{stateDir:other});restore.apply(restore.validate(snapshot));
  assert.equal(domainListsStatus().partial,true);
  assert.deepEqual(target.routeGroup(group.id).presetIds,['youtube']);
  assert.ok(target.routeGroup(group.id).entries.includes('youtube.com'));assert.ok(target.routeGroup(group.id).entries.includes('192.0.2.0/24'));assert.ok(!target.routeGroup(group.id).entries.includes('video.example'));assert.ok(target.routeGroup(group.id).entries.includes('manual.example'));
  await updateDomainLists({ref:'b'.repeat(40),sources:{'geosite/youtube':'DOMAIN-SUFFIX,new.youtube.example','geoip/youtube':'IP-CIDR6,2001:db8::/32','geosite/unselected':'DOMAIN-SUFFIX,local.example'}});target.refreshDomainPresets();
  assert.equal(domainListsStatus().partial,false);assert.deepEqual(target.routeGroup(group.id).presetIds,['youtube']);assert.ok(target.routeGroup(group.id).entries.includes('new.youtube.example'));assert.ok(!target.routeGroup(group.id).entries.includes('youtube.com'));assert.ok(target.routeGroup(group.id).entries.includes('manual.example'));assert.deepEqual(target.routeGroup(group.id).manualEntries,['manual.example','exclude:video.example']);
  const local=readFileSync(join(other,'domain-lists/catalog.json'));restore.apply(restore.validate(snapshot));assert.deepEqual(readFileSync(join(other,'domain-lists/catalog.json')),local);assert.ok(target.routeGroup(group.id).entries.includes('new.youtube.example'));
 }finally{target?.close();if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(other,{recursive:true,force:true});}
}));
test('legacy snapshots compact cached lists, preserve unknown IDs and reject malformed references',()=>fixture(async({store,backups})=>{
 const group=store.addRouteGroup({name:'Legacy',entries:['manual.example'],routeId:store.profiles().find(p=>p.engine==='direct').id}),snapshot=backups.capture();snapshot.version=1;
 const row=snapshot.tables.route_groups.find(r=>r.id===group.id);row.domain_presets=JSON.stringify([{id:'legacy-only',label:'Legacy',entries:['saved.example'],ref:'a'.repeat(40)}]);
 const compact=backups.validate(snapshot),catalog=JSON.parse(Buffer.from(compact.files['domain-lists/catalog.json'],'base64'));assert.deepEqual(catalog.lists['legacy-only'],['saved.example']);assert.deepEqual(JSON.parse(compact.tables.route_groups.find(r=>r.id===group.id).domain_presets),[{id:'legacy-only'}]);
 row.domain_presets=JSON.stringify([{id:'removed-category'}]);const unresolved=backups.validate(snapshot);assert.deepEqual(JSON.parse(unresolved.tables.route_groups.find(r=>r.id===group.id).domain_presets),[{id:'removed-category'}]);
 for(const refs of [[{id:'../bad'}],[{id:'youtube',entries:'bad'}],[{id:'youtube'},{id:'youtube'}]]){row.domain_presets=JSON.stringify(refs);assert.throws(()=>backups.validate(snapshot),/Invalid/);}
}));

test('invalid selected catalogue data is rejected before replacing configuration',()=>fixture(async({store,backups})=>{
 const group=store.addRouteGroup({name:'Validate saved catalogue',entries:['manual.example'],routeId:store.profiles().find(p=>p.engine==='direct').id});
 const snapshot=backups.capture(),row=snapshot.tables.route_groups.find(row=>row.id===group.id);row.domain_presets=JSON.stringify([{id:'youtube'}]);
 const catalog={version:5,repository:'MetaCubeX/meta-rules-dat',ref:'a'.repeat(40),updatedAt:new Date().toISOString(),presets:[{id:'youtube',label:'YouTube'}],lists:{youtube:['youtube.com']}};
 for(const change of [c=>c.lists.youtube=[42],c=>c.lists.youtube=['MATCH,DIRECT'],c=>c.lists.youtube=['exclude:youtube.com'],c=>c.presets[0].exclusions=['MATCH,DIRECT'],c=>c.presets.push({...c.presets[0]}),c=>c.lists.youtube='youtube.com']){
  const invalid=structuredClone(catalog);change(invalid);snapshot.files['domain-lists/catalog.json']=Buffer.from(JSON.stringify(invalid)).toString('base64');assert.throws(()=>backups.validate(snapshot),/Invalid configuration/);
 }
 assert.ok(store.routeGroup(group.id).entries.includes('manual.example'));
}));

test('catalogue normalization keeps legacy tracker exclusions and repairs an incomplete target cache',()=>fixture(async({store,backups})=>{
 const {configurationCatalog,compactConfigurationCatalog,mergeConfigurationCatalog}=await import('../server/configuration-catalog.js');
 const legacy=configurationCatalog({version:3,repository:'fixture/lists',ref:'old',presets:[{id:'vk',label:'VK'},{id:'tracking--vk--ads',label:'VK ads',kind:'tracking',attribute:'ads'}],lists:{vk:['vk.com','ads.vk.com'],'tracking--vk--ads':['ads.vk.com']}});
 const group=store.addRouteGroup({name:'Legacy catalogue',entries:['manual.example'],routeId:store.profiles().find(p=>p.engine==='direct').id});
 const row=backups.capture().tables.route_groups.find(r=>r.id===group.id);row.domain_presets=JSON.stringify([{id:'vk'}]);
 const compact=compactConfigurationCatalog([row],legacy,new Date().toISOString());assert.deepEqual(compact.catalog.lists.vk,['vk.com']);assert.deepEqual(compact.catalog.presets[0].exclusions,['ads.vk.com']);
 const local={version:5,repository:'fixture/lists',ref:'current',presets:[{id:'other',label:'Other'}],lists:{other:['other.example'],vk:['INVALID,RULE']}};
 const merged=mergeConfigurationCatalog(compact.catalog,local);assert.deepEqual(merged.lists.vk,['vk.com']);assert.deepEqual(merged.lists.other,['other.example']);assert.equal(merged.partial,true);
 const invalidLocal={...local,presets:[...local.presets,{id:'vk'}]};assert.equal(mergeConfigurationCatalog(compact.catalog,invalidLocal),compact.catalog);
}));

test('portable backup preserves nested group references and rejects recursive references',()=>fixture(async({store,backups})=>{
 const profile=store.importProfile({value:'socks5://192.0.2.11:1080'}),child=store.saveConnectionGroup(null,{name:'Europa',members:[profile.id]}),parent=store.saveConnectionGroup(null,{name:'VPN',members:[child.id]});
 const snapshot=backups.capture(),valid=backups.validate(snapshot);assert.deepEqual(valid.tables.connection_groups.find(row=>row.id===parent.id).members,JSON.stringify([child.id]));backups.apply(valid);assert.deepEqual(store.connectionGroups().find(row=>row.id===parent.id).members,[child.id]);
 const cyclic=structuredClone(snapshot);cyclic.tables.connection_groups.find(row=>row.id===child.id).members=JSON.stringify([parent.id]);assert.throws(()=>backups.validate(cyclic),/Invalid configuration/);assert.deepEqual(store.connectionGroups().find(row=>row.id===child.id).members,[profile.id]);
}));

test('lost local backup keys are never regenerated while existing copies remain',()=>fixture(async({dir,backups})=>{
 const copy=await backups.create(),key=join(dir,'configuration-backups/backup.key'),bytes=readFileSync(backups.path(copy.id));unlinkSync(key);
 await assert.rejects(backups.read(copy.id),error=>error.status===503 && /key is missing/.test(error.message));assert.equal(existsSync(key),false);
 await assert.rejects(backups.create(),error=>error.status===503);assert.equal(existsSync(key),false);assert.deepEqual(readFileSync(backups.path(copy.id)),bytes);assert.equal(backups.list().length,1);
 backups.remove(copy.id);const fresh=await backups.create();assert.ok(existsSync(key));assert.ok(await backups.read(fresh.id));
}));
test('malformed local backup JSON is a safe invalid-file error without altering copies',()=>fixture(async({backups})=>{
 const copy=await backups.create();writeFileSync(backups.path(copy.id),'PRIVATE invalid JSON');await assert.rejects(backups.read(copy.id),error=>error.status===400 && error.message==='Invalid backup file.');assert.equal(backups.list().length,1);
}));
test('atomic configuration writes remove private pending files when rename fails',()=>fixture(async({dir})=>{
 const {replaceConfigurationFile}=await import('../server/configuration-files.js');const path=join(dir,'config');writeFileSync(path,'original');
 assert.throws(()=>replaceConfigurationFile(path,Buffer.from('new private configuration'),{rename:pending=>{assert.equal(statSync(pending).mode&0o777,0o600);throw Error('injected rename failure');}}),/injected rename/);
 assert.equal(readFileSync(path,'utf8'),'original');assert.ok(!readdirSync(dir).some(name=>name.includes('.pending-')));
}));
test('restore failure rolls back SQL and changed files without rewriting untouched files',()=>fixture(async({dir,store,backups})=>{
 mkdirSync(join(dir,'adguard'));const path=join(dir,'adguard/AdGuardHome.yaml');writeFileSync(path,'original private configuration');const before=backups.capture(),invalid=structuredClone(before),inode=statSync(path).ino;invalid.tables.users.push({...invalid.tables.users[0]});assert.throws(()=>backups.apply(invalid));assert.equal(statSync(path).ino,inode);
 const desired=structuredClone(before);desired.tables.settings[0].value=JSON.stringify({...store.settings(),failurePolicy:'block'});desired.files['adguard/AdGuardHome.yaml']=Buffer.from('replacement private configuration').toString('base64');const refresh=store.refreshDomainPresets;store.refreshDomainPresets=()=>{throw Error('injected route refresh failure');};
 try{assert.throws(()=>backups.apply(backups.validate(desired)),/injected route refresh/);}finally{store.refreshDomainPresets=refresh;}
 assert.deepEqual(backups.capture().tables,before.tables);assert.equal(readFileSync(path,'utf8'),'original private configuration');assert.ok(!readdirSync(join(dir,'adguard')).some(name=>name.includes('.pending-')));
}));

test('restore journal recovers a terminated process before commit and preserves a completed commit',async()=>{
 const {spawnSync}=await import('node:child_process'),{recoverConfigurationFiles}=await import('../server/configuration-files.js');
 for(const stage of ['before','after']){
  const dir=mkdtempSync(join(tmpdir(),'fg-restore-crash-')),path=join(dir,'db.sqlite'),previousState=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;let store=new Store(path);await new Auth(store.db).create({username:'admin',password:'Crash fixture password'},true);mkdirSync(join(dir,'adguard'));writeFileSync(join(dir,'adguard/AdGuardHome.yaml'),'original');mkdirSync(join(dir,'domain-lists'));const catalog={version:5,repository:'MetaCubeX/meta-rules-dat',ref:'a'.repeat(40),updatedAt:new Date().toISOString(),presets:[{id:'youtube',label:'YouTube'}],lists:{youtube:['old.example']}};writeFileSync(join(dir,'domain-lists/catalog.json'),JSON.stringify(catalog));store.addRouteGroup({name:'Video',routeId:'block',entries:[],presetIds:['youtube']});writeFileSync(join(dir,'domain-lists/catalog.json'),JSON.stringify({...catalog,presets:[{id:'other',label:'Other'}],lists:{other:['other.example']}}));store.close();
  try{
   const script=`import {Store} from './server/store.js';import {ConfigurationBackups} from './server/configuration-backup.js';const [path,dir,stage]=process.argv.slice(1),store=new Store(path),backups=new ConfigurationBackups(store,{stateDir:dir}),snapshot=backups.capture();snapshot.tables.settings[0].value=JSON.stringify({...store.settings(),failurePolicy:'block'});snapshot.files['adguard/AdGuardHome.yaml']=Buffer.from('replacement').toString('base64');const catalog=JSON.parse(Buffer.from(snapshot.files['domain-lists/catalog.json'],'base64'));catalog.lists.youtube=['new.example'];catalog.ref='b'.repeat(40);snapshot.files['domain-lists/catalog.json']=Buffer.from(JSON.stringify(catalog)).toString('base64');const validated=backups.validate(snapshot);if(stage==='before')store.refreshDomainPresets=()=>process.exit(17);else{const execute=store.db.exec.bind(store.db);store.db.exec=sql=>{const result=execute(sql);if(sql==='COMMIT')process.exit(18);return result;};}backups.apply(validated);process.exit(99);`;
   const result=spawnSync(process.execPath,['--input-type=module','-e',script,path,dir,stage],{encoding:'utf8'});assert.equal(result.status,stage==='before'?17:18,result.stderr);assert.equal(readFileSync(join(dir,'adguard/AdGuardHome.yaml'),'utf8'),'replacement');assert.ok(existsSync(join(dir,'configuration-restore/journal.json')));
   store=new Store(path);recoverConfigurationFiles(store.db,dir);assert.equal(store.settings().failurePolicy,stage==='before'?'direct':'block');assert.equal(readFileSync(join(dir,'adguard/AdGuardHome.yaml'),'utf8'),stage==='before'?'original':'replacement');assert.equal(existsSync(join(dir,'configuration-restore')),false);assert.deepEqual(store.routeGroups()[0].entries,[stage==='before'?'old.example':'new.example']);recoverConfigurationFiles(store.db,dir);
  }finally{try{store.close();}catch{}if(previousState===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previousState;rmSync(dir,{recursive:true,force:true});}
 }
});
test('corrupted restore journal data fails closed before replacing any file',()=>fixture(async({dir,store})=>{
 const {beginConfigurationFiles,recoverConfigurationFiles}=await import('../server/configuration-files.js');mkdirSync(join(dir,'adguard'));const path=join(dir,'adguard/AdGuardHome.yaml');writeFileSync(path,'current');beginConfigurationFiles(store.db,dir,{'adguard/AdGuardHome.yaml':Buffer.from('previous'),'domain-lists/catalog.json':null});writeFileSync(join(dir,'configuration-restore/0'),'corrupted');assert.throws(()=>recoverConfigurationFiles(store.db,dir),/could not be recovered/);assert.equal(readFileSync(path,'utf8'),'current');assert.ok(existsSync(join(dir,'configuration-restore/journal.json')));
}));

test('restore without network preserves current interfaces and leases while capturing a single safety backup',()=>fixture(async({dir,store,backups})=>{
 const previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 store.db.prepare('INSERT INTO network_settings VALUES(1,?)').run(JSON.stringify({uplink:{interface:'source0'}}));store.db.prepare('INSERT INTO static_leases VALUES(?,?,?,?)').run('02:00:00:00:00:01','192.0.2.10','source',new Date().toISOString());const secret=generateBackupSecret(),file=await encryptConfiguration(backups.capture(),secret);
 const network={uplink:{interface:'target0'},client:{interface:'target1'}};store.db.prepare('UPDATE network_settings SET value=?').run(JSON.stringify(network));store.db.exec('DELETE FROM static_leases');store.db.prepare('INSERT INTO static_leases VALUES(?,?,?,?)').run('02:00:00:00:00:02','198.51.100.20','target',new Date().toISOString());const leases=backups.networkSnapshot().static_leases;
 const server=createServer(store,{maintenanceRuntime:{prepare:async()=>{},stop:async()=>{},restart:async()=>{}}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const capture=ConfigurationBackups.prototype.capture;let captures=0;
 try{
  const base='http://127.0.0.1:'+server.address().port,login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password:'Backup fixture password'})}),cookie=login.headers.get('set-cookie').split(';')[0],auth=await login.json();ConfigurationBackups.prototype.capture=function(){captures++;return capture.call(this);};
  const response=await fetch(base+'/api/configuration/restore',{method:'POST',headers:{cookie,'x-csrf-token':auth.csrf,'content-type':'application/json'},body:JSON.stringify({file,secret,confirm:true,restoreNetwork:false})});assert.equal(response.status,200,await response.text());assert.equal(captures,1);assert.deepEqual(JSON.parse(store.db.prepare('SELECT value FROM network_settings').get().value),network);assert.deepEqual(backups.networkSnapshot().static_leases,leases);assert.equal(backups.list().length,1);
 }finally{ConfigurationBackups.prototype.capture=capture;await new Promise(resolve=>server.close(resolve));await server.cleanup;if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}));

test('backup capture never replaces a missing master key while reading stored secrets',()=>fixture(async({dir,store,backups})=>{
 const repo=new AccessPointRepository(store.db,{stateDir:dir,present:value=>value});repo.save({id:'source',secrets:{password:'PRIVATE'}});const before=store.db.prepare('SELECT value FROM access_points').get().value;unlinkSync(join(dir,'access-points.key'));assert.throws(()=>backups.capture(),error=>error.status===503 && error.message==='The stored secrets encryption key is missing.');assert.equal(existsSync(join(dir,'access-points.key')),false);assert.equal(store.db.prepare('SELECT value FROM access_points').get().value,before);
}));

test('Auto settings survive portable restore and old backups acquire safe built-in defaults',()=>fixture(async({store,backups})=>{
 store.saveConnectionGroup('builtin-auto',{enabled:false,autoSettings:{wakeDisabled:true,allowDirect:true}});
 const copy=backups.validate(backups.capture());backups.apply(copy);assert.deepEqual(store.connectionGroups()[0].autoSettings,{wakeDisabled:true,allowDirect:true});assert.equal(store.connectionGroups()[0].enabled,false);
 const old=structuredClone(copy);old.tables.connection_groups=old.tables.connection_groups.filter(g=>g.id!=='builtin-auto');backups.apply(backups.validate(old));const restored=store.connectionGroups()[0];assert.equal(restored.id,'builtin-auto');assert.equal(restored.enabled,true);assert.deepEqual(restored.autoSettings,{wakeDisabled:false,allowDirect:false});
 const invalid=structuredClone(copy);invalid.tables.connection_groups[0].members='["missing"]';assert.throws(()=>backups.validate(invalid));
}));

test('regional selectors and fallback references survive restore without cached membership; legacy groups migrate',()=>fixture(async({store,backups})=>{
 const p=store.importProfile({name:'Reserve',value:'socks5://192.0.2.1:1080'});const manual=store.saveConnectionGroup(null,{name:'Manual',members:[p.id]}),old=backups.capture();
 const region=store.saveConnectionGroup(null,{name:'EU',kind:'region',regionSettings:{locations:['region:european-union','country:US'],fallbackId:manual.id}});const copy=backups.capture();backups.apply(backups.validate(copy));const g=store.connectionGroups().find(g=>g.id===region.id);assert.equal(g.kind,'region');assert.deepEqual(g.regionSettings,{locations:['region:european-union','country:US'],fallbackId:manual.id});assert.deepEqual(g.resolvedMembers,[]);
 for(const mutate of [s=>s.tables.connection_groups.find(g=>g.id===region.id).region_settings=JSON.stringify({locations:['country:XX']}),s=>s.tables.connection_groups.find(g=>g.id===manual.id).members=JSON.stringify([region.id]),s=>s.tables.connection_groups.find(g=>g.id===region.id).region_settings=JSON.stringify({locations:['country:US'],fallbackId:'missing'})]){const bad=structuredClone(copy);mutate(bad);assert.throws(()=>backups.validate(bad));}
 for(const row of old.tables.connection_groups){delete row.kind;delete row.region_settings;}backups.apply(backups.validate(old));assert.equal(store.connectionGroups().find(g=>g.id===manual.id).kind,'manual');
}));

test('update source is portable without copying runtime update state; old copies default to releases',()=>fixture(async({dir,backups})=>{
 const name='system-update-source.json',path=join(dir,name);writeFileSync(path,JSON.stringify({channel:'alpha'}));
 const snapshot=backups.capture(),secret=generateBackupSecret();
 assert.equal(snapshot.files['system.json'],undefined);
 const decoded=await decryptConfiguration(await encryptConfiguration(snapshot,secret),secret);
 writeFileSync(path,JSON.stringify({channel:'release'}));backups.apply(backups.validate(decoded));
 assert.equal(JSON.parse(readFileSync(path,'utf8')).channel,'alpha');
 const old=structuredClone(snapshot);delete old.files[name];backups.apply(backups.validate(old));
 assert.equal(JSON.parse(readFileSync(path,'utf8')).channel,'release');
 for(const value of [{channel:'unknown'},{channel:'alpha',token:'secret'},[],null]){
  const invalid=structuredClone(snapshot);invalid.files[name]=Buffer.from(JSON.stringify(value)).toString('base64');
  assert.throws(()=>backups.validate(invalid),/Invalid configuration/);
 }
 assert.equal(JSON.parse(readFileSync(path,'utf8')).channel,'release');
}));

test('failed restore rolls back the update source with other configuration files',()=>fixture(async({dir,store,backups})=>{
 const path=join(dir,'system-update-source.json');writeFileSync(path,JSON.stringify({channel:'alpha'}));
 const snapshot=backups.capture();snapshot.files['system-update-source.json']=Buffer.from(JSON.stringify({channel:'release'})).toString('base64');
 const refresh=store.refreshDomainPresets;store.refreshDomainPresets=()=>{throw Error('Restore fixture');};
 try{assert.throws(()=>backups.apply(backups.validate(snapshot)),/Restore fixture/);}finally{store.refreshDomainPresets=refresh;}
 assert.equal(JSON.parse(readFileSync(path,'utf8')).channel,'alpha');
}));
test('an interrupted journal from before update-source support remains recoverable',()=>fixture(async({dir,store})=>{
 const {beginConfigurationFiles,recoverConfigurationFiles}=await import('../server/configuration-files.js');
 mkdirSync(join(dir,'adguard'));writeFileSync(join(dir,'adguard/AdGuardHome.yaml'),'changed');
 beginConfigurationFiles(store.db,dir,{'adguard/AdGuardHome.yaml':Buffer.from('original'),'domain-lists/catalog.json':null});
 const journal=join(dir,'configuration-restore/journal.json'),value=JSON.parse(readFileSync(journal,'utf8'));value.files.pop();writeFileSync(journal,JSON.stringify(value));
 recoverConfigurationFiles(store.db,dir);assert.equal(readFileSync(join(dir,'adguard/AdGuardHome.yaml'),'utf8'),'original');
}));

test('restore preview includes a missing active transit interface and deduplicates shared ports',()=>fixture(async({dir,store,backups})=>{
 const old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const interfaces=[{name:'eth0',type:'ethernet',addresses:['192.168.1.86/24']},{name:'wlan0',type:'wifi',addresses:[]},{name:'eth3',type:'ethernet',addresses:['192.168.33.86/24']}];
 store.updateNetworkSettings({uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'Fixture',password:'fixturepass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'},transit:{enabled:true,mode:'auto',interface:'eth3',subnets:[],returnGateway:'192.168.33.1',routeId:'builtin-auto'}},interfaces);
 const server=createServer(store,{interfaces:()=>interfaces.filter(row=>row.name!=='eth3')});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{const response=await fetch(base+'auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Backup fixture password'})}),session=await response.json(),headers={'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};const saved=await backups.create(),preview=await fetch(base+'configuration/preview',{method:'POST',headers,body:JSON.stringify({backupId:saved.id})});assert.equal(preview.status,200);assert.deepEqual((await preview.json()).missingInterfaces,['eth3']);}finally{await new Promise(r=>server.close(r));await server.cleanup;if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;}
}));
