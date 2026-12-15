import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ApiTokens,apiScopes} from '../server/api-tokens.js';
import spec from '../server/public-api.openapi.json' with {type:'json'};
import {publicRoute,ApiOperations} from '../server/public-api.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {createServer} from '../server/index.js';

const password='Public API fixture password';
test('API tokens store hashes, enforce owner rights and expiry, survive restart and are excluded/revoked on restore',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-api-tokens-')),store=new Store(':memory:');
 try{
  const auth=new Auth(store.db),admin=await auth.create({username:'admin',password},true),viewer=await auth.create({username:'viewer',password,role:'viewer'}),tokens=new ApiTokens(store.db);
  const input={name:'Automation',scopes:['read','rules:write'],expiresAt:new Date(Date.now()+86400000).toISOString()},created=tokens.create(admin,input);
  assert.match(created.token,/^fg_api_[A-Za-z0-9_-]{43}$/);assert.equal(tokens.authenticate('Bearer '+created.token).id,admin.id);
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM api_tokens').all()).includes(created.token));assert.ok(!JSON.stringify(tokens.list(admin)).includes('hash'));assert.ok(!JSON.stringify(tokens.list(admin)).includes(created.token));
  assert.equal(new ApiTokens(store.db).authenticate('Bearer '+created.token).id,admin.id);
  assert.throws(()=>tokens.create(viewer,input),{status:403});assert.throws(()=>tokens.create(admin,{...input,expiresAt:'yesterday'}),{status:400});
  assert.equal(tokens.revoke(viewer,created.id),false);auth.update(viewer.id,{disabled:true});const read=tokens.create(admin,{...input,scopes:['read']});store.db.prepare('UPDATE api_tokens SET user_id=? WHERE id=?').run(viewer.id,read.id);assert.equal(tokens.authenticate('Bearer '+read.token),null);
  auth.update(viewer.id,{disabled:false});assert.ok(tokens.authenticate('Bearer '+read.token));store.db.prepare('UPDATE api_tokens SET expires_at=0 WHERE id=?').run(read.id);assert.equal(tokens.authenticate('Bearer '+read.token),null);
  const backups=new ConfigurationBackups(store,{stateDir:dir,present:value=>value}),snapshot=backups.capture();assert.ok(!JSON.stringify(snapshot).includes(created.token));assert.ok(!Object.hasOwn(snapshot.tables,'api_tokens'));assert.ok(!JSON.stringify(snapshot).includes(store.db.prepare('SELECT hash FROM api_tokens WHERE id=?').get(created.id).hash));
  const refresh=store.refreshDomainPresets;store.refreshDomainPresets=()=>{throw Error('Fixture restore failure');};assert.throws(()=>backups.apply(backups.validate(snapshot)),/Fixture restore failure/);assert.ok(tokens.authenticate('Bearer '+created.token));store.refreshDomainPresets=refresh;
  backups.apply(backups.validate(snapshot));assert.equal(tokens.authenticate('Bearer '+created.token),null);assert.equal(tokens.list(admin).length,0);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test('versioned API isolates Bearer authentication, scopes and existing route validation/apply/rollback',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-api-http-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const store=new Store(':memory:');let fail=false,applies=0;
 const supervisor={status:()=>({state:'running'}),setRoutes(...args){this._routes={devices:args[0],groups:args[1]};},async reapply(){applies++;return {ok:!fail,error:'Secret config data must never be echoed'};}};
 const server=createServer(store,{supervisor,inlineDelay:10,resourceFetch:async()=>new Response('socks5://192.0.2.8:1080#Subscribed')});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const request=async(path,method='GET',body,headers={})=>{const response=await fetch(base+'/api/'+path,{method,headers:{'content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
 try{
  const setup=await request('auth/setup','POST',{username:'admin',password}),cookie={cookie:setup.cookie,'x-csrf-token':setup.data.csrf};
  assert.equal((await request('auth/tokens','POST',{}, {cookie:setup.cookie})).status,403);
  const mint=async scopes=>(await request('auth/tokens','POST',{name:'Fixture',scopes,expiresAt:new Date(Date.now()+86400000).toISOString()},cookie)).data;
  const full=await mint(['read','gateways:write','rules:write']),read=await mint(['read']),rules=await mint(['rules:write']);
  const bearer={authorization:'Bearer '+full.token},reader={authorization:'Bearer '+read.token};
  assert.equal((await request('v1/health')).status,401);assert.equal((await request('v1/health','GET',undefined,cookie)).status,401);assert.equal((await request('profiles','GET',undefined,bearer)).status,401);
  assert.equal((await request('v1/health','GET',undefined,bearer)).status,200);
  assert.equal((await request('v1/openapi.json','GET',undefined,reader)).data.data.openapi,'3.1.0');
  assert.equal((await request('v1/health','GET',undefined,{authorization:'Bearer invalid'})).status,401);
  assert.equal((await request('v1/health','GET',undefined,{...bearer,origin:'https://hostile.example'})).status,403);
  assert.equal((await request('v1/health?token='+full.token,'GET',undefined,bearer)).status,400);
  assert.equal((await request('v1/users','GET',undefined,bearer)).status,404);assert.equal((await request('v1/rules','GET',undefined,{authorization:'Bearer '+rules.token})).status,403);
  assert.equal((await request('v1/gateways','POST',{value:'socks5://192.0.2.2:1080#Fixture'},reader)).status,403);assert.equal(store.events().find(event=>event.status===403 && event.action==='POST /api/profiles/import').actor,'admin');
  const imported=await request('v1/gateways','POST',{value:'socks5://192.0.2.2:1080#Fixture'},bearer);assert.equal(imported.status,201);assert.equal(imported.data.operation.state,'completed');const gateway=imported.data.data;
  const group=await request('v1/groups','POST',{name:'Fixture group',members:[gateway.id]},bearer);assert.equal(group.status,201);
  assert.equal((await request('v1/groups/'+group.data.data.id,'PUT',{name:'Cycle',members:[group.data.data.id]},bearer)).status,400);
  const auto=store.connectionGroups().find(row=>row.builtin);assert.ok(auto);assert.equal((await request('v1/groups/'+auto.id,'DELETE',undefined,bearer)).status,400);
  assert.equal((await request('v1/gateways/'+gateway.id,'PUT',{gatewayId:gateway.id},bearer)).status,400);
  const rule=await request('v1/rules/groups','POST',{name:'Fixture rule',entries:['example.com'],routeId:group.data.data.id},bearer);assert.equal(rule.status,201);assert.ok(applies>0);assert.equal(supervisor._routes.groups.find(row=>row.id===rule.data.data.id).routeId,group.data.data.id);
  const next=await request('v1/rules/groups','POST',{name:'Second',entries:['example.net'],routeId:gateway.id},bearer);assert.equal(next.status,201);const moved=await request('v1/rules/groups/'+next.data.data.id+'/move','POST',{targetId:rule.data.data.id,placement:'before'},bearer);assert.equal(moved.status,200);assert.equal(store.routeGroups()[0].id,next.data.data.id);
  fail=true;const before=JSON.stringify(store.routeGroups()),bad=await request('v1/rules/groups/'+rule.data.data.id,'PUT',{name:'Changed',entries:['changed.example'],routeId:group.data.data.id},bearer);assert.equal(bad.status,400);assert.equal(JSON.stringify(store.routeGroups()),before);assert.equal(bad.data.error.code,'invalid_request');assert.ok(!JSON.stringify(bad).includes('Secret config'));fail=false;
  const pending=await request('v1/rules/groups/'+rule.data.data.id+'/enabled','PUT',{enabled:false},bearer);assert.equal(pending.status,200);assert.equal(pending.data.operation.state,'pending');
  await new Promise(resolve=>setTimeout(resolve,60));const operation=await request('v1/operations/'+pending.data.operation.id,'GET',undefined,bearer);assert.equal(operation.data.data.state,'completed');assert.equal((await request('v1/operations/'+pending.data.operation.id,'GET',undefined,reader)).status,404);
  const preview=await request('v1/subscriptions/preview','POST',{name:'Fixture sub',url:'https://example.org/sub'},bearer);assert.equal(preview.status,200);const sub=await request('v1/subscriptions','POST',{token:preview.data.data.token,selected:preview.data.data.selected},bearer);assert.equal(sub.status,201);
  const detail=await request('v1/subscriptions/'+sub.data.data.id,'GET',undefined,reader);assert.equal(detail.status,200);const member=detail.data.data.records[0];assert.equal((await request('v1/gateways/'+member.profileId,'PUT',{name:'Forbidden'},bearer)).status,409);
  assert.equal((await request('v1/rules','GET',undefined,reader)).status,200);
  assert.ok(!JSON.stringify(store.events()).includes(full.token));
  const viewer=await new Auth(store.db).create({username:'viewer',password,role:'viewer'}),limited=new ApiTokens(store.db).create(viewer,{name:'Viewer',scopes:['read'],expiresAt:new Date(Date.now()+86400000).toISOString()});assert.equal((await request('v1/subscriptions','GET',undefined,{authorization:'Bearer '+limited.token})).status,403);
  assert.equal((await request('auth/tokens/'+full.id,'DELETE',undefined,cookie)).status,200);assert.equal((await request('v1/health','GET',undefined,bearer)).status,401);
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
});
test('operation outcomes are retained when later batches run and pending work is interrupted at restart',()=>{
 const store=new Store(':memory:');try{const ops=new ApiOperations(store.db),apply={state:'pending',revision:1,instance:'first'},first=ops.create('token',apply);ops.settle({...apply,state:'error'});assert.equal(ops.get('token',first.id,{...apply,state:'applied',revision:2}).state,'failed');const second=ops.create('token',{...apply,revision:3});assert.equal(new ApiOperations(store.db).get('token',second.id,apply).state,'interrupted');}finally{store.close();}
});

test('OpenAPI covers every public operation and resolves component schemas',()=>{
 assert.equal(spec.openapi,'3.1.0');for(const [path,methods] of Object.entries(spec.paths))for(const method of Object.keys(methods)){if(!['/openapi.json','/operations/{id}'].includes(path))assert.ok(publicRoute(method.toUpperCase(),path.replaceAll('{id}','fixture')),method+' '+path);}
 const visit=value=>{if(!value || typeof value!=='object')return;if(value.$ref){const parts=value.$ref.slice(2).split('/');let target=spec;for(const part of parts)target=target?.[part];assert.ok(target,value.$ref);}for(const child of Object.values(value))visit(child);};visit(spec);
});

test('token persistence across database reopen, dynamic token-holder permissions and invalid scopes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-api-restart-')),path=join(dir,'state.sqlite');let store=new Store(path);
 try{
  const auth=new Auth(store.db);await auth.create({username:'systemowner',password},true);const holder=await auth.create({username:'tokenholder',password,role:'admin'});await auth.create({username:'otheradmin',password,role:'admin'});
  const tokens=new ApiTokens(store.db),input={name:'Restart test',scopes:['read','rules:write'],expiresAt:new Date(Date.now()+86400000).toISOString()},created=tokens.create(holder,input);
  store.close();store=new Store(path);const resumed=new ApiTokens(store.db);assert.equal(resumed.authenticate('bearer '+created.token).id,holder.id);assert.equal(resumed.list(holder).length,1);
  const current=new Auth(store.db);current.update(holder.id,{role:'viewer'});assert.deepEqual(resumed.authenticate('Bearer '+created.token).scopes,['read']);current.update(holder.id,{disabled:true});assert.equal(resumed.authenticate('Bearer '+created.token),null);
  for(const role of ['unknown','__proto__','constructor'])assert.deepEqual(apiScopes(role),[]);
  for(const scopes of [[],['users:write'],['read','users:write'],null])assert.throws(()=>resumed.create({id:holder.id,role:'viewer'},{...input,scopes}),{status:403});
  for(const name of ['', ' ', 'x'.repeat(81)])assert.throws(()=>resumed.create({id:holder.id,role:'admin'},{...input,name}),{status:400});
  assert.throws(()=>resumed.create({id:holder.id,role:'admin'},{...input,expiresAt:new Date(Date.now()+366*86400000).toISOString()}),{status:400});
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('operation expiry is enforced on reads even when no further mutations occur',()=>{
 const store=new Store(':memory:');try{const operations=new ApiOperations(store.db),operation=operations.create('token');store.db.prepare('UPDATE api_operations SET created_at=? WHERE id=?').run(Date.now()-8*86400000,operation.id);assert.equal(operations.get('token',operation.id),null);}finally{store.close();}
});
