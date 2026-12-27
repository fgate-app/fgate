import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,stat,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SystemUpdates,sourceCommit} from '../server/system-updates.js';
const commit='a'.repeat(40);
test('future release components announce themselves without a hardcoded module list',async()=>{
 const {componentProgress,mergeComponentProgress}=await import('../server/system-update-progress.js');
 const info=componentProgress('FG_MODULE_INFO '+JSON.stringify({id:'future-vpn',name:'Future VPN',version:'v2'}));assert.deepEqual(info,{id:'future-vpn',name:'Future VPN',version:'v2'});
 const waiting=mergeComponentProgress({},info,100);assert.equal(waiting.startedAt,undefined);assert.equal(mergeComponentProgress(waiting,{stage:'building',progress:20},500).startedAt,500);
 assert.deepEqual(componentProgress('FG_MODULE_STAGE future-vpn building 20'),{id:'future-vpn',stage:'building',progress:20});assert.equal(componentProgress('FG_MODULE_INFO '+JSON.stringify({...info,id:'constructor'})),null);
 const complete=mergeComponentProgress({stage:'building',progress:20,startedAt:100,download:{downloadPath:'direct'}},{stage:'reuse',progress:100},200);assert.equal(complete.download,null);assert.equal(complete.downloadPath,null);assert.equal(complete.finishedAt,200);
 assert.deepEqual(mergeComponentProgress(complete,{download:{state:'downloading'}},300),complete);assert.equal(mergeComponentProgress(complete,{stage:'complete',progress:100},400).finishedAt,200);
 const rebuilt=mergeComponentProgress(complete,{stage:'building',progress:15},500);assert.equal(rebuilt.progress,15);assert.equal(rebuilt.startedAt,500);assert.equal(rebuilt.finishedAt,null);
});
test('an in-flight build download keeps its original component after the next stage begins',async()=>{
 const {startInstallerNetwork}=await import('../server/installer-network.js');let owner='first-module',started,release;const begun=new Promise(resolve=>started=resolve),waiting=new Promise(resolve=>release=resolve),events=[];
 const network=await startInstallerNetwork({progressForResource:()=>{const id=owner;return value=>events.push({id,...value});},fetchImpl:async(_url,{onProgress})=>{started();await waiting;onProgress({receivedBytes:1});return new Response('x');}});
 try{const request=fetch(network.environment.FREEDOMGATE_BUILD_PROXY+'resource/'+Buffer.from('https://example.com/archive').toString('base64url'));await begun;owner='second-module';release();await(await request).text();assert.equal(events[0].id,'first-module');}
 finally{release();await network.close();}
});
async function fixture(run){const state=await mkdtemp(join(tmpdir(),'fg-system-'));try{const manager=new SystemUpdates({state,release:join(state,'release'),supported:true,minimumFreeBytes:0,prepareRuntime:async work=>({node:'/target/node',worker:join(work,'target-coordinator.mjs'),cleanup:join(work,'target-cleanup.mjs')}),fetchImpl:async()=>new Response(JSON.stringify({sha:commit})),execute:async()=>{}});await manager.set({channel:'alpha'});await run(manager);}finally{await rm(state,{recursive:true,force:true});}}
test('system update pins the official commit and compares the installed manifest',()=>fixture(async m=>{
 const calls=[];m.fetchImpl=async(url,options)=>{calls.push(url);options.validate(Buffer.from(JSON.stringify({sha:commit})));return new Response(JSON.stringify({sha:commit}));};
 m.start('check');assert.throws(()=>m.start('check'),/Wait/);await m.task;assert.equal(m.snapshot().state,'available');assert.equal(m.snapshot().candidate.commit,commit);assert.equal(calls[0],'https://api.github.com/repos/fgate-app/fgate/commits/main');
 await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false}));await m.check();assert.equal(m.snapshot().state,'current');assert.equal(m.snapshot().current,commit.slice(0,7));
}));
test('system update rejects unsupported deployments, malformed revisions and stale selections',()=>fixture(async m=>{
 for(const value of ['main','../other','a'.repeat(39),null])assert.throws(()=>sourceCommit(value),/revision/);
 assert.throws(()=>m.start('delete'),/operation/);assert.throws(()=>m.start('update',commit),/first/);
 await m.check();assert.throws(()=>m.start('update','b'.repeat(40)),/first/);m.supported=false;assert.throws(()=>m.start('check'),/native/);
}));
test('system update extracts before launching an independent worker and persists its running state',()=>fixture(async m=>{
 await m.check();const calls=[];m.fetchImpl=async url=>{assert.equal(url,'https://codeload.github.com/fgate-app/fgate/tar.gz/'+commit);return new Response('archive');};m.execute=async(command,args)=>{calls.push({command,args});};
 m.start('update',commit);await m.task;assert.equal(m.snapshot().state,'installing');assert.equal(m.busy,true);assert.equal(calls[0].command,'python3');assert.equal(calls[1].command,'systemd-run');assert.ok(calls[1].args.includes('--unit=freedomgate-update'));assert.throws(()=>m.start('check'),/Wait/);
 const restored=new SystemUpdates({state:m.state,release:m.release,supported:true,execute:async()=>{}});await restored.recover();assert.equal(restored.snapshot().state,'installing');
 restored.execute=async()=>{throw Error();};await restored.recover();assert.equal(restored.snapshot().state,'error');
}));
test('invalid archive or download never launches installer and preserves a visible failure',()=>fixture(async m=>{
 await m.check();m.fetchImpl=async()=>new Response('bad');m.execute=async(command)=>{assert.equal(command,'python3');throw Error('fixture');};m.start('update',commit);await m.task;assert.equal(m.snapshot().state,'error');assert.equal(m.snapshot().error.includes('fixture'),false);assert.equal(m.busy,false);
}));
test('system source extraction rejects links and traversal',async()=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 await promisify(execFile)('python3',['-c',`
import io,pathlib,subprocess,tarfile,tempfile,sys
with tempfile.TemporaryDirectory() as tmp:
 root=pathlib.Path(tmp)
 for i,(name,link) in enumerate([('fgate-${commit}/../escape',False),('fgate-${commit}/link',True)]):
  archive=root/(str(i)+'.tgz')
  with tarfile.open(archive,'w:gz') as out:
   member=tarfile.TarInfo(name)
   if link:member.type=tarfile.SYMTYPE;member.linkname='/etc'
   out.addfile(member,io.BytesIO())
  result=subprocess.run([sys.executable,'scripts/extract-system.py',str(archive),str(root/('out'+str(i))),'${commit}'],capture_output=True)
  assert result.returncode!=0
 assert not (root/'escape').exists()
 `]);
});

