import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createUpdateStateWriter} from '../server/system-update-state.js';
import {finishUpdateRuntime} from '../server/system-update-cleanup.js';

test('concurrent phase and download changes preserve every field without temporary-file races',async()=>{
 const root=await mkdtemp(join(tmpdir(),'fg-update-state-')),file=join(root,'system.json');
 try{
  await writeFile(file,JSON.stringify({work:'job',counter:0}));const update=createUpdateStateWriter(file,{work:'job'});
  await Promise.all(Array.from({length:50},(_,i)=>update(asyncRow=>({counter:asyncRow.counter+1,['field'+i]:i}))));
  const row=JSON.parse(await readFile(file));assert.equal(row.counter,50);assert.equal(row.field0,0);assert.equal(row.field49,49);
  await update({state:'updated',work:null});await update({state:'installing',counter:51});assert.equal(JSON.parse(await readFile(file)).state,'updated');
  assert.deepEqual(await readdir(root),['system.json']);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('a rejected state change does not block later writes or mutate a different job',async()=>{
 const root=await mkdtemp(join(tmpdir(),'fg-update-state-')),file=join(root,'system.json');
 try{
  await writeFile(file,JSON.stringify({work:'job'}));const update=createUpdateStateWriter(file,{work:'job'});
  await assert.rejects(update(()=>{throw Error('Test failure');}));await update({progress:45});assert.equal(JSON.parse(await readFile(file)).progress,45);
  await writeFile(file,JSON.stringify({work:'other',progress:90}));await update({progress:12});assert.equal(JSON.parse(await readFile(file)).progress,90);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('cleanup reaps the validated legacy process even when state is absent or corrupt',async()=>{
 for(const read of [async()=>{throw Error('Missing state');},async()=>'{']){
  const events=[];
  await assert.rejects(finishUpdateRuntime({root:'/prepared-runtime',metadata:{work:'/job'},read,stopLegacy:async()=>events.push('stop'),remove:async()=>events.push('remove')}));
  assert.deepEqual(events,['stop','remove']);
 }
});
test('cleanup preserves its evidence when validated legacy termination fails',async()=>{
 let removed=false;
 await assert.rejects(finishUpdateRuntime({root:'/prepared-runtime',metadata:{work:'/job'},read:async()=>JSON.stringify({work:'different',state:'updated'}),stopLegacy:async()=>{throw Error('Termination failed');},remove:async()=>{removed=true;}}),/Termination/);
 assert.equal(removed,false);
});

import {systemUpdatePatch} from '../server/system-update-progress.js';
test('phase progress never goes backwards and combined module updates keep phase fields',()=>{
 const patch={stage:'web',progress:57,module:{id:'geph',stage:'building',progress:20}};
 const row={phase:'modules',progress:80,stage:'cache',components:{tor:{stage:'reuse',progress:100}}};
 const next=systemUpdatePatch(row,patch);assert.equal(next.progress,80);assert.equal(next.stage,'web');assert.equal(next.components.geph.stage,'building');assert.equal(next.components.tor.stage,'reuse');assert.equal(next.download,null);assert.ok(patch.module);
 assert.equal(systemUpdatePatch({phase:'core',progress:8},{progress:98}).progress,43);
 assert.equal(systemUpdatePatch({phase:'modules',progress:45},{progress:98}).progress,98);
});


test('cleanup removes only the workspace owned by its prepared runtime, including missing state',async()=>{
 for(const missing of [false,true]){
  const root='/opt/freedomgate/module-updates/updater-abc',work='/opt/freedomgate/module-updates/system-work-abc',removed=[];
  const action=finishUpdateRuntime({root,metadata:{work},read:async()=>{if(missing)throw Error('Missing');return JSON.stringify({work:null,state:'updated'});},stopLegacy:async()=>{},remove:async path=>removed.push(path)});
  if(missing)await assert.rejects(action);else await action;
  assert.deepEqual(removed,[work,root]);
 }
});
test('cleanup never removes a foreign workspace and preserves evidence on workspace removal failure',async()=>{
 const root='/opt/freedomgate/module-updates/updater-abc',foreign='/opt/freedomgate/module-updates/system-work-def',removed=[];
 await finishUpdateRuntime({root,metadata:{work:foreign},read:async()=>JSON.stringify({work:null,state:'updated'}),stopLegacy:async()=>{},remove:async path=>removed.push(path)});
 assert.deepEqual(removed,[root]);
 const work='/opt/freedomgate/module-updates/system-work-abc',attempts=[];
 await assert.rejects(finishUpdateRuntime({root,metadata:{work},read:async()=>JSON.stringify({work:null,state:'error'}),stopLegacy:async()=>{},remove:async path=>{attempts.push(path);throw Error('Fixture failure');}}));assert.deepEqual(attempts,[work]);
});
