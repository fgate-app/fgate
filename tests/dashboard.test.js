import test from 'node:test';import assert from 'node:assert/strict';
import {createDashboardTraffic,connectedDeviceCount} from '../server/dashboard.js';
test('dashboard traffic uses global counters, coalesces, handles resets and unavailable core',async()=>{
 let time=0,calls=0,data={uploadTotal:100,downloadTotal:200,connections:[{},{}]};let failed=false;
 const collect=createDashboardTraffic(async()=>{calls++;if(failed)throw Error('offline');return data;},{now:()=>time});
 const [a,b]=await Promise.all([collect(),collect()]);assert.deepEqual(a,b);assert.equal(calls,1);assert.equal(a.uploadRate,null);assert.equal(a.connections,2);
 time=5000;data={...data,uploadTotal:600,downloadTotal:1200};assert.equal((await collect()).uploadRate,100);assert.equal((await collect()).downloadRate,200);
 time=10000;data={...data,uploadTotal:1,downloadTotal:1};assert.equal((await collect()).uploadRate,null);
 time=15000;failed=true;assert.equal((await collect()).available,false);
 time=20000;failed=false;assert.equal((await collect()).uploadRate,null,'recovery establishes a fresh baseline');
});
test('connected devices count deduplicates actual stations rather than remembered leases',async()=>{
 const setup={client:{type:'ap',interface:'wlan0'}};
 assert.equal(await connectedDeviceCount(setup,{run:async()=>({stdout:'Station aa:bb:cc:dd:ee:ff (on wlan0)\n\tsignal: -42 dBm\nStation AA:BB:CC:DD:EE:FF (on wlan0)\nStation 11:22:33:44:55:66 (on wlan0)\n'})}),2);
 assert.equal(await connectedDeviceCount(setup,{run:async()=>({stdout:''})}),0);
 assert.equal(await connectedDeviceCount(setup,{run:async()=>{throw Error('unavailable');}}),null);
 assert.equal(await connectedDeviceCount({client:{type:'ap',interface:';bad'}}),null);
});
test('dashboard API requires auth and returns aggregates without connection metadata',async()=>{
 const {Store}=await import('../server/store.js'),{createServer}=await import('../server/index.js');const store=new Store(':memory:');
 const supervisor={status:()=>({state:'running'}),controller:async()=>({uploadTotal:1024,downloadTotal:2048,connections:[{metadata:{host:'private-marker.example'}}]})};
 const server=createServer(store,{supervisor});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  assert.equal((await fetch(base+'/api/dashboard')).status,401);
  const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'test password 12345'})});
  const response=await fetch(base+'/api/dashboard',{headers:{Cookie:setup.headers.get('set-cookie').split(';')[0]}});assert.equal(response.status,200);const data=await response.json();
  assert.equal(data.traffic.uploadTotal,1024);assert.equal(data.traffic.connections,1);assert.equal(data.counts.gateways,5);assert.equal(data.counts.accessPoints,0);assert.ok(!JSON.stringify(data).includes('private-marker'));assert.ok(data.memory.total>0);
 }finally{await new Promise(r=>server.close(r));store.close();}
});

test('top proxies attribute each flow once, retain closed-flow bytes and rank five gateways',async()=>{
 let time=0;
 const profiles=Array.from({length:7},(_,i)=>({id:String(i).padStart(8,'0'),name:'Gateway '+i,engine:'mihomo',enabled:true}));
 let connections=profiles.map((p,i)=>({id:p.id,chains:['p-'+p.id+'-grp','p-'+p.id,'p-'+p.id],upload:10,download:i*100}));
 const collect=createDashboardTraffic(async()=>({uploadTotal:1000,downloadTotal:5000,connections}),{now:()=>time,profiles:()=>profiles});
 const first=await collect();assert.equal(first.topProxies.length,5);assert.equal(first.topProxies[0].name,'Gateway 6');assert.equal(first.topProxies[0].download,600);
 time=5000;connections=[{...connections[6],download:650}];const second=await collect();assert.equal(second.topProxies[0].download,650);assert.equal(second.topProxies[1].download,500,'closed flows remain in observed totals');
 time=10000;connections=[];assert.equal((await collect()).topProxies[0].download,650);
});

test('dashboard accounts shared provider tags and aliases once per flow',async()=>{
 let time=0;const profile={id:'gateway1',name:'Gateway',enabled:true,engine:'mihomo'};
 const collect=createDashboardTraffic(async()=>({uploadTotal:10,downloadTotal:30,connections:[{id:'one',upload:10,download:30,chains:['p-gateway1-grp','p-gateway1','cg-one']}]}),{now:()=>time,profiles:()=>[profile]});
 assert.deepEqual((await collect()).topProxies,[{id:profile.id,name:profile.name,upload:10,download:30}]);time+=2000;assert.equal((await collect()).topProxies[0].download,30);
});

