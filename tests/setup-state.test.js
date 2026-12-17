import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {SetupState,setupFingerprint} from '../server/setup-state.js';
const deferred=()=>{let resolve;return {promise:new Promise(r=>{resolve=r;}),resolve:value=>resolve(value)};};
async function fixture(action,options={}){const directory=mkdtempSync(join(tmpdir(),'fg-setup-state-')),store=new Store(':memory:');let recovered=0;const state=new SetupState({store,directory,restoreRuntime:async()=>{recovered++;},verify:async()=>true,...options});try{await action({store,state,directory,recovered:()=>recovered});}finally{state.close();store.close();rmSync(directory,{recursive:true,force:true});}}
const backup=async()=>({id:'safety'});
test('setup commits once, creates a private recoverable journal and exposes no secrets in status',()=>fixture(async({state,directory,store})=>{
 let writes=0,backups=0;const prepared=state.prepare({secret:'PRIVATE',network:'test'}),run={backup:async()=>{backups++;return backup();},apply:async()=>{writes++;store.updateProfile(store.profiles()[1].id,{enabled:true});}};
 const first=await state.apply(prepared.id,run);assert.equal(first.state,'awaiting-confirmation');assert.equal(statSync(join(directory,'setup-state.json')).mode&0o777,0o600);assert.equal(JSON.stringify(state.status()).includes('PRIVATE'),false);assert.equal(JSON.stringify(state.status()).includes(first.confirmation),false);
 assert.deepEqual(await state.apply(prepared.id,run),first);assert.equal(backups,1);assert.equal(writes,1);await assert.rejects(state.confirm(first.id,'wrong'),/Invalid/);await state.confirm(first.id,first.confirmation);assert.equal(state.status().state,'completed');assert.equal(readFileSync(join(directory,'setup-state.json'),'utf8').includes('PRIVATE'),false);assert.equal((await state.confirm(first.id,first.confirmation)).state,'completed');
}));
test('changed settings and expired plans never create a backup or change runtime',()=>fixture(async({store,state})=>{
 const {id}=state.prepare({});store.updateProfile(store.profiles()[1].id,{enabled:!store.profiles()[1].enabled});let calls=0;await assert.rejects(state.apply(id,{backup:async()=>{calls++;},apply:async()=>{calls++;}}),/Settings changed/);assert.equal(calls,0);
 const next=state.prepare({});state.prepared.get(next.id).expires=0;await assert.rejects(state.apply(next.id,{backup,apply:async()=>{calls++;}}),/expired/);assert.equal(calls,0);
}));
test('failed apply restores persisted rules and enablement, preserving users and imported gateways',()=>fixture(async({store,state,recovered})=>{
 const added=store.importProfile({value:'socks5://proxy.example:1080#Imported'}),before=setupFingerprint(store),{id}=state.prepare({});
 await assert.rejects(state.apply(id,{backup,apply:async()=>{store.updateProfile(added.id,{enabled:true});store.addRouteGroup({name:'New',entries:['example.com'],routeId:added.id});throw Error('network failed');}}),/network failed/);
 assert.equal(setupFingerprint(store),before);assert.equal(recovered(),1);assert.equal(state.status().state,'rolled-back');assert.ok(store.profiles().some(row=>row.id===added.id));
}));
test('missing browser confirmation automatically rolls back and concurrent rollbacks run recovery once',()=>fixture(async({state,recovered})=>{
 const {id}=state.prepare({});await state.apply(id,{backup,apply:async()=>{}});await new Promise(r=>setTimeout(r,45));assert.equal(state.status().state,'rolled-back');assert.equal(recovered(),1);
},{confirmMs:15}));
test('timeout during verification prevents a late confirmation from committing',()=>fixture(async({state})=>{
 const {id}=state.prepare({});const value=await state.apply(id,{backup,apply:async()=>{}}),gate=deferred();state.verify=()=>gate.promise;const confirm=state.confirm(id,value.confirmation);const rejected=assert.rejects(confirm,/Invalid/);await state.rollback();gate.resolve(true);await rejected;assert.equal(state.status().state,'rolled-back');
}));
test('restart recovers unconfirmed changes before accepting another plan',()=>fixture(async({state,store,directory})=>{
 const before=setupFingerprint(store),{id}=state.prepare({});await state.apply(id,{backup,apply:async()=>{store.updateProfile(store.profiles()[1].id,{enabled:true});}});state.close();let calls=0;const restarted=new SetupState({store,directory,restoreRuntime:async()=>{calls++;},verify:async()=>true});try{assert.equal(setupFingerprint(store),before);assert.equal(restarted.pending,true);assert.throws(()=>restarted.prepare({}),/awaiting/);await restarted.recover();assert.equal(calls,1);assert.equal(restarted.pending,false);}finally{restarted.close();}
}));
test('failed recovery remains retryable and does not erase its previous state',()=>fixture(async({state})=>{
 const {id}=state.prepare({});await state.apply(id,{backup,apply:async()=>{}});state.restoreRuntime=async()=>{throw Error('helper down');};await assert.rejects(state.rollback(),/helper down/);assert.equal(state.status().state,'recovery-failed');assert.ok(state.record.previous);state.restoreRuntime=async()=>{};await state.rollback();assert.equal(state.pending,false);
}));
test('parallel recovery requests share a single operation',()=>fixture(async({state})=>{const {id}=state.prepare({});await state.apply(id,{backup,apply:async()=>{}});let calls=0;const gate=deferred();state.restoreRuntime=async()=>{calls++;await gate.promise;};const a=state.rollback(),b=state.rollback();gate.resolve();await Promise.all([a,b]);assert.equal(calls,1);}));
