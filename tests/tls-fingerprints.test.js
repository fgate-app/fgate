import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compareTlsFingerprints,probeTlsFingerprint,fingerprintSupport,fingerprintConfig,FingerprintActions} from '../server/tls-fingerprints.js';
import {exportDiagnosticReport} from '../shared/diagnostic-report.js';
import {diagnoseDomains} from '../server/domain-diagnostics.js';
const snapshot=(security='tls',fp='safari')=>({profile:{id:'fixture'},config:{engine:'xray',config:JSON.stringify({outbounds:[{protocol:'vless',settings:{vnext:[{address:'proxy.example',port:443,users:[{id:'00000000-0000-4000-8000-000000000001',encryption:'none'}]}]},streamSettings:{network:'tcp',security,[security==='tls'?'tlsSettings':'realitySettings']:{serverName:'proxy.example',fingerprint:fp,...(security==='tls'?{pinnedPeerCertSha256:'aa'.repeat(32)}:{publicKey:'PUBLIC_KEY',shortId:'00',spiderX:'/kept'})}}}]})}});
const version=async()=>({state:'ok',version:'26.10.31'});
test('isolated fingerprint changes preserve authentication, TLS pins and REALITY fields',()=>{
 for(const security of ['tls','reality']){
  const row=snapshot(security),before=JSON.parse(row.config.config),after=JSON.parse(fingerprintConfig(row,'firefox').config),key=security==='tls'?'tlsSettings':'realitySettings';
  const expected=structuredClone(before);expected.outbounds[0].streamSettings[key].fingerprint='firefox';assert.deepEqual(after,expected);
 }
 assert.equal(fingerprintSupport({config:{engine:'outline'}}),'unsupported-fingerprint-engine');
 const bad=snapshot();const cfg=JSON.parse(bad.config.config);cfg.outbounds[0].streamSettings.network='ws';bad.config.config=JSON.stringify(cfg);assert.equal(fingerprintSupport(bad),'unsupported-fingerprint-transport');
});
test('only repeated improvements between failed original controls are recommended; no duplicate Chrome variant',async()=>{
 const calls=[],events=[],row=snapshot('tls','chrome');
 const result=await compareTlsFingerprints({snapshot:row,binary:'fixture',version,onProgress:value=>events.push(value),probe:async({value,wrapEndpoint})=>{calls.push(value);assert.equal(wrapEndpoint,undefined);return {state:value==='firefox'?'ok':'failed'};}});
 assert.deepEqual(calls,['chrome','chrome','firefox','firefox','chrome','chrome']);assert.deepEqual(result.recommendations,['firefox']);assert.equal(result.engine.version,'26.10.31');assert.ok(events.some(e=>e.results.some(r=>r.id==='firefox' && r.state==='running')));
 assert.deepEqual(result.results.flatMap(r=>r.attempts.map(a=>a.order)),[1,2,3,4,5,6]);
 const working=await compareTlsFingerprints({snapshot:row,version,probe:async()=>({state:'ok'})});assert.deepEqual(working.recommendations,[]);assert.equal(working.results.find(r=>r.id==='firefox').reason,'baseline-working');
});
test('configuration changes, partial success, cancellation and time budgets cannot create recommendations',async()=>{
 let current=true;
 const changed=await compareTlsFingerprints({snapshot:snapshot(),version,isCurrent:()=>current,probe:async()=>{current=false;return {state:'ok'};}});assert.equal(changed.reason,'configuration-changed');assert.deepEqual(changed.recommendations,[]);
 let counter=0;const partial=await compareTlsFingerprints({snapshot:snapshot(),version,probe:async({value})=>({state:value==='chrome' && counter++%2===0?'ok':'failed'})});assert.deepEqual(partial.recommendations,[]);
 await assert.rejects(compareTlsFingerprints({snapshot:snapshot(),version,signal:AbortSignal.abort(),probe:()=>assert.fail('cancelled')}),/cancelled/);
 const expired=await compareTlsFingerprints({snapshot:snapshot(),version,budgetMs:5,probe:async({signal})=>{await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));throw Error();}});assert.equal(expired.reason,'budget-exhausted');assert.deepEqual(expired.recommendations,[]);
});
test('wrapped proxies never fall back to a direct client and keep the exact wrapper',async()=>{
 const unavailable=await compareTlsFingerprints({snapshot:snapshot(),version,wrapped:true,probe:()=>assert.fail('No direct fallback')});assert.equal(unavailable.reason,'fingerprint-wrapper-unavailable');
 const wrap={port:12345,username:'private',password:'secret',remoteDns:true};let calls=0;
 await compareTlsFingerprints({snapshot:snapshot(),version,wrapped:true,wrapEndpoint:wrap,probe:async options=>{calls++;assert.equal(options.wrapEndpoint,wrap);return {state:'failed'};}});assert.equal(calls,8);
});
test('temporary clients and files are cleaned on success, bad response and cancellation',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'fg-fingerprint-test-'));let rolled=0,stopped=0,configs=[];
 const create=()=>({prepare:async rows=>{configs.push(rows[0]);return {bridges:{[rows[0].profile_id]:{port:1234}},rollback:async()=>{rolled++;}};},stop:async()=>{stopped++;}});
 try{
  for(const [status,state] of [[204,'ok'],[302,'failed']]){const result=await probeTlsFingerprint({snapshot:snapshot(),value:'chrome',workDir:folder,create,request:async()=>({state:'ok',httpStatus:status})});assert.equal(result.state,state);assert.deepEqual(await readdir(folder),[]);}
  const controller=new AbortController();await assert.rejects(probeTlsFingerprint({snapshot:snapshot(),value:'chrome',workDir:folder,create,signal:controller.signal,request:async()=>{controller.abort();throw Error();}}),/cancelled/);
  assert.equal(rolled,3);assert.equal(stopped,3);assert.deepEqual(await readdir(folder),[]);assert.ok(configs.every(r=>r.profile_id!=='fixture'));
 }finally{await rm(folder,{recursive:true,force:true});}
});
test('explicit apply and undo are gateway-bound, stale-safe, bounded and absent from JSON export',async()=>{
 let key='initial',fp='safari';const actions=new FingerprintActions(),token=actions.remember('fixture',snapshot(),key,['firefox']);const options={key:()=>key,write:async value=>{fp=value;key=String(value);}};
 await assert.rejects(actions.change('other',token,'firefox',options),/stale/);await assert.rejects(actions.change('fixture',token,'chrome',options),/confirmed/);
 assert.deepEqual(await actions.change('fixture',token,'firefox',options),{ok:true,applied:true});assert.equal(fp,'firefox');
 assert.deepEqual(await actions.change('fixture',token,'restore',options),{ok:true,applied:false});assert.equal(fp,'safari');
 key='changed';await assert.rejects(actions.change('fixture',token,'firefox',options),/stale/);
 const exported=exportDiagnosticReport({tlsFingerprints:{actionId:token,recommendations:['firefox']}});assert.equal(exported.tlsFingerprints.actionId,undefined);
});
test('fingerprint comparison is explicit and runs only after a failed proxy request',async()=>{
 for(const [enabled,state,count] of [[false,'failed',0],[true,'ok',0],[true,'unavailable',0],[true,'failed',1]]){
  let calls=0;const report=await diagnoseDomains({domains:['example.com'],profile:{engine:'xray'},checks:{tlsFingerprints:enabled},services:{identity:async()=>({}),prepare:async()=>{},gateway:async()=>({attempts:[{outcome:state}],path:{}}),tlsFingerprints:async({onProgress})=>{calls++;const r={state:'completed',outcome:'failed',results:[{id:'original-before',label:'Original TLS fingerprint',state:'failed'}]};onProgress(r);return r;}}});
  assert.equal(calls,count);if(count)assert.ok(report.progress.steps.some(s=>s.kind==='tls-fingerprint'));
 }
});


