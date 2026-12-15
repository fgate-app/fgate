import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {createServer} from '../server/index.js';
import {ApiTokens} from '../server/api-tokens.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {defaultSectionAccess,normalizeSectionAccess,validateSectionAccess,parseSectionAccess,accessSections} from '../shared/section-access.js';
import {requestAllowed,requestSections} from '../server/section-access.js';
const password='Section access test password';
test('section restrictions respect role ceilings, edit requires view, legacy accounts retain defaults and corrupt JSON fails closed',()=>{
 assert.deepEqual(parseSectionAccess('admin','{}'),defaultSectionAccess('admin'));
 assert.equal(defaultSectionAccess('operator').gateways.edit,true);assert.equal(defaultSectionAccess('viewer').rules.edit,false);
 assert.equal(normalizeSectionAccess('admin',{rules:{view:false,edit:true}}).rules.edit,false);
 assert.throws(()=>validateSectionAccess('viewer',{rules:{view:true,edit:true}}));assert.throws(()=>validateSectionAccess('admin',{unknown:{view:true,edit:true}}));assert.throws(()=>validateSectionAccess('admin',{rules:{view:false,edit:true}}));
 for(const value of ['broken','null','[]','123'])assert.ok(Object.values(parseSectionAccess('admin',value)).every(row=>!row.view&&!row.edit));assert.ok(Object.values(defaultSectionAccess('constructor')).every(row=>!row.view&&!row.edit));
 const user={role:'admin',sectionAccess:{rules:{view:false,edit:false},gateways:{view:true,edit:false}}};
 assert.equal(requestAllowed(user,'/api/routes','GET'),false);assert.equal(requestAllowed(user,'/api/profiles','GET'),true);assert.equal(requestAllowed(user,'/api/profiles/id/config','GET'),false);assert.equal(requestAllowed(user,'/api/profiles','POST'),false);assert.equal(requestAllowed(user,'/api/unclassified','GET'),false);assert.deepEqual(requestSections('/api/dashboard/architecture','GET'),['architecture']);
});
test('section access survives configuration restore, legacy backups normalize and the last administrator retains account management',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-section-backup-')),store=new Store(':memory:'),auth=new Auth(store.db);
 try{
  const admin=await auth.create({username:'admin',password},true),other=await auth.create({username:'other',password,role:'admin'});
  auth.update(other.id,{sectionAccess:{settings:{view:true,edit:false},rules:{view:false,edit:false}}});
  assert.throws(()=>auth.update(admin.id,{sectionAccess:{settings:{view:false,edit:false}}}),/owner always has full access/);
  const backups=new ConfigurationBackups(store,{stateDir:directory});const snapshot=backups.capture();
  auth.update(other.id,{sectionAccess:{}});backups.apply(backups.validate(snapshot));
  assert.equal(auth.users().find(row=>row.id===other.id).sectionAccess.rules.view,false);
  assert.equal(auth.users().find(row=>row.id===other.id).sectionAccess.settings.edit,false);
  const old=backups.capture();for(const row of old.tables.users)delete row.section_access;backups.apply(backups.validate(old));assert.deepEqual(auth.users().find(row=>row.id===other.id).sectionAccess,defaultSectionAccess('admin'));
  const invalid=backups.capture();for(const row of invalid.tables.users)row.section_access=JSON.stringify({settings:{view:true,edit:false}});for(const row of invalid.tables.users)row.is_owner=0;assert.throws(()=>backups.validate(invalid),/owner|administrator/);
 }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
test('restricted session and pre-existing API tokens cannot read or mutate closed sections, while read-only sections remain readable',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-section-api-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=directory;
 const store=new Store(':memory:'),auth=new Auth(store.db);await auth.create({username:'admin',password},true);const other=await auth.create({username:'limited',password,role:'admin'});
 const tokens=new ApiTokens(store.db),token=tokens.create(other,{name:'Before restrictions',scopes:['read','gateways:write','rules:write'],expiresAt:new Date(Date.now()+86400000).toISOString()});
 const server=createServer(store,{resourceFetch:async()=>new Response('',{status:404})});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const login=async username=>{const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password})});return {cookie:response.headers.get('set-cookie').split(';')[0],...(await response.json())};};
 const request=(user,path,method='GET',body)=>fetch(base+'/api/'+path,{method,headers:{'content-type':'application/json',cookie:user.cookie,'x-csrf-token':user.csrf},...(body?{body:JSON.stringify(body)}:{})});
 try{
  const owner=await login('admin'),stale=await login('limited');
  const access=defaultSectionAccess('admin');for(const id of ['overview','architecture','rules','clients','access-points','connections'])access[id]={view:false,edit:false};access.gateways.edit=false;access.settings.edit=false;
  assert.equal((await request(owner,'users/'+other.id,'PUT',{sectionAccess:access})).status,200);
  assert.equal((await request(stale,'profiles')).status,401,'existing sessions are revoked');
  const limited=await login('limited');assert.deepEqual(limited.user.sectionAccess,access);
  for(const path of ['dashboard','dashboard/architecture','routes','clients','access-points','connection-journal'])assert.equal((await request(limited,path)).status,403,path);
  assert.equal((await request(limited,'profiles')).status,200);assert.equal((await request(limited,'profiles','POST',{name:'Forbidden',protocol:'ss'})).status,403);
  assert.equal((await request(limited,'users/'+other.id,'PUT',{role:'admin',sectionAccess:{}})).status,403);
  assert.equal((await request(limited,'users/'+other.id+'/password','PUT',{password})).status,403);
  assert.equal((await request(limited,'users/'+other.id)).status,403);
  const visibleUsers=await (await request(limited,'users')).json();assert.equal(visibleUsers.length,1);
  for(const [path,method] of [['rules','GET'],['gateways','POST']])assert.equal((await fetch(base+'/api/v1/'+path,{method,headers:{authorization:'Bearer '+token.token,'content-type':'application/json'},...(method==='POST'?{body:'{}'}:{})})).status,403);
  assert.equal((await fetch(base+'/api/v1/gateways',{headers:{authorization:'Bearer '+token.token}})).status,200);
  const noSections=Object.fromEntries(accessSections.map(({id})=>[id,{view:false,edit:false}]));auth.update(other.id,{sectionAccess:noSections});const empty=await login('limited');assert.deepEqual(await (await request(empty,'section-context')).json(),{profiles:[],groups:[],clients:[],accessPoints:[]});
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(directory,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
});
test('each section owns both reads and writes; read-only does not permit configuration/key exports',()=>{
 const endpoints={overview:'/api/dashboard',architecture:'/api/dashboard/architecture',gateways:'/api/profiles',rules:'/api/routes',clients:'/api/clients','access-points':'/api/access-points',connections:'/api/connection-journal',settings:'/api/network'};
 for(const [section,path] of Object.entries(endpoints)){
  const sectionAccess=Object.fromEntries(accessSections.map(({id})=>[id,{view:id===section,edit:false}])),user={role:'admin',sectionAccess};
  for(const [other,target] of Object.entries(endpoints))assert.equal(requestAllowed(user,target,'GET'),section===other,target);
  assert.equal(requestAllowed(user,path,'PUT'),false);user.sectionAccess[section].edit=true;assert.equal(requestAllowed(user,path,'PUT'),true);
 }
 const user={role:'admin',sectionAccess:{'access-points':{view:true,edit:false}}};assert.equal(requestAllowed(user,'/api/access-points/point/clients/key/config','GET'),false);
});
