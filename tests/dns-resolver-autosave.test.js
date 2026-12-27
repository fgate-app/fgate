import test from 'node:test';
import assert from 'node:assert/strict';
import {ref} from 'vue';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {applyDnsSettings,dnsResolverListSettings} from '../server/dns-apply.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
import {editDnsResolverList} from '../web/src/lib/dns-resolver-editor.js';

const copy=value=>structuredClone(value);
const entry={url:'https://dns.google/dns-query',via:'DIRECT'};
const lists=['nameservers','fallback','defaultNameservers','proxyServerNameservers'];
const pending=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};

test('resolver updates validate one explicit list without resetting other persisted options',()=>{
 const initial={...copy(defaultDnsSettings),cacheAlgorithm:'arc',preferH3:true};
 for(const list of lists){const entries=list==='defaultNameservers'?['9.9.9.9']:[entry],next=dnsResolverListSettings(initial,{list,entries});assert.deepEqual(next[list],entries);for(const key of Object.keys(initial).filter(key=>key!==list))assert.deepEqual(next[key],initial[key],key);}
 for(const input of [null,[],{}, {list:'constructor',entries:[]},{list:'enhancedMode',entries:[]},{list:'fallback',entries:null},{list:'fallback',entries:[],ipv6:true},{list:'nameservers',entries:[]},{list:'defaultNameservers',entries:['not-an-ip']},{list:'fallback',entries:[{url:'file:///etc/passwd'}]}])assert.throws(()=>dnsResolverListSettings(initial,input));
});

test('resolver autosave preserves manually stopped DNS services',async()=>{
 const store=new Store(':memory:');let starts=0;
 const supervisor={status:()=>({state:'stopped'}),apply:async()=>{starts++;return {ok:true};}},filter={status:()=>({state:'stopped'}),ensure:async()=>{starts++;return {ok:true};}};
 try{const input=dnsResolverListSettings(store.dnsSettings(),{list:'fallback',entries:[entry]});const result=await applyDnsSettings(store,{supervisor,filter,save:true,input,preserveStopped:true});assert.equal(result.status,200);assert.equal(starts,0);assert.deepEqual(store.dnsSettings().fallback,[entry]);assert.equal(result.data.engine.state,'stopped');}finally{store.close();}
});

test('normalized resolver no-op skips route expansion, engine/filter work and database writes',async()=>{
 let reads=0;const forbidden=()=>{throw Error('No work expected');},settings=copy(defaultDnsSettings);
 const store={dnsSettings:()=>{reads++;return settings;},routeGroups:forbidden,updateDnsSettings:forbidden};
 const supervisor={status:()=>({state:'error'}),apply:forbidden},filter={status:()=>({state:'stopped'}),ensure:forbidden};
 const entries=settings.nameservers.map(row=>({url:' '+row.url+' '}));
 const result=await applyDnsSettings(store,{supervisor,filter,save:true,resolverList:{list:'nameservers',entries},preserveStopped:true});
 assert.equal(result.status,200);assert.equal(reads,1);assert.deepEqual(result.data.settings,settings);assert.equal(result.data.engine.state,'error');assert.equal(result.data.filter.state,'stopped');
});

test('explicit general Save and Apply still apply unchanged settings',async()=>{
 const store=new Store(':memory:');let applies=0,ensures=0;
 const supervisor={status:()=>({state:'running'}),apply:async()=>{applies++;return {ok:true};}},filter={status:()=>({state:'running'}),ensure:async()=>{ensures++;return {ok:true};}};
 try{assert.equal((await applyDnsSettings(store,{supervisor,filter,save:true,input:store.dnsSettings()})).status,200);assert.equal((await applyDnsSettings(store,{supervisor,filter})).status,200);assert.equal(applies,2);assert.equal(ensures,2);}finally{store.close();}
});

test('failed DNS application never commits a resolver list and filter failure restores the previous engine configuration',async()=>{
 const store=new Store(':memory:'),before=store.dnsSettings(),input=dnsResolverListSettings(before,{list:'fallback',entries:[entry]});const applied=[];let failEngine=true;
 const supervisor={status:()=>({state:'running'}),apply:async settings=>{applied.push(settings);return {ok:!failEngine,error:'Fixture rejection'};}},filter={status:()=>({state:'error'}),ensure:async()=>({ok:false})};
 try{
  assert.equal((await applyDnsSettings(store,{supervisor,filter,save:true,input,preserveStopped:true})).status,502);assert.deepEqual(store.dnsSettings(),before);
  failEngine=false;applied.length=0;const result=await applyDnsSettings(store,{supervisor,filter,save:true,input,preserveStopped:true});assert.equal(result.status,502);assert.deepEqual(applied,[input,before]);assert.deepEqual(store.dnsSettings(),before);
 }finally{store.close();}
});

