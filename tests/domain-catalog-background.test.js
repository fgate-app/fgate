import {applyDnsSettings} from '../server/dns-apply.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {Auth} from '../server/auth.js';
import {restoreStartup,runtimeStartupStages} from '../server/startup.js';
import {refreshDomainRouting} from '../server/domain-catalog-routing.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {writeCatalogDatabase} from '../server/domain-catalog-db.js';
import {onDomainCatalogReady,prepareDomainCatalog,useBackgroundDomainCatalog,restoreDomainListSnapshot,domainListsStatus,domainCatalogPreparation,searchDomainPresets} from '../server/domain-lists.js';
import {hydrateSavedRoutePresets,routePresetPreparation} from '../server/route-presets.js';
import {applyRoutesIfReady} from '../server/route-runtime.js';
const snapshot={version:5,repository:'fixture',ref:'fixture',updatedAt:'2026-12-12T00:00:00Z',presets:[{id:'video',label:'Video'}],lists:{video:['youtube.com','googlevideo.com']}};
test('delayed search building does not block saved routing or HTTP; missing snapshots fail closed',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-catalog-background-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const store=new Store(':memory:');let release,settled=false,server,pending;
 try{
  restoreDomainListSnapshot(Buffer.from(JSON.stringify(snapshot)));useBackgroundDomainCatalog();
  pending=prepareDomainCatalog({build:async(source,dest,key)=>{await new Promise(resolve=>{release=resolve;});writeCatalogDatabase(dest,snapshot,key);}}).then(()=>{settled=true;});
  const direct=store.profiles().find(p=>p.engine==='direct'),row=store.addRouteGroup({name:'Saved block',entries:['blocked.example'],routeId:'block'});
  const refs=hydrateSavedRoutePresets([{domain_presets:JSON.stringify([{id:'video'}])}],snapshot)[0].domain_presets;
  store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=?').run(refs,row.id);
  const saved=store.routeGroups()[0];assert.ok(saved.entries.includes('youtube.com'));assert.equal(saved.routeId,'block');assert.equal(domainListsStatus().preparation.state,'preparing');assert.equal(settled,false);
  let calls=0;const supervisor={status:()=>({state:'running'}),setRoutes(){calls++;},reapply:async()=>({ok:true})};await applyRoutesIfReady(store,supervisor);assert.equal(calls,1);let ready=false;const filter={restore:async()=>({ok:true}),status:()=>({state:'running'})};await restoreStartup(runtimeStartupStages({store,supervisor:{...supervisor,restore:async()=>({ok:true})},filter,accessPoints:{restore:async()=>{}},networkEnabled:false,applyRoutes:applyRoutesIfReady,filterPolicy:{change:async()=>{assert.equal(store.routeGroups()[0].routeId,'block');}}}),{log:()=>{},retryDelays:[],onReady:()=>{ready=true;}});assert.equal(ready,true);assert.equal(calls,3);assert.equal(settled,false);
  server=createServer(store);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));assert.equal((await fetch('http://127.0.0.1:'+server.address().port+'/api/health')).status,200);assert.equal(settled,false);
  store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=?').run('[{"id":"video"}]',row.id);assert.equal(routePresetPreparation(store).state,'blocked');await assert.rejects(applyRoutesIfReady(store,supervisor),/Saved domain preset/);assert.equal(calls,3);await assert.rejects(applyDnsSettings(store,{supervisor:{status:()=>({state:'running'}),apply:async()=>{assert.fail('Incomplete routing must never start the engine');}}}),/Saved domain preset/);
  store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=?').run(refs,row.id);release();await pending;assert.equal(domainCatalogPreparation().state,'ready');assert.equal(searchDomainPresets('youtube')[0].id,'video');store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=?').run('[{"id":"video"}]',row.id);await assert.rejects(refreshDomainRouting(store,async()=>{throw Error('Fixture apply failure');}),/Fixture apply failure/);assert.equal(routePresetPreparation(store).state,'blocked');await refreshDomainRouting(store,async()=>{assert.equal(routePresetPreparation(store).state,'ready');});assert.equal(store.routeGroups()[0].routeId,'block');assert.ok(direct);
 }finally{release?.();await pending?.catch(()=>{});if(server){await new Promise(resolve=>server.close(resolve));await server.cleanup;}useBackgroundDomainCatalog(false);store.close();if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(dir,{recursive:true,force:true});}
});
test('restored compact references hydrate selected lists and cannot silently become empty',()=>{
 const rows=[{domain_presets:'[{"id":"video"}]'}];assert.throws(()=>hydrateSavedRoutePresets(rows,null),/unavailable/);const result=hydrateSavedRoutePresets(rows,snapshot);assert.deepEqual(JSON.parse(result[0].domain_presets)[0].entries,snapshot.lists.video);assert.equal(rows[0].domain_presets,'[{"id":"video"}]');
});