test('independent system job records success and restores on failed post-install readiness',async()=>{
 const {runSystemUpdate}=await import('../server/system-update-job.js');
 for(const [ready,admin,cleanupFails] of [[true,true,false],[false,true,false],[true,false,false],[true,true,true]])await fixture(async m=>{
  const work=join(m.state,'system-work-fixture'),backup=join(m.state,'backup');await mkdir(join(work,'source'),{recursive:true});await mkdir(backup);await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false}));
  await writeFile(join(work,'job.json'),JSON.stringify({commit}));await m.set({state:'installing',work});const commands=[],phases=[];
  await runSystemUpdate({work,healthTimeoutMs:0,prepare:false,release:m.release,execute:async(command,args,options)=>{commands.push([command,...args]);if(command==='sh'){phases.push(options.env.FREEDOMGATE_INSTALL_PHASE);assert.equal(options.env.FREEDOMGATE_REUSE_RELEASE,await realpath(m.release));assert.equal(options.env.FREEDOMGATE_ROLLBACK_RELEASE,await realpath(m.release));assert.equal(options.env.FREEDOMGATE_DEFER_RETENTION,'1');assert.equal(options.env.FREEDOMGATE_UPDATER_COMMIT,commit);assert.ok(options.timeout>45*60*1000);}if(args.includes('--prune-snapshots') && cleanupFails)throw Error('Cleanup fixture');return {stdout:args.includes('snapshot')?backup:'installer output',stderr:''};},healthAddress:()=> 'http://127.0.0.1:8088',healthFetch:async url=>{assert.ok(url.startsWith('http://127.0.0.1:8088/'));return new Response(JSON.stringify(url.endsWith('/api/health')?{ready}:admin?{setupRequired:false}:{}));}});
  assert.deepEqual(phases,ready&&admin?['core','full']:['core']);assert.equal(m.snapshot().state,ready&&admin?'updated':'error');assert.equal(commands.some(args=>args.includes('restore')),!(ready&&admin));assert.equal(commands.some(args=>args.includes('--prune-snapshots')),ready&&admin);if(ready&&admin){const mark=commands.find(args=>args.includes('--mark-ready'));assert.ok(mark);assert.equal(mark[mark.indexOf('--backup')+1],backup);assert.equal(mark[mark.indexOf('--previous')+1],await realpath(m.release));assert.ok(commands.indexOf(mark)<commands.findIndex(args=>args.includes('--prune-snapshots')));}if(ready&&admin)assert.equal(m.snapshot().current,commit.slice(0,7));
 });
});