test('reactive list save preserves general form drafts and applies only the confirmed list',async()=>{
 const settings=ref(copy(defaultDnsSettings)),gate=pending(),calls=[];
 const task=editDnsResolverList(()=>settings.value,async(path,options)=>{calls.push({path,body:JSON.parse(options.body)});return gate.promise;},'fallback',rows=>[...rows,entry]);
 assert.equal(settings.value.fallback.length,defaultDnsSettings.fallback.length+1);settings.value.fakeIpRange='unfinished draft';settings.value.cacheAlgorithm='arc';
 const response={settings:{...copy(defaultDnsSettings),fallback:[entry]},engine:{state:'running'}};gate.resolve(response);assert.equal(await task,response);assert.deepEqual(calls,[{path:'dns/resolvers',body:{list:'fallback',entries:[...defaultDnsSettings.fallback,entry]}}]);assert.deepEqual(settings.value.fallback,[entry]);assert.equal(settings.value.fakeIpRange,'unfinished draft');assert.equal(settings.value.cacheAlgorithm,'arc');
 const noop=await editDnsResolverList(()=>settings.value,()=>{throw Error('No request expected');},'fallback',rows=>rows);assert.equal(noop,null);
});

test('resolver save rolls back only its own optimistic list and leaves a reloaded model intact',async()=>{
 const model=ref(copy(defaultDnsSettings));let gate=pending();const failure=Error('Fixture unavailable');
 const request=async()=>{await gate.promise;throw failure;};
 const first=editDnsResolverList(()=>model.value,request,'fallback',()=>[entry]);model.value.cacheAlgorithm='arc';gate.resolve();await assert.rejects(first,error=>error===failure);assert.deepEqual(model.value.fallback,defaultDnsSettings.fallback);assert.equal(model.value.cacheAlgorithm,'arc');
 gate=pending();const second=editDnsResolverList(()=>model.value,request,'fallback',()=>[entry]);model.value={...copy(defaultDnsSettings),fallback:[{url:'tls://dns.quad9.net',via:''}]};gate.resolve();await assert.rejects(second);assert.deepEqual(model.value.fallback,[{url:'tls://dns.quad9.net',via:''}]);
});

test('resolver list API enforces auth/CSRF and persists all four lists independently',async()=>{
 const store=new Store(':memory:'),applied=[];let holdNext=false;const entered=pending(),release=pending();
 const supervisor={status:()=>({state:'running'}),apply:async settings=>{if(holdNext){holdNext=false;entered.resolve();await release.promise;}applied.push(settings);return {ok:true};}};
 const server=createServer(store,{supervisor});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/';let headers={'Content-Type':'application/json'};
 const call=(path,method='GET',body,extra=headers)=>fetch(base+path,{method,headers:extra,...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  const payload={list:'fallback',entries:[entry]};assert.equal((await call('dns/resolvers','PUT',payload)).status,401);
  const setup=await call('auth/setup','POST',{username:'admin',password:'Fixture password 12345'}),session=await setup.json();headers={...headers,Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
  assert.equal((await call('dns/resolvers','PUT',payload,{...headers,'X-CSRF-Token':''})).status,403);
  await call('users','POST',{username:'viewer',password:'Fixture password 12345',role:'viewer'});const login=await call('auth/login','POST',{username:'viewer',password:'Fixture password 12345'}),viewer=await login.json();assert.equal((await call('dns/resolvers','PUT',payload,{'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':viewer.csrf})).status,403);
  for(const list of lists){
   const before=store.dnsSettings(),entries=list==='defaultNameservers'?['9.9.9.9']:[entry];const result=await call('dns/resolvers','PUT',{list,entries});assert.equal(result.status,200);assert.deepEqual((await result.json()).settings[list],entries);
   for(const key of Object.keys(before).filter(key=>key!==list))assert.deepEqual(store.dnsSettings()[key],before[key]);
  }
  assert.equal((await call('dns/resolvers','PUT',{list:'nameservers',entries:[]})).status,400);assert.equal((await call('dns/resolvers','PUT',{list:'fallback',entries:[],cacheAlgorithm:'arc'})).status,400);
  const saved=(await(await call('dns')).json()).settings;assert.deepEqual(saved.fallback,[entry]);assert.deepEqual(saved.defaultNameservers,['9.9.9.9']);
  const count=applied.length;assert.equal((await call('dns/resolvers','PUT',{list:'proxyServerNameservers',entries:[entry]})).status,200);assert.equal(applied.length,count,'a repeated HTTP request does not reload the engine');
  const fallback={url:'tls://fallback.resolver.test',via:''},proxy={url:'tls://proxy.resolver.test',via:''};holdNext=true;let reads=0;const read=store.dnsSettings.bind(store);store.dnsSettings=()=>{reads++;return read();};
  const first=call('dns/resolvers','PUT',{list:'fallback',entries:[fallback]});await entered.promise;
  const received=pending();server.once('request',request=>request.once('end',()=>received.resolve()));
  const second=call('dns/resolvers','PUT',{list:'proxyServerNameservers',entries:[proxy]});await received.promise;await new Promise(setImmediate);
  assert.equal(reads,1,'a waiting request must not read a stale settings snapshot');release.resolve();
  assert.deepEqual((await Promise.all([first,second])).map(response=>response.status),[200,200]);assert.equal(reads,2);assert.deepEqual(store.dnsSettings().fallback,[fallback]);assert.deepEqual(store.dnsSettings().proxyServerNameservers,[proxy]);assert.deepEqual(applied.at(-1).fallback,[fallback],'the queued update merges against the newly committed configuration');
 }finally{release.resolve();await new Promise(resolve=>server.close(resolve));store.close();}
});
