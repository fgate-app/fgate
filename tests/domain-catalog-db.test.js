import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {writeCatalogDatabase,openCatalogDatabase,isCatalogDatabaseError} from '../server/domain-catalog-db.js';
import {domainListsStatus,domainListDomains,domainListExclusions,searchDomainPresets,restoreDomainListSnapshot,updateDomainLists,prepareDomainCatalog} from '../server/domain-lists.js';
const snapshot={version:5,repository:'fixture',ref:'fixture',presets:[{id:'video',label:'Video',exclusions:['ads.example']},{id:'empty'},{id:'hidden',hidden:true}],lists:{video:['youtube.com','regexp:^MixedCase[0-9]+$','2001:db8::/32','full:xn--80aswg.xn--p1ai','regexp:a%b_c','2001:abc::/32'],empty:[],hidden:['secret.example']}};
test('disk index retains metadata only, preserves entries and returns independent arrays',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-index-')),path=join(dir,'index.sqlite');
 try{
  writeCatalogDatabase(path,snapshot,'fixture');const db=openCatalogDatabase(path);
  try{
   assert.equal(statSync(path).mode&0o777,0o600);assert.equal(db.metadata.lists,undefined);assert.equal(db.presets[0].exclusions,undefined);
   assert.deepEqual(db.entries('video'),snapshot.lists.video);db.entries('video').pop();assert.equal(db.entries('video').length,6);
   assert.deepEqual(db.entries('exclude:video'),['ads.example']);
   assert.equal(db.search('mixedcase')[0].match,'regexp:^MixedCase[0-9]+$');
   assert.equal(db.search('сайт.рф')[0].match,'full:xn--80aswg.xn--p1ai');assert.equal(db.search('2001:db8')[0].id,'video');
   assert.equal(db.search('a%b_')[0].match,'regexp:a%b_c');assert.deepEqual(db.search('abc'),[]);assert.ok(db.search('2001:abc').length);assert.deepEqual(db.search('secret'),[]);assert.deepEqual(db.search('empty'),[]);
  }finally{db.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('catalog migration, deletion, corruption and portable restore rebuild the derived index',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-catalog-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  const bytes=Buffer.from(JSON.stringify(snapshot)),path=join(dir,'domain-lists/catalog-search.sqlite');
  restoreDomainListSnapshot(bytes);assert.equal(domainListsStatus().loaded,true);assert.equal(searchDomainPresets('youtube')[0].id,'video');assert.deepEqual(domainListExclusions('video'),['ads.example']);
  assert.deepEqual(readFileSync(join(dir,'domain-lists/catalog.json')),bytes);
  // Close the handle by switching state directories, then emulate lost/corrupt derived files.
  for(const corrupt of [false,true]){
   process.env.FREEDOMGATE_STATE_DIR=dir+'-missing';assert.equal(domainListsStatus().loaded,false);process.env.FREEDOMGATE_STATE_DIR=dir;
   if(corrupt)writeFileSync(path,'corrupt');else rmSync(path);
   assert.equal(searchDomainPresets('youtube')[0].count,6);
  }
  restoreDomainListSnapshot(null);assert.equal(domainListsStatus().loaded,false);assert.deepEqual(searchDomainPresets('youtube'),[]);
  restoreDomainListSnapshot(bytes);assert.deepEqual(domainListDomains('video'),snapshot.lists.video);
  restoreDomainListSnapshot(Buffer.from('{broken'));assert.equal(domainListsStatus().loaded,false);assert.deepEqual(searchDomainPresets('youtube'),[]);
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});

test('index preparation yields to the event loop and serves the previous catalog until publication',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-index-update-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  await updateDomainLists({sources:{video:'old.example'}});
  let ticks=0;const timer=setInterval(()=>ticks++,1);
  try{
   const pending=updateDomainLists({sources:{video:Array.from({length:3000},(_,i)=>'new-'+i+'.example').join('\n')}});
   assert.deepEqual(domainListDomains('video'),['old.example']);
   assert.equal(searchDomainPresets('old.example')[0].id,'video');
   await pending;assert.ok(ticks>0);assert.equal(domainListDomains('video').length,3000);assert.deepEqual(searchDomainPresets('old.example'),[]);
  }finally{clearInterval(timer);}
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});
test('a concurrent restore wins over an unfinished update without publishing stale data',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-index-race-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  await updateDomainLists({sources:{video:'old.example'}});
  const pending=updateDomainLists({sources:{video:'new.example'}});
  const restored=Buffer.from(JSON.stringify({...snapshot,ref:'restored'}));restoreDomainListSnapshot(restored);
  await assert.rejects(pending,/changed while indexing/);
  assert.deepEqual(readFileSync(join(dir,'domain-lists/catalog.json')),restored);assert.equal(domainListsStatus().ref,'restored');assert.deepEqual(searchDomainPresets('new.example'),[]);
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});