test('a catalog replaced during indexing cannot publish old search data',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-catalog-race-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;let release,first,second;
 try{
  useBackgroundDomainCatalog(true);restoreDomainListSnapshot(Buffer.from(JSON.stringify(snapshot)));
  first=prepareDomainCatalog({build:async(source,dest,key)=>{await new Promise(resolve=>{release=resolve;});writeCatalogDatabase(dest,snapshot,key);}});const rejected=assert.rejects(first,/changed while indexing/);
  const newer={...snapshot,ref:'newer',lists:{video:['latest.example']}};restoreDomainListSnapshot(Buffer.from(JSON.stringify(newer)));second=prepareDomainCatalog();release();await rejected;await second;assert.equal(domainListsStatus().ref,'newer');assert.equal(searchDomainPresets('latest')[0].match,'latest.example');assert.deepEqual(searchDomainPresets('youtube'),[]);
 }finally{release?.();await Promise.allSettled([first,second].filter(Boolean));useBackgroundDomainCatalog(false);if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(dir,{recursive:true,force:true});}
});

test('portable restore hydrates selected rules before a delayed search is ready',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-catalog-restore-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;const store=new Store(':memory:');let release,pending;
 try{
  await new Auth(store.db).create({username:'admin',password:'Catalog restore fixture password'},true);restoreDomainListSnapshot(Buffer.from(JSON.stringify(snapshot)));useBackgroundDomainCatalog(true);
  pending=prepareDomainCatalog({build:async(source,dest,key)=>{await new Promise(resolve=>{release=resolve;});writeCatalogDatabase(dest,snapshot,key);}});pending.catch(()=>{});
  const rule=store.addRouteGroup({name:'Restore block',routeId:'block',entries:['manual.example']});store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=?').run(hydrateSavedRoutePresets([{domain_presets:'[{"id":"video"}]'}],snapshot)[0].domain_presets,rule.id);
  const backups=new ConfigurationBackups(store,{stateDir:dir,present:value=>value}),saved=backups.validate(backups.capture());assert.equal(JSON.parse(saved.tables.route_groups[0].domain_presets)[0].entries,undefined);
  backups.apply(saved);assert.equal(domainCatalogPreparation().state,'preparing');assert.ok(store.routeGroups()[0].entries.includes('youtube.com'));assert.equal(store.routeGroups()[0].routeId,'block');assert.equal(routePresetPreparation(store).state,'ready');
 }finally{release?.();await pending?.catch(()=>{});useBackgroundDomainCatalog(false);store.close();if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(dir,{recursive:true,force:true});}
});

test('prepared notifications support recovery and unsubscribe without retaining a runtime',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-catalog-notify-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;let count=0;const unsubscribe=onDomainCatalogReady(()=>{count++;});
 try{useBackgroundDomainCatalog(true);restoreDomainListSnapshot(Buffer.from(JSON.stringify(snapshot)));await prepareDomainCatalog();await Promise.resolve();assert.equal(count,1);unsubscribe();restoreDomainListSnapshot(Buffer.from(JSON.stringify({...snapshot,ref:'later'})));await prepareDomainCatalog();await Promise.resolve();assert.equal(count,1);}
 finally{unsubscribe();useBackgroundDomainCatalog(false);if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(dir,{recursive:true,force:true});}
});