test('module reuse checks source inputs, version, architecture and binary integrity',async()=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');const result=await promisify(execFile)('python3',['-m','unittest','discover','-s','tests','-p','test_module_reuse.py']);assert.match(result.stderr,/OK/);
});
test('installer progress accepts only fixed stages and changes stage percentages',async()=>{
 const {installerProgress}=await import('../server/system-update-progress.js');let previous=0;
 for(const stage of ['dependencies','runtime','reuse','tor','lantern','outline','backup','web','frp','modules','package','activate','restart','health']){const row=installerProgress('FG_UPDATE_STAGE '+stage);assert.ok(row.progress>previous);previous=row.progress;}
 assert.equal(installerProgress('secret arbitrary log'),null);assert.equal(installerProgress('FG_UPDATE_STAGE injected'),null);
});
test('resource downloader can prohibit every direct attempt',async()=>{
 const {createResourceFetch}=await import('../server/resource-fetch.js');const paths=[];const gateway={id:'known',port:28001,secret:'a'.repeat(20)};
 const get=createResourceFetch({gateways:()=>[gateway],allowDirect:false,request:async(_url,{gateway})=>{paths.push(gateway?.id);return {status:200,headers:new Headers(),body:Buffer.from('ok')};}});await get('https://example.com/');assert.deepEqual(paths,['known']);
 await assert.rejects(createResourceFetch({allowDirect:false})('https://example.com/'),/unavailable/);
});