test('implicit Chrome is deduplicated and unknown security options are never stripped for comparison',async()=>{
 const row=snapshot('tls',undefined);const cfg=JSON.parse(row.config.config);delete cfg.outbounds[0].streamSettings.tlsSettings.fingerprint;row.config.config=JSON.stringify(cfg);
 const calls=[];await compareTlsFingerprints({snapshot:row,version,probe:async({value})=>{calls.push(value);return {state:'failed'};}});assert.deepEqual(calls,[undefined,undefined,'firefox','firefox',undefined,undefined]);
 cfg.outbounds[0].streamSettings.tlsSettings.echConfigList='preserve-me';row.config.config=JSON.stringify(cfg);assert.equal(fingerprintSupport(row),'unsupported-fingerprint-settings');
 const result=await compareTlsFingerprints({snapshot:row,version,probe:()=>assert.fail('Must not discard ECH')});assert.equal(result.reason,'unsupported-fingerprint-settings');
});

test('a chosen fingerprint remains part of the portable configuration and does not export action records',async()=>{
 const {Store}=await import('../server/store.js'),{Auth}=await import('../server/auth.js'),{ConfigurationBackups}=await import('../server/configuration-backup.js');
 const folder=await mkdtemp(join(tmpdir(),'fg-fingerprint-backup-')),source=new Store(':memory:'),target=new Store(':memory:');
 try{
  await new Auth(source.db).create({username:'admin',password:'Portable fingerprint fixture 12345'},true);new Auth(target.db);
  const row=source.importProfile({value:snapshot().config.config});const updated=fingerprintConfig(source.profileSnapshot(row.id),'firefox');source.db.prepare('UPDATE profile_configs SET config=? WHERE profile_id=?').run(updated.config,row.id);
  const backup=new ConfigurationBackups(source,{stateDir:folder}),restore=new ConfigurationBackups(target,{stateDir:folder});restore.apply(restore.validate(backup.capture()));
  const config=JSON.parse(target.profileSnapshot(row.id).config.config),settings=config.outbounds[0].streamSettings.tlsSettings;
  assert.equal(settings.fingerprint,'firefox');assert.equal(settings.pinnedPeerCertSha256,'aa'.repeat(32));assert.equal(settings.serverName,'proxy.example');
 }finally{source.close();target.close();await rm(folder,{recursive:true,force:true});}
});

