import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,renameSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';import {EventEmitter} from 'node:events';import {writeCatalogDatabase,openCatalogDatabase} from '../server/domain-catalog-db.js';import {DomainSearch} from '../server/domain-search.js';
const snapshot={version:5,repository:'MetaCubeX/meta-rules-dat',ref:'fixture',presets:[{id:'youtube',label:'YouTube',count:7},{id:'x',label:'X',count:1}],lists:{youtube:['youtube.com','full:сайт.рф','192.0.2.0/24','2001:db8::/32','regexp:a%b_c','full:x.example','other.example'],x:['x.com']}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fake(){const c=new EventEmitter();c.channel={ref(){},unref(){}};c.ref=()=>{};c.unref=()=>{};c.send=(value,callback)=>{c.last=value;callback?.();};c.kill=()=>true;return c;}
test('search worker matches the disk algorithm for names, entries, Unicode, IP and literal wildcards',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-domain-search-')),path=join(dir,'catalog.sqlite'),worker=new DomainSearch();writeCatalogDatabase(path,snapshot,'one');const reference=openCatalogDatabase(path);
 try{for(const query of ['x','you','youtube','192.0.2','2001:db8','сайт.рф','a%b_','o','zz'])assert.deepEqual(await worker.search({path,signature:'one',query}),reference.search(query));}
 finally{reference.close();await worker.close();rmSync(dir,{recursive:true,force:true});}
});
test('worker reopens replaced database even if catalog source signature is unchanged',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-domain-replace-')),path=join(dir,'catalog.sqlite'),worker=new DomainSearch();try{
  writeCatalogDatabase(path,snapshot,'one');assert.ok((await worker.search({path,signature:'one',query:'youtube'})).length);
  writeCatalogDatabase(path+'.next',{...snapshot,presets:[{id:'fresh',label:'Fresh',count:1}],lists:{fresh:['fresh.example']}},'one');renameSync(path+'.next',path);
  assert.deepEqual(await worker.search({path,signature:'one',query:'youtube'}),[]);assert.equal((await worker.search({path,signature:'one',query:'fresh'}))[0].id,'fresh');
 }finally{await worker.close();rmSync(dir,{recursive:true,force:true});}
});
test('cancelled active process closes before next query, queue and close are bounded',async()=>{
 const children=[],worker=new DomainSearch({maxPending:1,forkProcess:()=>{const c=fake();children.push(c);return c;}}),controller=new AbortController();
 const first=worker.search({query:'one'},{signal:controller.signal}),second=worker.search({query:'two'});await assert.rejects(worker.search({query:'third'}),{status:503});const rejected=assert.rejects(first,{name:'AbortError'});controller.abort();await tick();assert.equal(children.length,1);assert.equal(worker.active.input.query,'one');children[0].emit('message',{id:children[0].last.id,result:['late']});assert.equal(worker.pending.length,1);children[0].emit('close',null);await rejected;assert.equal(children.length,2);children[1].emit('message',{id:children[1].last.id,result:['two']});assert.deepEqual(await second,['two']);const closing=worker.close();children[1].emit('close',null);await closing;await assert.rejects(worker.search({}),{status:503});
});
test('pending abort and pending deadline do not kill the active worker',async()=>{
 const c=fake(),worker=new DomainSearch({timeout:50,forkProcess:()=>c}),controller=new AbortController(),first=worker.search({query:'one'}),cancelled=worker.search({query:'two'},{signal:controller.signal});controller.abort();await assert.rejects(cancelled,{name:'AbortError'});assert.equal(worker.active.input.query,'one');c.emit('message',{id:c.last.id,result:[]});await first;const closed=worker.close();c.emit('close',null);await closed;
});
test('timeout and process errors reject safely only after process close',async()=>{
 for(const mode of ['timeout','error']){const c=fake(),worker=new DomainSearch({timeout:5,forkProcess:()=>c});let settled=false;const pending=worker.search({query:'SECRET'}).finally(()=>settled=true),rejection=assert.rejects(pending,error=>error.status===503&&!error.message.includes('SECRET'));
 if(mode==='timeout')await new Promise(resolve=>setTimeout(resolve,15));else c.emit('error',Error('PRIVATE'));assert.equal(settled,false);c.emit('close',null);await rejection;await worker.close();}
});
test('idle worker is retired and subsequent work waits for its close',async()=>{
 const children=[],worker=new DomainSearch({idleMs:5,forkProcess:()=>{const c=fake();children.push(c);return c;}}),first=worker.search({query:'one'});children[0].emit('message',{id:children[0].last.id,result:[]});await first;await new Promise(resolve=>setTimeout(resolve,15));const next=worker.search({query:'two'});assert.equal(children.length,1);children[0].emit('close',0);assert.equal(children.length,2);children[1].emit('message',{id:children[1].last.id,result:['two']});assert.deepEqual(await next,['two']);const closed=worker.close();children[1].emit('close',0);await closed;
});
test('readonly SQLite lock is reported without deleting the derived database',async()=>{
 const {DatabaseSync}=await import('node:sqlite'),{existsSync}=await import('node:fs'),dir=mkdtempSync(join(tmpdir(),'fg-domain-lock-')),path=join(dir,'catalog.sqlite'),worker=new DomainSearch();writeCatalogDatabase(path,snapshot,'one');const locked=new DatabaseSync(path);
 try{locked.exec('BEGIN EXCLUSIVE');await assert.rejects(worker.search({path,signature:'one',query:'you'}),error=>(error.errcode&255)===5);assert.equal(existsSync(path),true);locked.exec('ROLLBACK');assert.equal((await worker.search({path,signature:'one',query:'you'}))[0].id,'youtube');}
 finally{locked.close();await worker.close();rmSync(dir,{recursive:true,force:true});}
});
test('closing a server cancels queued search requests and drains the owned process',async()=>{
 const c=fake(),worker=new DomainSearch({forkProcess:()=>c}),active=worker.search({query:'active'}),queued=worker.search({query:'pending'}),a=assert.rejects(active,{status:503}),b=assert.rejects(queued,{status:503}),closed=worker.close();await b;let done=false;closed.then(()=>done=true);await tick();assert.equal(done,false);c.emit('close',null);await Promise.all([a,closed]);assert.equal(done,true);
});
test('retiring worker cannot create an unbounded queue',async()=>{
 const c=fake(),worker=new DomainSearch({maxPending:1,idleMs:5,forkProcess:()=>c}),first=worker.search({query:'one'});c.emit('message',{id:c.last.id,result:[]});await first;await new Promise(resolve=>setTimeout(resolve,15));const pending=worker.search({query:'pending'});await assert.rejects(worker.search({query:'overflow'}),{status:503});const rejected=assert.rejects(pending,{status:503}),closed=worker.close();c.emit('close',0);await Promise.all([rejected,closed]);
});
test('queued deadline expires without starting work or killing a second process',async()=>{
 const c=fake();let kills=0;c.kill=()=>{kills++;return true;};const worker=new DomainSearch({timeout:20,forkProcess:()=>c}),active=worker.search({query:'one'}),a=assert.rejects(active,{status:503});await new Promise(resolve=>setTimeout(resolve,5));const queued=worker.search({query:'two'}),q=assert.rejects(queued,{status:503});await new Promise(resolve=>setTimeout(resolve,40));await q;assert.equal(worker.pending.length,0);assert.equal(kills,1);assert.equal(c.last.query,'one');c.emit('close',null);await a;await worker.close();
});
