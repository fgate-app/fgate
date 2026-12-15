import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ApiTokens} from '../server/api-tokens.js';
import {createServer} from '../server/index.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {defaultSectionAccess,sectionAllowed} from '../shared/section-access.js';
const password='System owner fixture password';
test('first administrator remains the sole owner across legacy migration, reopen and alphabetical reordering',async()=>{
 const store=new Store(':memory:');try{
  let auth=new Auth(store.db);const first=await auth.create({username:'zowner',password},true),other=await auth.create({username:'aaaadmin',password,role:'admin'});
  assert.equal(first.isOwner,true);assert.equal(other.isOwner,false);
  store.db.exec('DROP INDEX one_system_owner; ALTER TABLE users DROP COLUMN is_owner');auth=new Auth(store.db);
  assert.equal(auth.users().find(user=>user.id===first.id).isOwner,true);assert.equal(auth.users()[0].id,other.id);
  store.db.prepare("UPDATE users SET section_access='null' WHERE id=?").run(first.id);auth=new Auth(store.db);
  const owner=auth.users().find(user=>user.id===first.id);assert.deepEqual(owner.sectionAccess,defaultSectionAccess('admin'));assert.ok(sectionAllowed(owner,'settings','edit'));
  assert.throws(()=>auth.update(first.id,{sectionAccess:{rules:{view:false,edit:false}}}),/owner always has full access/);
  assert.throws(()=>auth.update(first.id,{role:'viewer'}),/owner always has full access/);
  assert.throws(()=>auth.update(other.id,{isOwner:true}),/ownership cannot be changed/);
  await assert.rejects(auth.create({username:'forged',password,role:'admin',is_owner:1}),/ownership cannot be changed/);
  assert.throws(()=>store.db.prepare('UPDATE users SET is_owner=1 WHERE id=?').run(other.id),/UNIQUE/);
  auth.update(first.id,{disabled:true});assert.throws(()=>auth.update(other.id,{role:'viewer'}),/last administrator/);auth.update(first.id,{disabled:false});
  assert.equal(sectionAllowed({role:'admin',isOwner:true},'unknown','view'),false);assert.equal(sectionAllowed({role:'admin',isOwner:true},'settings','constructor'),false);
  for(const isOwner of ['true','false',1])assert.equal(sectionAllowed({role:'viewer',isOwner},'settings','edit'),false);
  const token=new ApiTokens(store.db).create(owner,{name:'Owner read',scopes:['read'],expiresAt:new Date(Date.now()+86400000).toISOString()});const principal=new ApiTokens(store.db).authenticate('Bearer '+token.token);assert.equal(principal.isOwner,true);assert.deepEqual(principal.scopes,['read']);assert.ok(sectionAllowed(principal,'gateways','edit'));
 }finally{store.close();}
});
test('portable backups preserve owner identity independently of row order; legacy copies migrate and malformed owner claims are rejected',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-owner-backup-')),store=new Store(':memory:');try{
  const auth=new Auth(store.db),first=await auth.create({username:'zowner',password},true),other=await auth.create({username:'aaaadmin',password,role:'admin'}),backups=new ConfigurationBackups(store,{stateDir:directory});
  store.db.prepare("UPDATE users SET section_access='null' WHERE id=?").run(first.id);
  const snapshot=backups.capture();assert.equal(snapshot.tables.users.find(row=>row.id===first.id).section_access,'{}');const legacy=structuredClone(snapshot);snapshot.tables.users.reverse();backups.apply(backups.validate(snapshot));assert.equal(auth.users().find(user=>user.isOwner).id,first.id);assert.equal(auth.users().find(user=>user.id===other.id).isOwner,false);
  const old=legacy;for(const row of old.tables.users)delete row.is_owner;backups.apply(backups.validate(old));assert.equal(auth.users().filter(user=>user.isOwner).length,1);assert.equal(auth.users().find(user=>user.isOwner).id,first.id);
  for(const transform of [rows=>{for(const row of rows)row.is_owner=1;},rows=>{for(const row of rows)row.is_owner=0;},rows=>{rows.find(row=>row.is_owner===1).role='viewer';},rows=>{delete rows[0].is_owner;},rows=>{rows[0].is_owner=true;},rows=>{rows.find(row=>row.is_owner===1).id=null;},rows=>{rows.find(row=>row.is_owner===1).id='invalid-user';}]){const invalid=backups.capture();transform(invalid.tables.users);assert.throws(()=>backups.validate(invalid),/Invalid (system owner|configuration file)/);}
 }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
test('owner access is authoritative in session and API; ordinary administrators can be restricted but cannot claim ownership',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-owner-api-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=directory;
 const store=new Store(':memory:'),auth=new Auth(store.db),first=await auth.create({username:'owner',password},true),other=await auth.create({username:'admin',password,role:'admin'}),server=createServer(store,{resourceFetch:async()=>new Response('',{status:404})});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const login=async username=>{const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password})});return {cookie:response.headers.get('set-cookie').split(';')[0],...(await response.json())};};
 const request=(user,path,body)=>fetch(base+'/api/'+path,{method:body?'PUT':'GET',headers:{'content-type':'application/json',cookie:user.cookie,'x-csrf-token':user.csrf},...(body?{body:JSON.stringify(body)}:{})});
 try{
  const owner=await login('owner'),admin=await login('admin');assert.equal(owner.user.isOwner,true);assert.equal(admin.user.isOwner,false);assert.equal((await (await request(owner,'auth/session')).json()).user.isOwner,true);
  assert.equal((await request(admin,'users/'+first.id,{sectionAccess:{gateways:{view:false,edit:false}}})).status,409);assert.equal((await request(admin,'users/'+first.id,{role:'viewer'})).status,409);
  assert.equal((await request(admin,'users/'+other.id,{isOwner:true})).status,400);
  assert.equal((await request(owner,'users/'+other.id,{sectionAccess:{rules:{view:false,edit:false}}})).status,200);const restricted=await login('admin');assert.equal((await request(restricted,'routes')).status,403);assert.equal((await request(owner,'routes')).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(directory,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
});
