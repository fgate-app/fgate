import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeXrayProfile} from '../server/xray-profile.js';
import {tlsRecordMask} from '../shared/xray-tls-records.js';
import {compareTlsRecords,recordConfig,RecordActions} from '../server/tls-records.js';
import {fingerprintSupport} from '../server/tls-fingerprints.js';
import {gatewayEditor} from '../server/gateway-editor.js';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const root=()=>({outbounds:[{protocol:'vless',settings:{vnext:[{address:'proxy.example',port:443,users:[{id:'00000000-0000-4000-8000-000000000001',encryption:'none'}]}]},streamSettings:{network:'tcp',security:'tls',tlsSettings:{serverName:'proxy.example',fingerprint:'safari',pinnedPeerCertSha256:'aa'.repeat(32)}}}]});
const snapshot=()=>({profile:{id:'fixture'},config:{engine:'xray',config:JSON.stringify(root())}});
const version=async()=>({state:'ok',version:'26.11.9'});
test('only the bounded native two-record profile survives normalization; other masks fail explicitly',()=>{
 const raw=root();raw.outbounds[0].streamSettings.finalmask=tlsRecordMask();assert.deepEqual(normalizeXrayProfile(raw),raw);
 for(const mutate of [s=>s.tlsSettings.minVersion='1.3',s=>s.finalmask.tcp[0].settings.length=0,s=>s.finalmask.tcp[0].settings.length=101,s=>s.finalmask.tcp[0].settings.delay=500,s=>s.finalmask.tcp[0].settings.maxSplit=3,s=>s.finalmask.tcp[0].settings.interval=1,s=>s.finalmask.tcp[0].settings.packets='1',s=>s.finalmask.udp=[],s=>s.finalmask.tcp.push(s.finalmask.tcp[0]),s=>s.finalmask.tcp[0].type='header-custom',s=>s.finalMask=s.finalmask,s=>s.network='ws',s=>s.security='reality']){
  const value=structuredClone(raw);mutate(value.outbounds[0].streamSettings);assert.throws(()=>normalizeXrayProfile(value),/TLS record|finalmask/);
 }
 assert.equal(normalizeXrayProfile(root()).outbounds[0].streamSettings.finalmask,undefined);
});
test('record splitting changes only the native mask, not the fingerprint or security settings',()=>{
 const row=snapshot(),changed=JSON.parse(recordConfig(row,'two-records').config),expected=root();expected.outbounds[0].streamSettings.finalmask=tlsRecordMask();assert.deepEqual(changed,expected);
 const restored=recordConfig({...row,config:{...row.config,config:JSON.stringify(changed)}},undefined);assert.deepEqual(JSON.parse(restored.config),root());assert.equal(fingerprintSupport({...row,config:{...row.config,config:JSON.stringify(changed)}}),'fingerprint-combination-unsupported');
});
test('repeated comparison keeps wrapper and TLS fingerprint fixed, recommends only verified improvements',async()=>{
 const calls=[],wrap={port:12345,username:'private',password:'private'},result=await compareTlsRecords({snapshot:snapshot(),version,wrapped:true,wrapEndpoint:wrap,probe:async({value,wrapEndpoint,snapshot:row})=>{assert.equal(wrapEndpoint,wrap);assert.equal(JSON.parse(row.config.config).outbounds[0].streamSettings.tlsSettings.fingerprint,'safari');calls.push(value);return {state:value?'ok':'failed'};}});
 assert.deepEqual(calls,[undefined,undefined,'two-records','two-records',undefined,undefined]);assert.deepEqual(result.recommendations,['two-records']);assert.equal(result.limits.maxRequests,6);
 const missing=await compareTlsRecords({snapshot:snapshot(),version,wrapped:true,probe:()=>assert.fail('No direct fallback')});assert.equal(missing.reason,'fingerprint-wrapper-unavailable');
 const old=await compareTlsRecords({snapshot:snapshot(),version:async()=>({state:'ok',version:'1.8.24'}),probe:()=>assert.fail('No silent downgrade')});assert.equal(old.reason,'record-runtime-unsupported');
});
test('record setting survives portable restore, reports an enabled profile and can be reverted',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-record-backup-')),store=new Store(':memory:'),target=new Store(':memory:');
 try{
  await new Auth(store.db).create({username:'admin',password:'Record backup fixture 12345'},true);new Auth(target.db);
  const profile=store.importProfile({value:recordConfig(snapshot(),'two-records').config}),before=store.profileSnapshot(profile.id);assert.equal(gatewayEditor(before).tlsRecordSplit,true);
  const backup=new ConfigurationBackups(store,{stateDir:dir}),restore=new ConfigurationBackups(target,{stateDir:dir});restore.apply(restore.validate(backup.capture()));assert.deepEqual(JSON.parse(target.profileSnapshot(profile.id).config.config),JSON.parse(before.config.config));
  const enabled=await compareTlsRecords({snapshot:before,version,probe:()=>assert.fail('Already enabled')});assert.equal(enabled.reason,'record-already-enabled');
  let key='initial',value;const actions=new RecordActions(),token=actions.remember(profile.id,snapshot(),key,['two-records']),options={key:()=>key,write:async next=>{value=next;key=String(next);}};
  await actions.change(profile.id,token,'two-records',options);assert.equal(value,'two-records');await actions.change(profile.id,token,'restore',options);assert.equal(value,undefined);
 }finally{store.close();target.close();rmSync(dir,{recursive:true,force:true});}
});
