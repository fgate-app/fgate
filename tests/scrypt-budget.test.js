import test from 'node:test';import assert from 'node:assert/strict';import {createHook} from 'node:async_hooks';
import {ScryptBudget,scryptBudget} from '../server/scrypt-budget.js';import {Auth,LOGIN_ADDRESS_LIMIT} from '../server/auth.js';import {Store} from '../server/store.js';import {ConfigurationBackups,encryptConfiguration,decryptConfiguration} from '../server/configuration-backup.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('shared budget caps active/pending work, fails without echoing arguments and releases failed slots',async()=>{
 const releases=[],budget=new ScryptBudget({maxActive:2,maxPending:2,deriveKey:()=>new Promise((resolve,reject)=>releases.push({resolve,reject}))});
 const first=budget.run('SECRET'),second=budget.run('SECRET'),third=budget.run('SECRET'),fourth=budget.run('SECRET');await tick();assert.deepEqual(budget.status(),{active:2,pending:2,maxActive:2,maxPending:2});
 await assert.rejects(budget.run('PRIVATE'),error=>error.status===503&&error.code==='KDF_BUSY'&&!/SECRET|PRIVATE/.test(error.message));assert.equal(releases.length,2);
 const rejected=assert.rejects(first,/synthetic/);releases[0].reject(Error('synthetic'));await rejected;await tick();assert.equal(releases.length,3);releases[1].resolve('two');assert.equal(await second,'two');await tick();releases[2].resolve('three');releases[3].resolve('four');assert.deepEqual(await Promise.all([third,fourth]),['three','four']);assert.equal(budget.active,0);assert.equal(budget.pending.length,0);
});
test('Auth construction and configuration validation never derive a dummy password',()=>{
 let hashes=0;const hook=createHook({init(_id,type){if(type==='SCRYPTREQUEST')hashes++;}}).enable(),store=new Store(':memory:');
 try{for(let i=0;i<30;i++)new Auth(store.db);new ConfigurationBackups(store).factory();assert.equal(hashes,0);}finally{hook.disable();store.close();}
});
test('known and unknown rejected logins perform one derivation each; real credentials and backup formats remain compatible',async()=>{
 const store=new Store(':memory:'),auth=new Auth(store.db);try{
  const password='Synthetic password 12345',user=await auth.create({username:'owner',password},true);let hashes=0;const hook=createHook({init(_id,type){if(type==='SCRYPTREQUEST')hashes++;}}).enable();
  try{await assert.rejects(auth.login('owner','incorrect','one'),{status:401});assert.equal(hashes,1);await assert.rejects(auth.login('missing','incorrect','two'),{status:401});assert.equal(hashes,2);}finally{hook.disable();}
  const session=await auth.login('owner',password,'one');assert.equal(session.user.id,user.id);const snapshot={synthetic:true},encrypted=await encryptConfiguration(snapshot,'Synthetic secret string 12345');assert.equal(encrypted.kdf,'scrypt-32768-8-1');assert.deepEqual(await decryptConfiguration(encrypted,'Synthetic secret string 12345'),snapshot);assert.equal(scryptBudget.status().active,0);
 }finally{store.close();}
});
test('address limiter refuses new peers at its hard cap without evicting blocked ones',async()=>{
 const store=new Store(':memory:'),auth=new Auth(store.db);try{
  for(let i=0;i<LOGIN_ADDRESS_LIMIT;i++)auth.attempts.set('peer-'+i,{count:10,until:Date.now()+900000});let hashes=0;const hook=createHook({init(_id,type){if(type==='SCRYPTREQUEST')hashes++;}}).enable();
  try{await assert.rejects(auth.login('x','x','new-peer'),{status:429});await assert.rejects(auth.login('x','x','peer-0'),{status:429});assert.equal(hashes,0);assert.equal(auth.attempts.size,LOGIN_ADDRESS_LIMIT);assert.equal(auth.attempts.get('peer-0').count,10);
   auth.attempts.get('peer-1').until=0;await assert.rejects(auth.login('x','x','new-peer'),{status:401});assert.equal(auth.attempts.size,LOGIN_ADDRESS_LIMIT);assert.ok(!auth.attempts.has('peer-1'));assert.ok(auth.attempts.has('peer-0'));assert.equal(hashes,1);
  }finally{hook.disable();}
 }finally{store.close();}
});
test('a known nonblocked peer can log in when address storage is full and releases its record',async()=>{
 const store=new Store(':memory:'),auth=new Auth(store.db);try{await auth.create({username:'owner',password:'Synthetic password 12345'},true);for(let i=0;i<LOGIN_ADDRESS_LIMIT;i++)auth.attempts.set('peer-'+i,{count:1,until:Date.now()+900000});await auth.login('owner','Synthetic password 12345','peer-0');assert.equal(auth.attempts.size,LOGIN_ADDRESS_LIMIT-1);}finally{store.close();}
});
test('HTTP login returns a safe 503 when the shared KDF budget is full',async()=>{
 const {createServer}=await import('../server/index.js'),{mkdtempSync,rmSync}=await import('node:fs'),{join}=await import('node:path'),{tmpdir}=await import('node:os');const folder=mkdtempSync(join(tmpdir(),'fg-kdf-http-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=folder;
 const store=new Store(':memory:'),server=createServer(store),derive=scryptBudget.deriveKey,releases=[];let fills=[];
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));scryptBudget.deriveKey=()=>new Promise(resolve=>releases.push(resolve));fills=Array.from({length:10},()=>scryptBudget.run('synthetic','salt',64));await tick();
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'missing',password:'SECRET'})});assert.equal(response.status,503);const body=await response.json();assert.equal(body.code,'KDF_BUSY');assert.equal(JSON.stringify(body).includes('SECRET'),false);
 }finally{
  while(scryptBudget.active || scryptBudget.pending.length){for(const release of releases.splice(0))release(Buffer.alloc(64));await tick();}await Promise.allSettled(fills);scryptBudget.deriveKey=derive;await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(folder,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;
 }
});