test('fallback is retried independently per resource, including checksum rejection',async()=>{
 const {createResourceFetch}=await import('../server/resource-fetch.js');const calls=[];
 const gateways=['a','b'].map((id,i)=>({id,port:28000+i,secret:'x'.repeat(20)}));
 const get=createResourceFetch({gateways:()=>gateways,request:async(url,{gateway})=>{calls.push([url,gateway?.id||'direct']);if(!gateway)throw Error();return {status:200,headers:new Headers(),body:Buffer.from(url.endsWith('/a')||gateway.id==='b'?'good':'bad')};}});
 for(const name of ['a','b'])await get('https://example.com/'+name,{validate:bytes=>{assert.equal(bytes.toString(),'good');}});
 assert.deepEqual(calls.map(([url,id])=>[url.slice(-1),id]),[['a','direct'],['a','a'],['b','direct'],['b','a'],['b','b']]);
});
test('installer resource adapter validates its private route and preserves Go/npm content',async()=>{
 const {startInstallerNetwork}=await import('../server/installer-network.js');const calls=[];
 const network=await startInstallerNetwork({fetchImpl:async url=>{calls.push(url);return new Response('verified-content');}});
 try{const base=network.environment.FREEDOMGATE_BUILD_PROXY;for(const path of ['go/example.org/module/@v/v1.zip','sumdb/lookup/example.org/module@v1','resource/'+Buffer.from('https://registry.npmjs.org/package.tgz').toString('base64url')])assert.equal(await(await fetch(base+path)).text(),'verified-content');assert.equal(calls[0],'https://proxy.golang.org/example.org/module/@v/v1.zip');assert.equal((await fetch(base.replace(/\/[a-f0-9]{48}\//,'/invalid/')+'go/foo')).status,404);
 }finally{await network.close();}
});
test('npm adapter restores the exact original lockfile and keeps integrity checks',()=>fixture(async m=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util'),{readFile}=await import('node:fs/promises');const run=promisify(execFile);
 const original=JSON.stringify({packages:{pkg:{resolved:'https://registry.npmjs.org/pkg.tgz',integrity:'sha512-original'}}});await writeFile(join(m.state,'package-lock.json'),original);
 await run(process.execPath,['scripts/configure-build-network.mjs','prepare',m.state],{env:{...process.env,FREEDOMGATE_BUILD_PROXY:'http://127.0.0.1:30000/'+'a'.repeat(48)+'/'}});
 const lock=JSON.parse(await readFile(join(m.state,'package-lock.json')));assert.equal(lock.packages.pkg.integrity,'sha512-original');assert.match(lock.packages.pkg.resolved,/127.0.0.1/);
 await run(process.execPath,['scripts/configure-build-network.mjs','restore',m.state]);assert.equal(await readFile(join(m.state,'package-lock.json'),'utf8'),original);
}));
test('component progress accepts only bounded module events',async()=>{
 const {componentProgress}=await import('../server/system-update-progress.js');assert.deepEqual(componentProgress('FG_MODULE_STAGE lantern building 35'),{id:'lantern',stage:'building',progress:35});assert.equal(componentProgress('FG_MODULE_STAGE ../shell building 35'),null);assert.equal(componentProgress('FG_MODULE_STAGE lantern building 101'),null);
});


test('global update check remains tracked while status polling recovers state',()=>fixture(async m=>{
 const {checkAllModuleUpdates}=await import('../server/module-updates.js');
 let release,started;const entered=new Promise(resolve=>{started=resolve;}),network=new Promise(resolve=>{release=resolve;});
 m.fetchImpl=async()=>{started();await network;return new Response(JSON.stringify({sha:commit}));};
 m.execute=async()=>{throw Error('No installer worker exists for a version check');};
 let moduleChecks=0;const modules={start(op){assert.equal(op,'check');moduleChecks++;this.task=Promise.resolve();}};
 const pending=checkAllModuleUpdates(m,modules);
 try{await entered;assert.equal(m.snapshot().state,'checking');await m.recover();assert.equal(m.snapshot().state,'checking');assert.equal(m.snapshot().error,null);assert.equal(moduleChecks,0);assert.throws(()=>m.start('check'),/Wait/);}
 finally{release();await pending;}
 assert.equal(m.snapshot().state,'available');assert.equal(moduleChecks,1);assert.equal(m.busy,false);
}));
test('global update check skips unsupported system and still checks modules after source failure',()=>fixture(async m=>{
 const {checkAllModuleUpdates}=await import('../server/module-updates.js');let checks=0;const modules={start(){checks++;this.task=Promise.resolve();}};
 m.supported=false;await checkAllModuleUpdates(m,modules);assert.equal(checks,1);
 m.supported=true;m.fetchImpl=async()=>{throw Error('Unavailable source');};await checkAllModuleUpdates(m,modules);assert.equal(checks,2);assert.equal(m.snapshot().state,'error');assert.equal(m.busy,false);
}));

test('offline release metadata displays known local revision and unknown local builds explicitly',()=>fixture(async m=>{
 await mkdir(m.release);
 for(const [metadata,expected] of [[{commit,localChanges:true},commit.slice(0,7)+'+local'],[{commit:null,localChanges:true},'local'],[{commit:'invented',localChanges:false},'local']]){
  await writeFile(join(m.release,'system-release.json'),JSON.stringify(metadata));assert.equal(m.snapshot().current,expected);
 }
}));

test('persisted update state cannot override installed version and local changes remain updateable',()=>fixture(async m=>{
 await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:true}));await m.set({current:'stale',state:'available'});
 assert.equal(m.snapshot().current,commit.slice(0,7)+'+local');await m.check();assert.equal(m.snapshot().state,'available');
}));
test('installed revision is checked before atomic metadata stamping',()=>fixture(async m=>{
 const {recordInstalledRelease}=await import('../server/system-release.js');await mkdir(m.release);const path=join(m.release,'system-release.json');
 const original=JSON.stringify({commit,localChanges:true,source:'archive'});await writeFile(path,original);
 assert.throws(()=>recordInstalledRelease(m.release,'b'.repeat(40)),/revision/);assert.equal(await readFile(path,'utf8'),original);
 recordInstalledRelease(m.release,commit);const row=JSON.parse(await readFile(path,'utf8'));assert.equal(row.source,'archive');assert.equal(row.localChanges,true);assert.ok(row.installedAt);assert.equal((await stat(path)).mode&0o777,0o644);
}));

