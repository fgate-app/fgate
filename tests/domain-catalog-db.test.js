import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeCatalogDatabase,openCatalogDatabase} from '../server/domain-catalog-db.js';
import {domainListsStatus,domainListDomains,domainListExclusions,searchDomainPresets,restoreDomainListSnapshot,updateDomainLists} from '../server/domain-lists.js';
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
