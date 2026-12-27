import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readlink,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ModuleUpdates,releaseAsset} from '../server/module-updates.js';
const digest='a'.repeat(64);
const release=(version='v99.0.0')=>({tag_name:version,assets:[{name:`mihomo-linux-arm64-${version}.gz`,size:10,digest:'sha256:'+digest,browser_download_url:`https://github.com/MetaCubeX/mihomo/releases/download/${version}/mihomo-linux-arm64-${version}.gz`}]});
async function fixture(run,options={}){const dir=await mkdtemp(join(tmpdir(),'fg-updates-'));try{const manager=new ModuleUpdates({root:join(dir,'modules'),state:join(dir,'state'),platform:'linux',arch:'arm64',fetchImpl:async()=>({ok:true,json:async()=>release()}),...options});await run(manager,dir);}finally{await rm(dir,{recursive:true,force:true});}}
test('release selection rejects prereleases, missing digests, wrong hosts and architectures',()=>{
 assert.equal(releaseAsset('mihomo',release()).version,'v99.0.0');
 for(const mutate of [r=>r.prerelease=true,r=>r.assets[0].digest=null,r=>r.assets[0].browser_download_url='https://evil.example/malware',r=>r.assets[0].name='mihomo-linux-amd64-v99.0.0.gz']){const r=release();mutate(r);assert.throws(()=>releaseAsset('mihomo',r));}
});
test('checks run in the background and enforce one operation, verified candidate and platform',()=>fixture(async m=>{
 m.start('check','mihomo');assert.throws(()=>m.start('check','xray'),/Wait/);await m.task;assert.equal(m.rows.mihomo.state,'available');
 assert.throws(()=>m.start('update','mihomo','v98.0.0'),/updates first/);assert.throws(()=>m.start('update','../../etc','v99.0.0'),/with the application/);
 const restored=new ModuleUpdates({root:m.root,state:m.state});assert.equal(restored.rows.mihomo.candidate.version,'v99.0.0');m.arch='ia32';assert.throws(()=>m.start('update','mihomo','v99.0.0'),/ARM64/);
}));
test('checksum failure never creates an archive or activates a binary',()=>fixture(async(m,dir)=>{
 await assert.rejects(m.download({url:'https://github.com/test',sha256:digest,size:3},join(dir,'archive')),/checksum/);
},{fetchImpl:async()=>({ok:true,body:[Buffer.from('bad')]})}));
test('successful install activates the staged version and records completion',()=>fixture(async(m,dir)=>{
 await mkdir(join(m.root,'mihomo'),{recursive:true});const next=join(dir,'new');await mkdir(next);m.install=async()=>next;let restarted=0;m.restart=async()=>{restarted++;};
 await m.check('mihomo');m.start('update','mihomo','v99.0.0');await m.task;
 assert.equal(await readlink(join(m.root,'mihomo/current')),next);assert.equal(m.rows.mihomo.state,'updated');assert.equal(restarted,1);
}));
test('failed service restart restores the previous symlink',()=>fixture(async(m,dir)=>{
 await mkdir(join(m.root,'mihomo'),{recursive:true});const before=join(dir,'old'),next=join(dir,'new');await mkdir(before);await mkdir(next);await symlink(before,join(m.root,'mihomo/current'));
 m.install=async()=>next;let attempts=0;m.restart=async()=>{if(++attempts===1)throw new Error('fixture start failed');};
 await m.check('mihomo');m.start('update','mihomo','v99.0.0');await m.task;
 assert.equal(await readlink(join(m.root,'mihomo/current')),before);assert.equal(m.rows.mihomo.state,'error');assert.equal(attempts,2);assert.ok(!m.rows.mihomo.error.includes('fixture'));
}));
test('interrupted activation restores the journaled previous target on helper startup',()=>fixture(async(m,dir)=>{
 await mkdir(join(m.root,'mihomo'),{recursive:true});const before=join(dir,'old'),next=join(dir,'new');await symlink(next,join(m.root,'mihomo/current'));
 await m.set('mihomo',{state:'restarting',previous:before});const restored=new ModuleUpdates({root:m.root,state:m.state});await restored.recover();assert.equal(await readlink(join(m.root,'mihomo/current')),before);assert.equal(restored.rows.mihomo.state,'error');
}));

