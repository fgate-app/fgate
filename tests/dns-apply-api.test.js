import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';

function deferred(){let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};}
async function fixture(supervisor,work){
 const store=new Store(':memory:'),server=createServer(store,{supervisor});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{
  const setup=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'DNS concurrency fixture 12345'})}),session=await setup.json();
  const headers={'Content-Type':'application/json',Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
  await work({store,server,request:(path,method,body)=>fetch(base+path,{method,headers,body:JSON.stringify(body)})});
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();}
}

test('DNS retry waits for a pending save and applies the newly committed settings',async()=>{
 const entered=deferred(),release=deferred(),received=deferred(),modes=[];
 const supervisor={status:()=>({state:'running'}),apply:async settings=>{modes.push(settings.enhancedMode);if(modes.length===1){entered.resolve();await release.promise;}return {ok:true};}};
 await fixture(supervisor,async({store,server,request})=>{
  server.on('request',req=>{if(req.url==='/api/dns/apply')received.resolve();});
  const save=request('dns','PUT',{...defaultDnsSettings,enhancedMode:'redir-host'});
  try{
   await entered.promise;assert.equal(store.dnsSettings().enhancedMode,'fake-ip');
   const retry=request('dns/apply','POST',{});await received.promise;
   assert.deepEqual(modes,['redir-host']);release.resolve();
   assert.equal((await save).status,200);assert.equal((await retry).status,200);
   assert.deepEqual(modes,['redir-host','redir-host']);assert.equal(store.dnsSettings().enhancedMode,'redir-host');
  }finally{release.resolve();await save;}
 });
});

test('network stop cannot overtake a pending DNS application',async()=>{
 const entered=deferred(),release=deferred(),received=deferred(),calls=[];
 const store=new Store(':memory:');
 const supervisor={status:()=>({state:'running'}),apply:async()=>{calls.push('dns');entered.resolve();await release.promise;return {ok:true};}};
 const server=createServer(store,{supervisor,networkStop:async()=>{calls.push('stop');return {ok:true};}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{
  const response=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Network concurrency fixture 12345'})}),session=await response.json(),headers={'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
  server.on('request',req=>{if(req.url==='/api/network/stop')received.resolve();});
  const saving=fetch(base+'dns',{method:'PUT',headers,body:JSON.stringify(defaultDnsSettings)});await entered.promise;
  const stopping=fetch(base+'network/stop',{method:'POST',headers,body:'{}'});await received.promise;
  assert.deepEqual(calls,['dns']);release.resolve();assert.equal((await saving).status,200);assert.equal((await stopping).status,200);assert.deepEqual(calls,['dns','stop']);
 }finally{release.resolve();await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();}
});