test('dashboard counts unique active transit devices, not flows, stale leases or remote users',async()=>{
 const setup={client:{enabled:false},transit:{enabled:true,mode:'manual',subnets:['192.168.1.0/24'],excludedSources:['192.168.1.86/32']}};
 const options={clients:[{ip:'192.168.1.99',mac:'aa:bb:cc:dd:ee:99'}],observations:{available:true,paths:[{sourceIP:'192.168.1.24'},{sourceIP:'192.168.1.24'},{sourceIP:'192.168.1.25'},{sourceIP:'192.168.1.99',inboundUser:'cloud-key'},{sourceIP:'192.168.1.86'},{sourceIP:'192.168.2.24'}]}};
 assert.equal(await connectedDeviceCount(setup,options),2);
 assert.equal(await connectedDeviceCount(setup,{...options,observations:{available:true,paths:[]}}),0);
 assert.equal(await connectedDeviceCount(setup,{...options,observations:{available:false}}),null);
 assert.equal(await connectedDeviceCount({...setup,transit:{...setup.transit,enabled:false}},options),null);
});
test('local and automatic transit evidence deduplicates known devices without extra network queries',async()=>{
 let calls=0;const setup={client:{type:'ap',interface:'wlan0',subnet:'10.20.0.1/24'},transit:{enabled:true,mode:'auto',excludedSources:['10.20.0.0/24','192.168.1.86/32']}};
 const options={run:async()=>{calls++;return {stdout:'Station aa:bb:cc:dd:ee:ff (on wlan0)\n'};},clients:[{ip:'192.168.1.24',mac:'AA:BB:CC:DD:EE:FF'},{ip:'192.168.1.25',mac:'11:22:33:44:55:66'},{ip:'192.168.2.25',mac:'11:22:33:44:55:66'},{ip:'192.168.1.99',mac:'00:11:22:33:44:55'}],observations:{available:true,paths:[{sourceIP:'192.168.1.24'},{sourceIP:'192.168.1.25'},{sourceIP:'192.168.2.25'},{sourceIP:'192.168.3.20'},{sourceIP:'192.168.1.86'},{sourceIP:'10.20.0.2'}]}};
 assert.equal(await connectedDeviceCount(setup,options),3);assert.equal(calls,1);
 assert.equal(await connectedDeviceCount(setup,{...options,observations:{available:false}}),1);
});
test('dashboard API includes applied transit clients even when draft network settings differ',async()=>{
 const {Store}=await import('../server/store.js'),{createServer}=await import('../server/index.js');const store=new Store(':memory:');
 let samples=0;const supervisor={networkSetup:{client:{enabled:false},transit:{enabled:true,mode:'manual',subnets:['192.168.1.0/24']}},_routes:{transit:{enabled:true,mode:'auto',excludedSources:['192.168.1.86/32']}},architecturePaths:()=>{samples++;return {available:true,paths:[{sourceIP:'192.168.1.24'},{sourceIP:'192.168.1.24'},{sourceIP:'192.168.2.25'},{sourceIP:'192.168.1.86'}]};},status:()=>({state:'running'}),controller:async()=>({uploadTotal:0,downloadTotal:0,connections:[]})};
 const server=createServer(store,{supervisor});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'test password 12345'})});
  const response=await fetch(base+'/api/dashboard',{headers:{Cookie:setup.headers.get('set-cookie').split(';')[0]}});assert.equal(response.status,200);assert.equal((await response.json()).counts.devices,2);assert.equal(samples,1);
 }finally{await new Promise(r=>server.close(r));await server.cleanup;store.close();}
});

test('mixed local networks share presence and exclude neighbours without a device MAC',async()=>{
 const setup={client:{type:'ap',interface:'wlan0'},wired:{enabled:true,interface:'eth1',subnet:'10.30.0.1/24'}};
 const commands=[];const run=async(command,args)=>{commands.push(command);return {stdout:command==='iw'?'Station aa:bb:cc:dd:ee:ff (on wlan0)\n':JSON.stringify([{lladdr:'AA:BB:CC:DD:EE:FF',state:['REACHABLE']},{lladdr:'11:22:33:44:55:66',state:['REACHABLE']},{state:['REACHABLE']},{lladdr:'22:33:44:55:66:77',state:['STALE']}])};};
 assert.equal(await connectedDeviceCount(setup,{run}),2);assert.deepEqual(commands.sort(),['ip','iw']);
});