test('verified download writes exactly the expected archive',()=>fixture(async(m,dir)=>{
 const bytes=Buffer.from('verified');m.fetchImpl=async()=>({ok:true,body:[bytes]});
 await m.download({url:'https://github.com/test',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')},join(dir,'archive'));
 const {readFile}=await import('node:fs/promises');assert.deepEqual(await readFile(join(dir,'archive')),bytes);
}));
test('failed rollback remains visible and journaled for recovery',()=>fixture(async(m,dir)=>{
 await mkdir(join(m.root,'mihomo'),{recursive:true});await symlink(join(dir,'old'),join(m.root,'mihomo/current'));m.install=async()=>join(dir,'new');m.restart=async()=>{throw new Error('fixture failed');};
 await m.check('mihomo');m.start('update','mihomo','v99.0.0');await m.task;assert.equal(m.rows.mihomo.rollbackPending,true);assert.match(m.rows.mihomo.error,/Could not restore/);assert.ok(m.rows.mihomo.previous);
}));

test('service restart waits for systemd stop job before checking readiness',()=>fixture(async m=>{
 const commands=[];m.execute=async(command,args,options)=>{commands.push({command,args,options});};
 m.fetchImpl=async()=>{throw Error('Public resource transport must not fetch localhost');};
 m.healthAddress=()=>{assert.equal(commands.length,1);return 'http://127.0.0.1:80';};
 m.healthFetch=async url=>{assert.ok(['http://127.0.0.1:80/api/health','http://127.0.0.1:80/api/auth/session'].includes(url));return {ok:true,json:async()=>({ready:true,setupRequired:false})};};
 await m.restartService('zapret');
 assert.ok(commands[0].options.timeout>90000);
 assert.equal(commands.length,1);
}));

 test('x86-64 uses compatible upstream binaries and updates are supported',()=>{
 const r=release();r.assets[0].name='mihomo-linux-amd64-compatible-v99.0.0.gz';r.assets[0].browser_download_url='https://github.com/MetaCubeX/mihomo/releases/download/v99.0.0/'+r.assets[0].name;
 assert.ok(releaseAsset('mihomo',r,'x64').url.includes('amd64-compatible'));
 assert.throws(()=>releaseAsset('mihomo',release(),'x64'),/archive/);
 const m=new ModuleUpdates({platform:'linux',arch:'x64',state:'/nonexistent-fg-test'});assert.ok(m.snapshot().every(row=>row.supported));
 });

test('module staging remains readable under a restrictive helper umask',()=>fixture(async(m,dir)=>{
 const {stat}=await import('node:fs/promises');const previous=process.umask(0o077);
 try{
  m.download=async(_candidate,path)=>writeFile(path,'fixture');m.execute=async(command,args)=>{if(command==='python3')await writeFile(join(args[4],'mihomo'),Buffer.from([127,69,76,70,1]),{mode:0o755});};
  const staged=await m.stage('mihomo',{version:'fixture',sha256:digest});
  for(const path of [m.root,join(m.root,'mihomo'),staged])assert.equal((await stat(path)).mode & 0o777,0o755);
  assert.equal((await stat(join(staged,'manifest.json'))).mode & 0o777,0o644);
 }finally{process.umask(previous);}
}));
test('Tor archive extraction makes nested transport directories traversable under umask 077',async()=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 await promisify(execFile)('python3',['-c',`
import io,os,pathlib,subprocess,sys,tarfile,tempfile
with tempfile.TemporaryDirectory() as tmp:
 root=pathlib.Path(tmp);archive=root/'bundle.tar.gz';target=root/'staged'
 names=['tor/tor','tor/libcrypto.so.3','tor/libssl.so.3','tor/libevent-2.1.so.7','tor/pluggable_transports/lyrebird','tor/pluggable_transports/pt_config.json','data/geoip','data/geoip6','docs/tor.txt','docs/lyrebird.txt','docs/openssl.txt','docs/libevent.txt','docs/zlib.txt']
 with tarfile.open(archive,'w:gz') as bundle:
  for name in names:
   member=tarfile.TarInfo(name);member.size=7;bundle.addfile(member,io.BytesIO(b'fixture'))
 os.umask(0o077)
 subprocess.run([sys.executable,'scripts/extract-module.py','tor','fixture',str(archive),str(target),'arm64'],check=True)
 for directory in [target,*[p for p in target.rglob('*') if p.is_dir()]]:assert directory.stat().st_mode & 0o777 == 0o755,directory
 for name in names:assert (target/name).stat().st_mode & 0o444 == 0o444,name
 `]);
});

test('release-managed modules cannot be independently checked or updated, including legacy state',()=>fixture(async(m,dir)=>{
 for(const id of ['system','outline','tor','lantern']){assert.throws(()=>m.start('check',id),/with the application/);assert.throws(()=>m.start('update',id,'99'),/with the application/);}
 assert.ok(!m.snapshot().some(row=>['tor','lantern','outline'].includes(row.id)));
 await writeFile(join(m.state,'status.json'),JSON.stringify({tor:{state:'installing',previous:'/old',rollbackPending:true}})).catch(async()=>{await mkdir(m.state,{recursive:true});await writeFile(join(m.state,'status.json'),JSON.stringify({tor:{state:'installing',previous:'/old',rollbackPending:true}}));});
 const restored=new ModuleUpdates({root:m.root,state:m.state});assert.equal(restored.rows.tor,undefined);assert.equal(restored.interrupted.length,0);
}));

test('AdGuard validator can migrate only an isolated copy and rollback restores private readable ownership',()=>fixture(async(m,dir)=>{
 const {readFile,stat,readdir,chmod}=await import('node:fs/promises');const previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=join(dir,'state-files');
 try{const folder=join(process.env.FREEDOMGATE_STATE_DIR,'adguard');await mkdir(folder,{recursive:true});const live=join(folder,'AdGuardHome.yaml');await writeFile(live,'original',{mode:0o600});const owner=await stat(live);let checked;
 m.execute=async(_binary,args)=>{checked=args.at(-1);assert.notEqual(checked,live);await writeFile(checked,'migrated');await chmod(checked,0o400);};
 await m.validateConfig('adguard','fixture-binary');assert.equal(await readFile(live,'utf8'),'original');assert.equal((await stat(live)).uid,owner.uid);assert.equal((await stat(live)).mode&0o777,0o600);assert.deepEqual(await readdir(m.state),[]);
 const backup=join(dir,'backup');await writeFile(backup,'restored',{mode:0o400});await writeFile(live,'broken');const {restoreModuleConfig}=await import('../server/module-updates.js');await restoreModuleConfig(backup,live);assert.equal(await readFile(live,'utf8'),'restored');assert.equal((await stat(live)).uid,(await stat(folder)).uid);assert.equal((await stat(live)).mode&0o777,0o600);
 }finally{if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}));
test('module archive validation uses the shared download fallback before installation',async()=>{
 const {createResourceFetch}=await import('../server/resource-fetch.js');const bytes=Buffer.from('verified archive'),paths=[];
 const fetchImpl=createResourceFetch({gateways:()=>[{id:'working',port:28001,secret:'a'.repeat(64)}],request:async(url,{gateway})=>{paths.push(gateway?.id || 'direct');return {status:200,headers:new Headers(),body:gateway?bytes:Buffer.from('blocked HTTP 200')};}});
 await fixture(async(manager,dir)=>{const path=join(dir,'download');await manager.download({url:'https://github.com/fixture/archive',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')},path);const {readFile}=await import('node:fs/promises');assert.deepEqual(await readFile(path),bytes);assert.deepEqual(paths,['direct','working']);},{fetchImpl});
});

test('local module evidence is independent of a failed source check and invalidates when files change',()=>fixture(async(m)=>{
 const directory=join(m.root,'mihomo','current');await mkdir(directory,{recursive:true});const binary=Buffer.from([127,69,76,70,1,2,3,4]),binarySha256=createHash('sha256').update(binary).digest('hex');await writeFile(join(directory,'mihomo'),binary,{mode:0o755});await writeFile(join(directory,'manifest.json'),JSON.stringify({version:'v99.0.0',binarySha256}));
 assert.equal(m.snapshot().find(row=>row.id==='mihomo').installation.verification,'checksum');m.fetchImpl=async()=>{throw Error('PRIVATE_SOURCE');};m.start('check','mihomo');await m.task;let row=m.snapshot().find(row=>row.id==='mihomo');assert.equal(row.state,'error');assert.equal(row.operation,'check');assert.equal(row.current,'v99.0.0');assert.equal(row.installation.state,'present');assert.equal(row.error,'Could not check for updates.');
 await writeFile(join(directory,'mihomo'),Buffer.from([127,69,76,70,9,8,7,6]));row=m.snapshot().find(row=>row.id==='mihomo');assert.equal(row.installation.state,'damaged');assert.equal(row.current,'—');m.fetchImpl=async()=>({ok:true,json:async()=>release()});await m.check('mihomo');assert.equal(m.rows.mihomo.state,'available');
 await rm(join(directory,'mihomo'));assert.equal(m.snapshot().find(row=>row.id==='mihomo').installation.state,'damaged');await rm(directory,{recursive:true});assert.equal(m.snapshot().find(row=>row.id==='mihomo').installation.state,'missing');
}));
test('an unavailable source cannot manufacture an installed version from the lock file',()=>fixture(async(m)=>{
 m.fetchImpl=async()=>{throw Error('PRIVATE');};m.start('check','adguard');await m.task;const row=m.snapshot().find(row=>row.id==='adguard');assert.equal(row.current,'—');assert.equal(row.installation.state,'missing');assert.equal(row.state,'error');
}));
test('legacy module directories remain usable but are not described as checksum-verified without a digest',()=>fixture(async(m)=>{
 const path=join(m.root,'mihomo','v1.19.33');await mkdir(path,{recursive:true});await writeFile(join(path,'mihomo'),Buffer.from([127,69,76,70,1]),{mode:0o755});await writeFile(join(path,'manifest.json'),JSON.stringify({version:'v1.19.33'}));
 const row=m.snapshot().find(row=>row.id==='mihomo');assert.equal(row.current,'v1.19.33');assert.equal(row.installation.state,'present');assert.equal(row.installation.verification,'files');
 const pinned=join(m.root,'mihomo','v1.19.36');await mkdir(pinned,{recursive:true});await writeFile(join(pinned,'mihomo'),Buffer.from([127,69,76,70,1]),{mode:0o755});await writeFile(join(pinned,'manifest.json'),JSON.stringify({version:'v1.19.36'}));
 assert.equal(m.snapshot().find(row=>row.id==='mihomo').current,'v1.19.36');
 await symlink(path,join(m.root,'mihomo','current'));assert.equal(m.snapshot().find(row=>row.id==='mihomo').current,'v1.19.33','An explicitly selected old core is not silently replaced by the pinned core.');
}));

test('background Xray incompatibility is journaled without UI polling or configuration secrets',async t=>{
 const messages=[];t.mock.method(console,'error',message=>messages.push(message));
 const {classifySystemEvent}=await import('../server/system-journal.js');
 const {Store}=await import('../server/store.js');
 const {Auth}=await import('../server/auth.js');
 const {presentEvent}=await import('../shared/event-log.js');
 await fixture(async(m,dir)=>{
  const oldState=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
  const store=new Store(':memory:');new Auth(store.db);
  try{
   await mkdir(join(dir,'xray','connection'),{recursive:true});await writeFile(join(dir,'xray','connection','config.json'),JSON.stringify({outbounds:[{protocol:'vless',settings:{vnext:[{address:'192.0.2.1',port:443,users:[{id:'fixture',encryption:'none'}]}]}}]}));
   m.rows.xray={state:'available',candidate:{version:'v99.0.0',platform:'linux-arm64'}};
   m.execute=async()=>{throw Object.assign(Error('private command'),{stdout:'The feature VLESS outbound "settings.vnext" has been removed; secret fixture password'});};
   m.install=async()=>{await m.set('xray',{phase:'configuration'});await m.validateConfig('xray','private binary');};
   m.start('update','xray','v99.0.0');await m.task;
   assert.equal(m.rows.xray.state,'error');assert.match(m.rows.xray.error,/VLESS configuration format/);
   assert.equal(messages.length,1);assert.ok(!messages[0].includes('secret') && !messages[0].includes('private'));
   const entry={MESSAGE:messages[0],_SYSTEMD_UNIT:'freedomgate-network.service',__CURSOR:'fixture-cursor',__REALTIME_TIMESTAMP:'1798000000000000'};
   const event=classifySystemEvent(entry);assert.deepEqual(event,['SYSTEM module-operation-failed',503,{id:'xray',operation:'update',stage:'configuration',code:'xray-legacy-vless'}]);
   store.recordJournalEntry(entry,event);store.recordJournalEntry(entry,event);assert.equal(store.events().length,1);
   const shown=presentEvent(store.events()[0]);assert.equal(shown.parameters.module,'Xray');assert.equal(shown.parameters.stage,'Checking configuration');assert.match(shown.parameters.reason,/VLESS/);
   await m.set('xray',{state:'checking',error:null});assert.equal(store.events()[0].status,503,'a later check cannot erase the failure');
  }finally{store.close();if(oldState===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=oldState;}
 });
});

// Resolve the actual restarted process environment, never the updater's HOST/PORT.
for(const [host,expected] of [['127.0.0.1','127.0.0.1'],['192.168.1.68','192.168.1.68'],['0.0.0.0','127.0.0.1'],['::','[::1]'],['::1','[::1]'],['fd00::68','[fd00::68]'],['localhost','localhost']]){
 test(`module restart checks the managed ${host} binding and custom port`,()=>fixture(async m=>{
  const {managedHttpAddress}=await import('../scripts/install-health.mjs');let restarted=false;const urls=[];
  m.execute=async()=>{restarted=true;};
  m.healthAddress=()=>managedHttpAddress({run:(_cmd,args)=>{assert.equal(restarted,true);return args[0]==='show'?'4567':'';},read:path=>{assert.equal(path,'/proc/4567/environ');return `HOST=${host}\0PORT=8088\0`;}});
  m.fetchImpl=async()=>{assert.fail('Readiness must not use resource gateways');};
  m.healthFetch=async(url,options)=>{urls.push(url);assert.equal(options.redirect,'error');return {ok:true,json:async()=>url.endsWith('/api/health')?{ready:true}:{setupRequired:false}};};
  await m.restartService('mihomo');
  assert.deepEqual(urls,[`http://${expected}:8088/api/health`,`http://${expected}:8088/api/auth/session`]);
 }));
}
for(const [name,address,response] of [
 ['service absent',()=>{throw Error('not running');},null],
 ['not ready',()=> 'http://127.0.0.1:80',{ready:false}],
 ['truthy readiness',()=> 'http://127.0.0.1:80',{ready:'true'}],
 ['HTTP failure',()=> 'http://192.168.1.68:8088',null],
 ['invalid JSON',()=> 'http://192.168.1.68:8088','invalid'],
 ['auth route absent',()=> 'http://192.168.1.68:8088',{ready:true}],
])test(`module readiness rejects ${name}`,()=>fixture(async m=>{
 m.healthAddress=address;m.healthTimeoutMs=0;m.execute=async()=>{};
 m.healthFetch=async()=>({ok:response!==null,json:async()=>{if(response==='invalid')throw Error('bad JSON');return response;}});
 await assert.rejects(m.restartService('mihomo'),/did not become ready/);
}));
test('module readiness resolves the address again while the new process starts',()=>fixture(async m=>{
 let attempts=0;m.execute=async()=>{};m.healthTimeoutMs=1000;m.healthIntervalMs=1;
 m.healthAddress=()=>{if(++attempts===1)throw Error('process starting');return 'http://192.168.1.68:8088';};
 m.healthFetch=async url=>({ok:true,json:async()=>url.endsWith('/api/health')?{ready:true}:{setupRequired:true}});
 await m.restartService('mihomo');assert.equal(attempts,2);
}));
test('failed candidate readiness rolls back and checks the previous process LAN binding',()=>fixture(async(m,dir)=>{
 await mkdir(join(m.root,'mihomo'),{recursive:true});const before=join(dir,'old'),next=join(dir,'new');await mkdir(before);await mkdir(next);await symlink(before,join(m.root,'mihomo/current'));
 let restarts=0;const urls=[];m.install=async()=>next;m.execute=async()=>{restarts++;};m.healthTimeoutMs=0;
 m.healthAddress=()=>restarts===1?'http://127.0.0.1:8080':'http://192.168.1.68:8088';
 m.healthFetch=async url=>{urls.push(url);return {ok:true,json:async()=>url.endsWith('/api/health')?{ready:restarts===2}:{setupRequired:false}};};
 await m.check('mihomo');m.start('update','mihomo','v99.0.0');await m.task;
 assert.equal(await readlink(join(m.root,'mihomo/current')),before);assert.equal(restarts,2);assert.equal(m.rows.mihomo.state,'error');assert.ok(!m.rows.mihomo.rollbackPending);
 assert.deepEqual(urls,['http://127.0.0.1:8080/api/health','http://192.168.1.68:8088/api/health','http://192.168.1.68:8088/api/auth/session']);
}));
for(const environment of ['HOST=untrusted.example\0','HOST=127.0.0.1\0PORT=0\0','HOST=192.168.1.68\0PORT=65536\0'])test(`module readiness rejects invalid bind ${JSON.stringify(environment)}`,()=>fixture(async m=>{
 const {managedHttpAddress}=await import('../scripts/install-health.mjs');m.execute=async()=>{};m.healthTimeoutMs=0;
 m.healthAddress=()=>managedHttpAddress({run:(_cmd,args)=>args[0]==='show'?'123':'',read:()=>environment});
 m.healthFetch=async()=>assert.fail('Invalid binding must not issue HTTP requests');
 await assert.rejects(m.restartService('xray'),/did not become ready/);
}));
test('successful activation uses real HTTP readiness on the managed loopback port',()=>fixture(async(m,dir)=>{
 const {createServer}=await import('node:http');const {managedHttpAddress}=await import('../scripts/install-health.mjs');const urls=[];
 const server=createServer((req,res)=>{urls.push(req.url);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/api/health'?{ready:true}:{setupRequired:false}));});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 try{
  await mkdir(join(m.root,'mihomo'),{recursive:true});const next=join(dir,'new');await mkdir(next);m.install=async()=>next;let restarts=0;m.execute=async()=>{restarts++;};
  m.healthAddress=()=>managedHttpAddress({run:(_cmd,args)=>args[0]==='show'?'123':'',read:()=>`HOST=127.0.0.1\0PORT=${server.address().port}\0`});
  await m.check('mihomo');m.start('update','mihomo','v99.0.0');await m.task;
  assert.equal(m.rows.mihomo.state,'updated');assert.equal(await readlink(join(m.root,'mihomo/current')),next);assert.equal(restarts,1);assert.deepEqual(urls,['/api/health','/api/auth/session']);
 }finally{await new Promise(resolve=>server.close(resolve));}
}));