test('new application health precedes module preparation and failure in the second pass restores the original release',async()=>{
 const {runSystemUpdate}=await import('../server/system-update-job.js');
 for(const fail of [false,true])await fixture(async m=>{
  const work=join(m.state,'system-work-fixture'),backup=join(m.state,'backup');await mkdir(join(work,'source'),{recursive:true});await mkdir(backup);await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false}));await writeFile(join(work,'job.json'),JSON.stringify({commit}));await m.set({state:'installing',work});
  const events=[],percentages=[];
  await runSystemUpdate({work,release:m.release,prepareModules:async({release,progress})=>{events.push('modules');assert.equal(release,await realpath(m.release));assert.equal(m.snapshot().phase,'modules');assert.equal(m.snapshot().state,'installing');await progress({stage:'cache',progress:6});percentages.push(m.snapshot().progress);},execute:async(command,args,options)=>{if(command==='sh'){events.push(options.env.FREEDOMGATE_INSTALL_PHASE);if(fail && options.env.FREEDOMGATE_INSTALL_PHASE==='full')throw Error('Module build failed');}if(args.includes('restore'))events.push('restore');return {stdout:args.includes('snapshot')?backup:'output',stderr:''};},healthAddress:()=> 'http://127.0.0.1',healthFetch:async url=>{if(url.endsWith('/api/health'))events.push('health');return new Response(JSON.stringify(url.endsWith('/api/health')?{ready:true}:{setupRequired:false}));}});
  assert.deepEqual(events,fail?['core','health','modules','full','restore']:['core','health','modules','full','health']);assert.equal(percentages[0],45);assert.equal(m.snapshot().state,fail?'error':'updated');
 });
});

test('an intermediate application cannot be mistaken for a complete installation or suppress retry',()=>fixture(async m=>{
 const {recordInstalledRelease}=await import('../server/system-release.js');await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false,updatePhase:'modules-pending'}));
 await m.check();assert.equal(m.snapshot().state,'available');assert.throws(()=>recordInstalledRelease(m.release,commit),/revision/);
}));

test('a new update drops previous phase, backup and core version before downloading',()=>fixture(async m=>{
 await m.set({phase:'modules',backup:'/old/backup',coreVersion:'old',components:{old:{stage:'building'}}});await m.check();
 m.fetchImpl=async()=>{const row=m.snapshot();assert.equal(row.phase,null);assert.equal(row.backup,null);assert.equal(row.coreVersion,null);assert.deepEqual(row.components,{});assert.ok(row.work.includes('system-work-'));return new Response('archive');};
 m.execute=async()=>{};await m.update(commit);assert.equal(m.snapshot().state,'installing');
}));

 test('system update tolerates transient readiness and auth failures after both restarts',()=>fixture(async m=>{
 const {runSystemUpdate}=await import('../server/system-update-job.js');const work=join(m.state,'system-work-transient'),backup=join(m.state,'backup');await mkdir(join(work,'source'),{recursive:true});await mkdir(backup);await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false}));await writeFile(join(work,'job.json'),JSON.stringify({commit}));await m.set({state:'installing',work});let phase,checks=0;const failures=new Set(),commands=[];
 await runSystemUpdate({work,prepare:false,release:m.release,healthTimeoutMs:1000,healthIntervalMs:1,healthAddress:()=> 'http://127.0.0.1',execute:async(command,args,options)=>{commands.push([command,...args]);if(command==='sh')phase=options.env.FREEDOMGATE_INSTALL_PHASE;return {stdout:args.includes('snapshot')?backup:'output',stderr:''};},healthFetch:async url=>{checks++;const key=phase+(url.endsWith('/api/health')?'-health':'-auth');if(!failures.has(key)){failures.add(key);if(key.endsWith('-auth'))throw Error('Temporary reset');return Response.json({ready:false});}return Response.json(url.endsWith('/api/health')?{ready:true}:{setupRequired:false});}});
 assert.equal(m.snapshot().state,'updated');assert.equal(commands.some(args=>args.includes('restore')),false);assert.equal(failures.size,4);assert.ok(checks>=10);
 }));

