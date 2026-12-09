import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';

test('one network action applies and persists settings, while rejected changes keep the saved configuration', async () => {
  const store = new Store(':memory:');
  const interfaces = [{name:'eth0',type:'ethernet',carrier:true},{name:'wlan0',type:'wifi',state:'up',carrier:true}];
  const original = {uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'original',password:'testpass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};
  store.updateNetworkSettings(original,interfaces);
  let rejected = false, applied;
  const server = createServer(store, {interfaces:()=>interfaces, networkApply:async setup=>{applied=setup;return rejected?{ok:false,error:'helper rejected'}:{ok:true};},zapretApply:async()=>({ok:true})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/api/';
  try {
    const login=await fetch(url+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'fixture password 12345'})});
    const session=await login.json();
    const headers={'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
    const draft=structuredClone(original);draft.client.ssid='new network';
    const response=await fetch(url+'network/apply',{method:'POST',headers,body:JSON.stringify(draft)});
    assert.equal(response.status,200);assert.equal(applied.client.ssid,'new network');assert.equal(store.networkSettings().client.ssid,'new network');
    rejected=true;draft.client.ssid='rejected network';
    const failed=await fetch(url+'network/apply',{method:'POST',headers,body:JSON.stringify(draft)});
    assert.equal(failed.status,502);assert.equal(store.networkSettings().client.ssid,'new network');
    const saved=await(await fetch(url+'network',{headers})).json();assert.equal(saved.setup.client.ssid,'new network');
  } finally {await new Promise(resolve=>server.close(resolve));store.close();}
});

test('transit apply backs up the old configuration and rolls back helper, routes and database together',async()=>{
 const {mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const directory=mkdtempSync(join(tmpdir(),'fg-transit-api-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=directory;
 const store=new Store(':memory:'),interfaces=[{name:'eth0',type:'ethernet',addresses:['192.168.1.86/24']},{name:'wlan0',type:'wifi',addresses:[]}];
 const original={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'Own network',password:'testpass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};store.updateNetworkSettings(original,interfaces);
 const calls=[];let fail=false;
 const supervisor={lanSubnets:['10.20.0.1/24'],_routes:{},status:()=>({state:'running'}),setRoutes(devices,groups,profiles,configs,connectionGroups,transit){this._routes={devices,groups,profiles,configs,connectionGroups,transit};},reapply:async()=>{if(fail){fail=false;return {ok:false,error:'Fixture engine rejection'};}return {ok:true};}};
 const server=createServer(store,{supervisor,interfaces:()=>interfaces,networkApply:async setup=>{assert.equal(supervisor._routes.transit?.enabled,setup.transit?.enabled,'engine policy must be ready before capture');calls.push(setup);return {ok:true};},zapretApply:async()=>({ok:true})});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{
  const login=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Transit fixture 12345'})}),session=await login.json(),headers={'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
  const draft={...original,transit:{enabled:true,interface:'eth0',subnets:['192.168.1.0/24'],returnGateway:'192.168.1.1',routeId:'builtin-auto'}};
  fail=true;const denied=await fetch(base+'network/apply',{method:'POST',headers,body:JSON.stringify(draft)});assert.equal(denied.status,400);assert.equal(calls.length,0,'rejected engine policy must not activate capture');assert.equal(store.networkSettings().transit.enabled,false);assert.deepEqual(supervisor.lanSubnets,['10.20.0.1/24']);
  const response=await fetch(base+'network/apply',{method:'POST',headers,body:JSON.stringify(draft)});assert.equal(response.status,200);assert.ok((await response.json()).backupId);assert.equal(store.networkSettings().transit.enabled,true);assert.equal(supervisor._routes.transit.enabled,true);
  const {ConfigurationBackups}=await import('../server/configuration-backup.js');assert.equal(new ConfigurationBackups(store).list().length,2);
  const unknown=await fetch(base+'network/apply',{method:'POST',headers,body:JSON.stringify({...draft,transit:{...draft.transit,routeId:'missing'}})});assert.equal(unknown.status,400);assert.equal(calls.length,1);
 }finally{await new Promise(r=>server.close(r));store.close();if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(directory,{recursive:true,force:true});}
});

test('a later saved network record waits for a failed apply and is not overwritten by rollback',async()=>{
 const store=new Store(':memory:'),interfaces=[{name:'eth0',type:'ethernet'},{name:'wlan0',type:'wifi'}],original={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'Before',password:'fixturepass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};
 store.updateNetworkSettings(original,interfaces);let release,entered,seen;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r),putSeen=new Promise(r=>seen=r);let calls=0;
 const server=createServer(store,{interfaces:()=>interfaces,networkApply:async()=>{if(++calls===1){entered();await gate;return {ok:false,error:'Fixture apply rejection'};}return {ok:true};},zapretApply:async()=>({ok:true})});server.on('request',req=>{if(req.method==='PUT' && req.url==='/api/network')seen();});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{const response=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Concurrent fixture 12345'})}),session=await response.json(),headers={'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};const applying={...original,client:{...original.client,ssid:'Applying'}},saved={...original,client:{...original.client,ssid:'Saved later'}};
 const apply=fetch(base+'network/apply',{method:'POST',headers,body:JSON.stringify(applying)});await started;const save=fetch(base+'network',{method:'PUT',headers,body:JSON.stringify(saved)});await putSeen;assert.equal(store.networkSettings().client.ssid,'Applying');release();assert.equal((await apply).status,502);assert.equal((await save).status,200);assert.equal(store.networkSettings().client.ssid,'Saved later');
 }finally{release();await new Promise(r=>server.close(r));await server.cleanup;store.close();}
});

test('network stop waits for an in-flight apply instead of being undone by it',async()=>{
 const store=new Store(':memory:'),interfaces=[{name:'eth0',type:'ethernet'},{name:'wlan0',type:'wifi'}],settings={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'Fixture',password:'fixturepass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};store.updateNetworkSettings(settings,interfaces);
 let release,entered,seen;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r),stopSeen=new Promise(r=>seen=r),calls=[];
 const server=createServer(store,{interfaces:()=>interfaces,networkApply:async()=>{calls.push('apply');entered();await gate;return {ok:true};},networkStop:async()=>{calls.push('stop');return {ok:true};},zapretApply:async()=>({ok:true})});server.on('request',req=>{if(req.url==='/api/network/stop')seen();});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{const response=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Concurrent fixture 12345'})}),session=await response.json(),headers={'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};const applying=fetch(base+'network/apply',{method:'POST',headers,body:JSON.stringify(settings)});await started;const stopping=fetch(base+'network/stop',{method:'POST',headers,body:'{}'});await stopSeen;assert.deepEqual(calls,['apply']);release();assert.equal((await applying).status,200);assert.equal((await stopping).status,200);assert.deepEqual(calls,['apply','stop']);}finally{release();await new Promise(r=>server.close(r));await server.cleanup;store.close();}
});

test('saving a future network configuration does not change active policy or release its gateway reference',async()=>{
 const {applyRoutesIfReady}=await import('../server/route-runtime.js'),store=new Store(':memory:'),interfaces=[{name:'eth0',type:'ethernet',addresses:['192.168.1.86/24']},{name:'wlan0',type:'wifi'}],profile=store.importProfile({value:'socks5://proxy.example:1080#Active transit'}),settings={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'Fixture',password:'fixturepass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'},transit:{enabled:true,mode:'auto',interface:'eth0',subnets:[],returnGateway:'192.168.1.1',routeId:profile.id}};store.updateNetworkSettings(settings,interfaces);
 const supervisor={status:()=>({state:'running'}),setRoutes(devices,groups,profiles,configs,connectionGroups,transit){this._routes={devices,groups,profiles,configs,connectionGroups,transit};},reapply:async()=>({ok:true})},server=createServer(store,{supervisor,interfaces:()=>interfaces});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{const response=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Network fixture 12345'})}),session=await response.json(),headers={'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};const saved=await fetch(base+'network',{method:'PUT',headers,body:JSON.stringify({...settings,transit:{...settings.transit,enabled:false}})});assert.equal(saved.status,200);assert.equal(store.networkSettings().transit.enabled,false);await applyRoutesIfReady(store,supervisor);assert.equal(supervisor._routes.transit.enabled,true);assert.equal(supervisor._routes.transit.routeId,profile.id);assert.throws(()=>store.removeProfile(profile.id),/transit network/);
 }finally{await new Promise(r=>server.close(r));await server.cleanup;store.close();}
});