test('schema damage is rejected at open and a cached reader rebuilds only the derived database',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-index-schema-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  const bytes=Buffer.from(JSON.stringify(snapshot)),path=join(dir,'domain-lists/catalog-search.sqlite');
  restoreDomainListSnapshot(bytes);assert.equal(domainListsStatus().loaded,true);
  for(const table of ['members','search','short_search']){
   const damaged=new DatabaseSync(path);try{damaged.exec('DROP TABLE '+table);}finally{damaged.close();}
   assert.throws(()=>openCatalogDatabase(path));
   if(table==='members')assert.deepEqual(domainListDomains('video'),snapshot.lists.video);
   else assert.equal(searchDomainPresets(table==='search'?'youtube':'y')[0].id,'video');
   const repaired=openCatalogDatabase(path);repaired.close();
   assert.deepEqual(readFileSync(join(dir,'domain-lists/catalog.json')),bytes);
  }
  assert.equal(isCatalogDatabaseError({errcode:11}),true);assert.equal(isCatalogDatabaseError({errcode:267}),true);
  for(const error of [{errcode:5},{errcode:6},{errcode:10},{code:'EACCES'},new Error('programming failure')])assert.equal(isCatalogDatabaseError(error),false);
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});
test('preparation waiters retry the restored catalog after an obsolete build fails',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-prepare-race-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const exitListeners=process.listenerCount('exit');
 try{
  restoreDomainListSnapshot(Buffer.from(JSON.stringify(snapshot)));
  const obsolete=prepareDomainCatalog(),waiting=prepareDomainCatalog();
  // Both calls are waiting for the same worker when the source changes.
  const rejection=assert.rejects(obsolete,/changed while indexing/);
  restoreDomainListSnapshot(Buffer.from(JSON.stringify({...snapshot,ref:'restored',lists:{...snapshot.lists,video:['restored.example']}})));
  await Promise.all([rejection,waiting]);
  assert.equal(domainListsStatus().ref,'restored');assert.deepEqual(domainListDomains('video'),['restored.example']);assert.deepEqual(searchDomainPresets('youtube'),[]);
  assert.equal(process.listenerCount('exit'),exitListeners);
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});
test('a locked derived database is preserved and becomes readable after unlock',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-index-locked-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 try{
  restoreDomainListSnapshot(Buffer.from(JSON.stringify(snapshot)));assert.equal(domainListsStatus().loaded,true);
  const path=join(dir,'domain-lists/catalog-search.sqlite'),inode=statSync(path).ino,locker=new DatabaseSync(path);
  try{
   locker.exec('BEGIN EXCLUSIVE');
   assert.throws(()=>domainListDomains('video'),error=>(error.errcode&255)===5);
   assert.throws(()=>searchDomainPresets('youtube'),error=>(error.errcode&255)===5);
   assert.throws(()=>searchDomainPresets('y'),error=>(error.errcode&255)===5);
   assert.equal(statSync(path).ino,inode);
  }finally{locker.exec('ROLLBACK');locker.close();}
  assert.deepEqual(domainListDomains('video'),snapshot.lists.video);assert.equal(searchDomainPresets('youtube')[0].id,'video');assert.equal(searchDomainPresets('y')[0].id,'video');assert.equal(statSync(path).ino,inode);
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});
test('waiters preserve a genuine unchanged-source failure and release worker listeners',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-index-failed-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const exitListeners=process.listenerCount('exit');
 try{
  restoreDomainListSnapshot(Buffer.from('{invalid'));
  const results=await Promise.allSettled([prepareDomainCatalog(),prepareDomainCatalog()]);
  assert.ok(results.every(row=>row.status==='rejected' && /Failed to build/.test(row.reason.message)));
  assert.equal(process.listenerCount('exit'),exitListeners);
 }finally{restoreDomainListSnapshot(null);if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});
