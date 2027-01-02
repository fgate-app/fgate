import {vgc} from './fixtures/vgc.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ApiTokens,apiScopes} from '../server/api-tokens.js';
import {createServer} from '../server/index.js';
import {publicResult,publicRoute} from '../server/public-api.js';
import {defaultSectionAccess} from '../shared/section-access.js';
import {subscriptionIntervals} from '../shared/subscription-intervals.js';
import spec from '../server/public-api.openapi.json' with {type:'json'};

async function fixture(run){
 const dir=mkdtempSync(join(tmpdir(),'fg-api-extensions-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const store=new Store(':memory:'),auth=new Auth(store.db),owner=await auth.create({username:'owner',password:'API extension fixture password'},true),tokens=new ApiTokens(store.db);
 let applies=0,leases=0,fail=false,stopped=false,dnsApplies=0,leaseFailure=false,downloads=0,resource='socks5://192.0.2.8:1080#Subscribed';
 const supervisor={status:()=>({state:stopped?'stopped':'running'}),setRoutes(){},reapply:async()=>{applies++;return {ok:!fail,error:'Private fixture configuration'};},apply:async()=>{dnsApplies++;return {ok:!fail,error:'Private fixture configuration'};}};
 const server=createServer(store,{supervisor,inlineDelay:5,clientLeasesApply:async()=>{leases++;if(leaseFailure){leaseFailure=false;throw Error('Private helper fixture');}},resourceFetch:async(url)=>{downloads++;if(typeof resource==='function')return resource(url);if(resource instanceof Error)throw resource;return new Response(resource);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const mint=(scopes,user=owner)=>tokens.create(user,{name:'Fixture',scopes,expiresAt:new Date(Date.now()+86400000).toISOString()}).token;
 const full=mint(['read','gateways:write','rules:write','clients:write','dns:write']);
 async function request(path,method='GET',body,token=full){const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1'+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,...await response.json()};}
 try{await run({store,auth,tokens,mint,request,owner,full,counts:()=>({applies,leases,dnsApplies,downloads}),fail:value=>{fail=value;},stop:()=>{stopped=true;},failLeases:()=>{leaseFailure=true;},resource:value=>{resource=value;}});}
 finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}

test('public bulk routes reuse single-apply mutation and rollback for every routing table',()=>fixture(async f=>{
 const {store,request}=f,direct=store.profiles().find(p=>p.engine==='direct');
 const gateways=[];for(const name of ['A','B']){const result=await request('/gateways','POST',{value:'socks5://192.0.2.10:1080#'+name});assert.equal(result.status,201);gateways.push(result.data);}
 const before=f.counts().applies;
 assert.equal((await request('/gateways/bulk','POST',{ids:gateways.map(p=>p.id),action:'disable'})).status,200);assert.equal(f.counts().applies,before+1);
 assert.equal((await request('/gateways/bulk','POST',{ids:gateways.map(p=>p.id),action:'disable'})).status,200);assert.equal(f.counts().applies,before+1);
 f.fail(true);const bad=await request('/gateways/bulk','POST',{ids:gateways.map(p=>p.id),action:'enable'});assert.equal(bad.status,400);assert.ok(gateways.every(p=>!store.profileSnapshot(p.id).profile.enabled));assert.ok(!JSON.stringify(bad).includes('Private'));f.fail(false);
 assert.equal((await request('/gateways/bulk','POST',{ids:[direct.id],action:'disable'})).status,400);
 for(const body of [{ids:[],action:'delete'},{ids:[gateways[0].id,gateways[0].id],action:'delete'},{ids:['../unsafe'],action:'delete'},{ids:[gateways[0].id],action:'unpin'},{ids:[gateways[0].id],action:'delete',extra:true},{ids:Array.from({length:1001},(_,i)=>'id'+i),action:'disable'}])assert.equal((await request('/gateways/bulk','POST',body)).status,400);
 assert.equal((await request('/gateways/bulk','POST',{ids:[gateways[0].id,'missing'],action:'delete'})).status,409);assert.ok(store.profileSnapshot(gateways[0].id));
 const group=(await request('/groups','POST',{name:'Batch group',members:[gateways[0].id]})).data;
 assert.equal((await request('/groups/bulk','POST',{ids:[group.id],action:'disable'})).status,200);
 assert.equal((await request('/groups/bulk','POST',{ids:['builtin-auto'],action:'delete'})).status,400);
 const rules=[['groups',{name:'Domain',entries:['example.org'],routeId:direct.id}],['devices',{name:'Device',identifier:'192.0.2.41',routeId:direct.id}],['locals',{alias:'fixture.home',target:'192.0.2.12'}]];
 for(const [kind,input] of rules){const created=await request('/rules/'+kind,'POST',input);assert.equal(created.status,201,JSON.stringify(created));const id=created.data.id;
  for(const action of ['disable','enable','delete'])assert.equal((await request('/rules/'+kind+'/bulk','POST',{ids:[id],action})).status,200,kind+':'+action);
 }
 assert.equal((await request('/rules/locals/bulk','POST',{ids:['system-fgate-home'],action:'disable'})).status,200);assert.equal(store.systemLocalNameEnabled(),false);
 assert.equal((await request('/rules/locals/bulk','POST',{ids:['system-fgate-home'],action:'delete'})).status,400);
 const local=(await request('/rules')).data.locals.find(r=>r.id==='system-fgate-home');assert.equal(local.system,true);
 assert.equal((await request('/rules/locals/system-fgate-home/enabled','PUT',{enabled:true})).status,200);
 assert.equal((await request('/groups/bulk','POST',{ids:[group.id],action:'delete'})).status,200);
 assert.equal((await request('/gateways/bulk','POST',{ids:gateways.map(p=>p.id),action:'delete'})).status,200);
}));

test('new scopes are explicit, respect live section access and do not broaden old tokens',()=>fixture(async f=>{
 const body={ids:['missing'],action:'unpin'},dns={list:'fallback',entries:[]},read=f.mint(['read']),legacy=f.mint(['read','gateways:write','rules:write']);
 for(const [path,method,value] of [['/clients/bulk','POST',body],['/dns/resolvers','PUT',dns],['/gateways/bulk','POST',{ids:['missing'],action:'disable'}]]){
  assert.equal((await f.request(path,method,value,null)).status,401);
  assert.equal((await f.request(path,method,value,read)).status,403);
 }
 assert.equal((await f.request('/clients/bulk','POST',body,legacy)).status,403);assert.equal((await f.request('/dns/resolvers','PUT',dns,legacy)).status,403);
 assert.deepEqual(apiScopes('operator'),['read','gateways:write']);assert.deepEqual(apiScopes('viewer'),['read']);
 const user=await f.auth.create({username:'restricted',password:'API extension fixture password',role:'admin'}),token=f.mint(['read','dns:write','clients:write','rules:write','gateways:write'],user);
 const access=defaultSectionAccess('admin');for(const id of ['clients','settings','gateways','rules'])access[id]={view:false,edit:false};f.auth.update(user.id,{sectionAccess:access});
 for(const [path,method,value] of [['/clients','GET'],['/dns','GET'],['/clients/bulk','POST',body],['/dns/resolvers','PUT',dns],['/rules/groups/bulk','POST',{ids:['missing'],action:'delete'}],['/subscriptions/bulk','POST',{ids:['missing'],action:'refresh'}]])assert.equal((await f.request(path,method,value,token)).status,403,path);
 f.auth.update(user.id,{role:'operator'});assert.deepEqual(f.tokens.authenticate('Bearer '+token).scopes,['read','gateways:write']);
}));

test('public client list provides eligible IDs; unpin uses helper once and rolls back failure',()=>fixture(async f=>{
 const client={mac:'02:00:00:00:00:71',ip:'192.0.2.71',hostname:'Pinned fixture'};f.store.saveClientSettings({...client,trackState:true});
 const read=f.mint(['read']),clients=(await f.request('/clients','GET',undefined,read)).data.clients,row=clients.find(r=>r.mac===client.mac);assert.equal(row.bulkId,'client-020000000071');
 f.failLeases();const bad=await f.request('/clients/bulk','POST',{ids:[row.bulkId],action:'unpin'});assert.equal(bad.status,400);assert.ok(!JSON.stringify(bad).includes('Private'));assert.equal(f.store.staticLeases().length,1);assert.equal(f.counts().leases,2);
 const result=await f.request('/clients/bulk','POST',{ids:[row.bulkId],action:'unpin'});assert.equal(result.status,200);assert.deepEqual(result.data.succeeded,[row.bulkId]);assert.equal(f.counts().leases,3);assert.equal(f.store.staticLeases().length,0);assert.equal(f.store.deviceTracking().length,1);
 assert.equal((await f.request('/clients/bulk','POST',{ids:[row.bulkId],action:'unpin'})).status,409);
 assert.deepEqual(publicResult('/api/clients',{clients:[{...client,staticIp:client.ip,remote:true,password:'Private'},{ip:'192.0.2.9',transit:true,staticIp:client.ip},{...client,staticIp:null}]}).clients.map(r=>r.bulkId),[null,null,null]);
 assert.ok(!JSON.stringify(publicResult('/api/clients',{clients:[{...client,password:'Private'}]})).includes('Private'));
}));

test('public DNS saves each list independently, keeps manual stop, skips no-op and rejects failure',()=>fixture(async f=>{
 assert.equal((await f.request('/dns')).status,200);
 const dnsOnly=f.mint(['dns:write']);assert.equal((await f.request('/dns','GET',undefined,dnsOnly)).status,403);
 const entry={url:'tls://dns.quad9.net',via:''};
 for(const list of ['nameservers','fallback','defaultNameservers','proxyServerNameservers']){
  const before=f.store.dnsSettings(),entries=list==='defaultNameservers'?['9.9.9.9']:[entry],result=await f.request('/dns/resolvers','PUT',{list,entries},dnsOnly);assert.equal(result.status,200);assert.deepEqual(result.data.settings[list],entries);
  for(const key of Object.keys(before).filter(k=>k!==list))assert.deepEqual(f.store.dnsSettings()[key],before[key]);
  const calls=f.counts().dnsApplies;assert.equal((await f.request('/dns/resolvers','PUT',{list,entries},dnsOnly)).status,200);assert.equal(f.counts().dnsApplies,calls);
 }
 const before=f.store.dnsSettings();f.fail(true);assert.equal((await f.request('/dns/resolvers','PUT',{list:'fallback',entries:[]})).status,502);assert.deepEqual(f.store.dnsSettings(),before);f.fail(false);f.stop();const calls=f.counts().dnsApplies;
 assert.equal((await f.request('/dns/resolvers','PUT',{list:'fallback',entries:[]})).status,200);assert.equal(f.counts().dnsApplies,calls);
 for(const body of [{list:'nameservers',entries:[]},{list:'unknown',entries:[]},{list:'fallback',entries:[],fakeIpRange:'192.0.2.1/24'}])assert.equal((await f.request('/dns/resolvers','PUT',body)).status,400);
}));

test('public subscription bulk refresh deduplicates sources, sanitizes partial failures and preserves unchanged routes',()=>fixture(async f=>{
 const save=async name=>{const preview=await f.request('/subscriptions/preview','POST',{name,url:'https://example.org/sub/'+name,intervalHours:3});assert.equal(preview.status,200);return (await f.request('/subscriptions','POST',{token:preview.data.token,selected:preview.data.selected})).data;};
 f.resource('socks5://192.0.2.8:1080#Subscribed\nsocks5://192.0.2.9:1080#Second');const sub=await save('one'),second=await save('two'),detail=(await f.request('/subscriptions/'+sub.id)).data;assert.equal(detail.intervalHours,3);
 const before=f.counts().applies,refresh=await f.request('/subscriptions/'+sub.id+'/refresh','POST',{});assert.equal(refresh.status,200);assert.equal(refresh.data.changed,false);assert.equal(f.counts().applies,before);
 const downloads=f.counts().downloads;assert.equal((await f.request('/gateways/bulk','POST',{ids:detail.records.map(r=>r.profileId),action:'refresh'})).status,200);assert.equal(f.counts().downloads,downloads+1);assert.equal(f.counts().applies,before);
 for(const action of ['disable','enable'])assert.equal((await f.request('/subscriptions/bulk','POST',{ids:[sub.id],action})).status,200);
 f.resource(url=>{if(String(url).endsWith('/two'))throw Error('Private URL https://secret.example/token');return new Response('socks5://192.0.2.8:1080#Subscribed\nsocks5://192.0.2.9:1080#Second');});const result=await f.request('/subscriptions/bulk','POST',{ids:[sub.id,second.id],action:'refresh'});assert.equal(result.status,200);assert.deepEqual(result.data.succeeded,[sub.id]);assert.equal(result.data.failed.length,1);assert.equal(result.data.failed[0].error.code,'operation_failed');assert.ok(!JSON.stringify(result).includes('secret.example'));
 const count=f.store.profiles().length;assert.equal((await f.request('/subscriptions/bulk','POST',{ids:[sub.id,second.id],action:'delete'})).status,200);assert.equal(f.store.profiles().length,count);
}));

test('public contract includes new methods, correct intervals and safe bulk response schemas',()=>{
 for(const [name,schema]of Object.entries(spec.components.schemas))if(schema.properties?.intervalHours?.enum)assert.deepEqual(schema.properties.intervalHours.enum,subscriptionIntervals,name);
 for(const [method,path,scope]of [['POST','/clients/bulk','clients:write'],['PUT','/dns/resolvers','dns:write'],['POST','/rules/locals/bulk','rules:write'],['POST','/gateways/bulk','gateways:write']])assert.equal(publicRoute(method,path).scope,scope);
 const safe=publicResult('/api/profiles/bulk',{succeeded:['a'],failed:[{id:'b',error:'Private traceback'}]});assert.equal(safe.failed[0].error.code,'operation_failed');assert.equal(typeof safe.failed[0].error.message,'string');
});

test('public API imports VGC as ordinary gateways and refuses VGC subscription URLs without downloads',()=>fixture(async f=>{
 const result=await f.request('/gateways','POST',{value:'https://example.com/'+vgc()});
 assert.equal(result.status,201,JSON.stringify(result));assert.equal(result.data.profiles.length,3);
 const before=f.counts().downloads;const rejected=await f.request('/subscriptions/preview','POST',{name:'Fixture',url:'https://example.com/'+vgc()});
 assert.equal(rejected.status,400);assert.equal(f.counts().downloads,before);
}));