test('chosen update source survives manager restart and subsequent checks',()=>fixture(async m=>{
 await m.set({channel:'release'});m.start('check',undefined,'alpha');await m.task;
 const restarted=new SystemUpdates({state:m.state,release:m.release,supported:true,fetchImpl:m.fetchImpl});
 assert.equal(restarted.snapshot().channel,'alpha');await restarted.check();assert.equal(restarted.snapshot().channel,'alpha');assert.equal(restarted.snapshot().candidate.channel,'alpha');
}));

test('restoring source preferences hides a candidate from another channel and blocks installation',()=>fixture(async m=>{
 const {writeUpdateSource}=await import('../server/system-update-source.js');
 await m.check();assert.equal(m.snapshot().state,'available');
 writeUpdateSource(m.preferencesFile,'release');assert.equal(m.snapshot().channel,'release');assert.equal(m.snapshot().candidate,null);
 assert.throws(()=>m.start('update',commit),/Check for system updates first/);
}));
test('source migration preserves legacy choices but never overwrites a restored preference',()=>fixture(async m=>{
 await m.set({channel:undefined,candidate:{version:commit}});m.initializeSource();assert.equal(m.source(),'alpha');
 await m.set({channel:'release'});m.initializeSource();assert.equal(m.source(),'alpha');
 m.start('check',undefined,'release');assert.equal(m.source(),'release');await m.task;
}));

test('release versions compare numeric components rather than commit identity or lexical order',async()=>{
 const {compareReleaseVersions:compare}=await import('../server/system-release.js');
 for(const [a,b,expected] of [['0.2.5','0.2.4',1],['0.2.10','0.2.9',1],['0.3.0','0.20.0',-1],['1.0.0','0.99.99',1],['0.2.5','0.2.5',0],['00.002.5','0.2.5',0],['9007199254740993.0.0','9007199254740992.0.0',1]])assert.equal(compare(a,b),expected);
 for(const value of [undefined,null,'local','0.2.5+local','v0.2.5','invalid'])assert.equal(compare(value,'0.2.4'),null);
});
test('checking a signed older release clears its candidate even for local or incomplete newer installations',()=>fixture(async m=>{
 const older='b'.repeat(40);await mkdir(m.release);await m.set({channel:'release'});
 m.verifyRelease=()=>({version:'0.2.4',commit:older});
 m.fetchImpl=async url=>new Response(url.endsWith('/latest')?JSON.stringify({tag_name:'v0.2.4',draft:false,prerelease:false}):url.endsWith('.sig')?'A'.repeat(86)+'==':JSON.stringify({schema:1}));
 for(const state of [{localChanges:false},{localChanges:true},{localChanges:false,updatePhase:'modules-pending'}]){
  await writeFile(join(m.release,'system-release.json'),JSON.stringify({version:'0.2.5',commit,...state}));
  await m.check();assert.equal(m.snapshot().state,'current');assert.equal(m.read().candidate,null);assert.throws(()=>m.start('update','0.2.4'),/first/);
 }
 for(const [state,expected] of [[{localChanges:false},'current'],[{localChanges:true},'available'],[{localChanges:false,updatePhase:'modules-pending'},'available']]){
  await writeFile(join(m.release,'system-release.json'),JSON.stringify({version:'0.2.4',commit:older,...state}));await m.check();assert.equal(m.snapshot().state,expected);
 }
}));
test('cached older release cannot offer or start a downgrade; newer releases and nightly checks remain eligible',()=>fixture(async m=>{
 await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({version:'0.2.5',commit,localChanges:false}));await m.set({channel:'release'});
 const older={version:'0.2.4',commit:'b'.repeat(40),channel:'release'};await m.set({state:'available',candidate:older});
 assert.equal(m.snapshot().state,'current');assert.equal(m.snapshot().candidate,null);assert.throws(()=>m.start('update',older.version),/first/);
 await m.set({candidate:{...older,version:'0.2.6'}});assert.equal(m.snapshot().state,'available');
 await m.set({channel:'alpha',candidate:{version:older.commit,commit:older.commit,channel:'alpha'}});assert.equal(m.snapshot().state,'available');
}));
test('ready archive preparation rejects a downgrade before any download even if installation changed after checking',()=>fixture(async m=>{
 const {releasePlatform}=await import('../server/ready-release.js');await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({version:'0.2.5',commit,localChanges:false}));
 await m.set({candidate:{channel:'release',index:Buffer.from('{}').toString('base64'),signature:'fixture'}});
 m.verifyRelease=()=>({version:'0.2.4',commit,platform:releasePlatform()});m.fetchImpl=()=>assert.fail('A downgrade must not download an archive.');
 await assert.rejects(m.prepareReadyUpdate(join(m.state,'unused'),commit),/downgrade/);
}));