test('runtime context rejects a stale native client and preserves the wrapper generation',async()=>{
 const {MihomoSupervisor}=await import('../server/mihomo.js'),{xrayClientKey}=await import('../server/xray.js'),{normalizeXrayProfile}=await import('../server/xray-profile.js'),{gatewayFingerprint}=await import('../server/gateway-location.js');
 const row=snapshot(),profiles=[{id:'fixture',engine:'xray',enabled:true,gatewayId:'outer'},{id:'outer',engine:'direct',enabled:true}],configs=[{...row.config,profile_id:'fixture'}],wrap={port:12345,username:'user',password:'private'},wrapped={...wrap,key:gatewayFingerprint(profiles,configs,'outer'),remoteDns:false};
 const entry={process:{pid:12345},address:'203.0.113.1',hash:xrayClientKey(normalizeXrayProfile(row.config.config),wrapped)},supervisor=Object.create(MihomoSupervisor.prototype);
 Object.assign(supervisor,{state:'running',_routes:{profiles,configs},xray:{entries:new Map([['fixture',entry]]),binary:'fixture'},wrapperEndpoints:new Map([['outer',wrap]])});
 const context=supervisor.diagnosticFingerprintContext('fixture');assert.ok(context.isCurrent());assert.ok(context.matchesConfig(row.config.config));assert.deepEqual(context.wrapEndpoint,wrapped);
 entry.process={pid:12346};assert.equal(context.isCurrent(),false);
 configs[0].config=fingerprintConfig(row,'firefox').config;assert.equal(supervisor.diagnosticFingerprintContext('fixture'),null);
});
