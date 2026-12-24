import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {legacyVlessSettings,xrayRuntimeConfig,flatXraySettings} from '../server/xray-config-format.js';
import {normalizeXrayProfile} from '../server/xray-profile.js';
import {ModuleUpdates} from '../server/module-updates.js';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {gatewayEditor} from '../server/gateway-editor.js';
import {ConfigurationBackups,generateBackupSecret,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
const user={id:'c761077e-69c6-4f67-a18f-f94cc4b22426',encryption:'none',flow:'xtls-rprx-vision'};
const legacy={outbounds:[{protocol:'vless',settings:{vnext:[{address:'example.com',port:443,users:[user]}]},streamSettings:{network:'tcp',security:'tls',tlsSettings:{serverName:'example.com',fingerprint:'chrome'}}}]};
const flat={...structuredClone(legacy),outbounds:[{...structuredClone(legacy.outbounds[0]),settings:{address:'example.com',port:443,...user}}]};
test('old and flat VLESS import to the same stable editor model; ambiguous or unsupported data is rejected',()=>{
 assert.deepEqual(normalizeXrayProfile(flat),normalizeXrayProfile(legacy));
 for(const settings of [{...flat.outbounds[0].settings,vnext:legacy.outbounds[0].settings.vnext},{...flat.outbounds[0].settings,multiplex:{maxInnerConns:1}},{vnext:[...legacy.outbounds[0].settings.vnext,...legacy.outbounds[0].settings.vnext]}])assert.throws(()=>normalizeXrayProfile({outbounds:[{...legacy.outbounds[0],settings}]}));
 assert.deepEqual(legacyVlessSettings(flat.outbounds[0].settings),legacy.outbounds[0].settings);
});
test('runtime adapter preserves credentials, security, transports, routing and SOCKS wrapping in both directions without mutations',()=>{
 const config=structuredClone(legacy);config.outbounds.push({tag:'wrapper',protocol:'socks',settings:{servers:[{address:'127.0.0.1',port:32123,users:[{user:'fixture',pass:'fixture-secret'}]}]}});config.routing={rules:[{type:'field',outboundTag:'wrapper'}]};const before=structuredClone(config);
 const newConfig=xrayRuntimeConfig(config,'26.12.22');assert.deepEqual(newConfig.outbounds[0],flat.outbounds[0]);assert.deepEqual(newConfig.outbounds[1].settings,{address:'127.0.0.1',port:32123,user:'fixture',pass:'fixture-secret'});
 assert.deepEqual(xrayRuntimeConfig(newConfig,'26.11.9'),config);assert.deepEqual(config,before);assert.deepEqual(xrayRuntimeConfig(newConfig,'27.1.1'),newConfig);
 for(const version of [null,'unknown','26.12.21','25.1.1'])assert.equal(flatXraySettings(version),false);for(const version of ['v26.12.22','26.12.23','27.1.1'])assert.equal(flatXraySettings(version),true);
 assert.throws(()=>xrayRuntimeConfig({outbounds:[{protocol:'socks',settings:{servers:[{address:'a',port:1},{address:'b',port:2}]}}]},'26.12.22'));
});
test('runtime conversion rejects mixed schemas, malformed lists and endpoint overrides without mutating input',()=>{
 for(const [protocol,nested,account] of [['vless','vnext',user],['socks','servers',{user:'fixture',pass:'fixture-secret'}]]){
  const peer={address:'example.com',port:443,users:[account]};
  const malformed=[null,[],{[nested]:{0:peer,length:1}},{[nested]:[null]},{[nested]:[peer],email:'misplaced'},
   {[nested]:[{...peer,users:{0:account,length:1}}]},{[nested]:[{...peer,users:[null]}]},
   {[nested]:[{...peer,users:[{...account,address:'override.example',port:8443}]}]},
   {[nested]:[{...peer,unsupported:true}]},{address:'example.com',port:443,...account,unsupported:true}];
  if(protocol==='vless')for(const advanced of ['multiplex','reverse','seed','testpre','testseed'])malformed.push({[nested]:[{...peer,users:[{...account,[advanced]:{}}]}]});
  for(const settings of malformed)for(const version of ['26.11.9','26.12.22']){
   const input={outbounds:[{protocol,settings}]},before=structuredClone(input);
   assert.throws(()=>xrayRuntimeConfig(input,version),undefined,`${protocol} ${version} ${JSON.stringify(settings)}`);
   assert.deepEqual(input,before);
   if(protocol==='vless')assert.throws(()=>normalizeXrayProfile(input));
  }
 }
});
test('runtime conversion preserves account metadata and unauthenticated SOCKS in both directions',()=>{
 for(const [protocol,nested,account] of [['vless','vnext',{...user,level:2,email:'synthetic@example.test'}],['socks','servers',{user:'fixture',pass:'fixture-secret',level:2,email:'synthetic@example.test'}],['socks','servers',null]]){
  const input={outbounds:[{protocol,settings:{[nested]:[{address:'example.com',port:443,...(account?{users:[account]}:{})}]}}]};
  const output=xrayRuntimeConfig(input,'26.12.22');
  assert.deepEqual(output.outbounds[0].settings,{address:'example.com',port:443,...account});
  assert.deepEqual(xrayRuntimeConfig(output,'26.11.9'),input);
 }
});
test('module update validates converted private copies for gateways and cloud ingress, preserving live files and cleaning temporary secrets',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-xray-format-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  const paths=[join(dir,'xray','gateway','config.json'),join(dir,'access-runtime','cloud','xray.json')];for(const p of paths){await mkdir(join(p,'..'),{recursive:true});await writeFile(p,JSON.stringify(legacy));}
  const validated=[];const manager=new ModuleUpdates({state:join(dir,'checks'),execute:async(cmd,args)=>{if(args[0]==='version')return {stdout:'Xray 26.12.22 (fixture)'};const p=args.at(-1);assert.ok(!paths.includes(p));validated.push(p);const value=JSON.parse(await readFile(p));assert.deepEqual(value.outbounds[0].settings,flat.outbounds[0].settings);return {stdout:''};}});
  await manager.validateConfig('xray','fixture');assert.equal(validated.length,2);for(const p of paths)assert.deepEqual(JSON.parse(await readFile(p)),legacy);assert.deepEqual(await readdir(join(dir,'checks')),[]);
  manager.execute=async(cmd,args)=>{if(args[0]==='version')return {stdout:'Xray 26.12.22'};throw Error('secret stderr');};await assert.rejects(manager.validateConfig('xray','fixture'),/rejected an existing/);assert.deepEqual(await readdir(join(dir,'checks')),[]);
 }finally{if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;await rm(dir,{recursive:true,force:true});}
});
test('flat VLESS retains editable fields and old canonical configs through encrypted portable backup',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-xray-backup-')),source=new Store(':memory:'),target=new Store(':memory:');
 try{new Auth(target.db);await new Auth(source.db).create({username:'admin',password:'synthetic backup password'},true);const p=source.importProfile({value:JSON.stringify(flat)}),editor=gatewayEditor(source.profileSnapshot(p.id));assert.equal(editor.fields.uuid,user.id);editor.fields.server='changed.example';source.updateProfile(p.id,{editor});const a=new ConfigurationBackups(source,{stateDir:join(dir,'a')}),b=new ConfigurationBackups(target,{stateDir:join(dir,'b')}),secret=generateBackupSecret();b.apply(b.validate(await decryptConfiguration(await encryptConfiguration(a.capture(),secret),secret)));assert.deepEqual(gatewayEditor(target.profileSnapshot(p.id)),gatewayEditor(source.profileSnapshot(p.id)));}finally{source.close();target.close();await rm(dir,{recursive:true,force:true});}
});
test('Xray update accepts absent runtime directories but refuses unreadable directory structures',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-xray-directory-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  const manager=new ModuleUpdates({state:join(dir,'checks'),execute:async()=>({stdout:'Xray 26.12.22'})});
  await manager.validateConfig('xray','fixture');
  for(const name of ['xray','access-runtime']){
   const path=join(dir,name);await writeFile(path,'not a runtime directory');
   await assert.rejects(manager.validateConfig('xray','fixture'),/Could not read existing Xray connection configurations/);
   assert.deepEqual(await readdir(join(dir,'checks')),[]);await rm(path);
  }
 }finally{if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;await rm(dir,{recursive:true,force:true});}
});