test('unchanged final activation still checks readiness without advertising a second restart',async()=>{
 const {runSystemUpdate}=await import('../server/system-update-job.js');
 for(const fail of [false,true])await fixture(async m=>{
  const work=join(m.state,'system-work-reuse'),backup=join(m.state,'backup');await mkdir(join(work,'source'),{recursive:true});await mkdir(backup);await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false}));await writeFile(join(work,'job.json'),JSON.stringify({commit}));await m.set({state:'installing',work});const events=[];let phase;
  await runSystemUpdate({work,release:m.release,prepare:false,healthTimeoutMs:0,execute:async(command,args,options)=>{if(args.includes('capture')){events.push('capture');assert.equal(phase,'core');assert.ok(args.includes(commit));}if(command==='sh'){phase=options.env.FREEDOMGATE_INSTALL_PHASE;events.push(phase);assert.equal(!!options.env.FREEDOMGATE_ACTIVATION_PROOF,phase==='full');}if(args.includes('restore'))events.push('restore');return {stdout:args.includes('snapshot')?backup:phase==='full'?'FG_UPDATE_RESTART skipped\n':'output',stderr:''};},healthAddress:()=> 'http://127.0.0.1',healthFetch:async url=>{if(url.endsWith('/api/health')){events.push('health');if(phase==='full')assert.equal(m.snapshot().state,'installing');return Response.json({ready:!(phase==='full'&&fail)});}return Response.json({setupRequired:false});}});
  assert.deepEqual(events,fail?['core','health','capture','full','health','restore']:['core','health','capture','full','health']);assert.equal(m.snapshot().state,fail?'error':'updated');
 });
});
test('failed activation proof capture falls back to normal final installation',()=>fixture(async m=>{
 const {runSystemUpdate}=await import('../server/system-update-job.js');const work=join(m.state,'system-work-proof-failure'),backup=join(m.state,'backup');await mkdir(join(work,'source'),{recursive:true});await mkdir(backup);await mkdir(m.release);await writeFile(join(m.release,'system-release.json'),JSON.stringify({commit,localChanges:false}));await writeFile(join(work,'job.json'),JSON.stringify({commit}));await m.set({state:'installing',work});const phases=[];
 await runSystemUpdate({work,release:m.release,prepare:false,execute:async(command,args,options)=>{if(args.includes('capture'))throw Error('Fixture unsupported proof');if(command==='sh'){phases.push(options.env.FREEDOMGATE_INSTALL_PHASE);assert.equal(options.env.FREEDOMGATE_ACTIVATION_PROOF,'');}return {stdout:args.includes('snapshot')?backup:'output',stderr:''};},healthAddress:()=> 'http://127.0.0.1',healthFetch:async url=>Response.json(url.endsWith('/api/health')?{ready:true}:{setupRequired:false})});assert.deepEqual(phases,['core','full']);assert.equal(m.snapshot().state,'updated');
}));
