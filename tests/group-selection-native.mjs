import {groupProbeUrl} from '../server/group-health-checks.js';
import {createTelemetryCollector} from '../server/proxy-telemetry.js';
import {SharedGatewayHealth} from '../server/shared-health.js';
// Native, loopback-only failure acceptance. Run inside an empty network namespace.
// Uses generated groups and the original MATCH,DIRECT default; only the test
// health URL, optional health timing and isolated listeners are adapted. Never reads production configuration or controller secrets.
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parse} from 'yaml';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
const customHealth=process.argv.includes('health');
const binary=process.env.FREEDOMGATE_TEST_MIHOMO;
assert.ok(binary,'Set FREEDOMGATE_TEST_MIHOMO to an installed native mihomo binary.');
assert.equal(process.platform,'linux','Run this acceptance test on Linux in a network namespace.');
const interfaces=JSON.parse(execFileSync('ip',['-j','link','show'],{encoding:'utf8'}));
assert.ok(interfaces.length===1&&interfaces[0].ifname==='lo','Run in a loopback-only network namespace; production networking is not allowed.');
const interval=Number(process.env.FG_GROUP_INTERVAL || 2),timeout=Number(process.env.FG_GROUP_TIMEOUT || 800);
assert.ok(Number.isInteger(interval)&&interval>=1&&interval<=60);
assert.ok(Number.isInteger(timeout)&&timeout>=200&&timeout<=5000);
const folder=mkdtempSync(join(tmpdir(),'fg-group-failover-')),servers=[],children=[],sockets=new Set(),streams=[],sourcePaths=new Map(),allowedPorts=new Set();
const now=()=>performance.now(),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const elapsed=t=>Math.round(now()-t),budget=interval*1000+timeout*3+8000;
let targetHits=0,directHits=0,forbiddenDials=0,stage='setup',coreLog='';
const track=socket=>{sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));return socket;};
async function listen(server,host='127.0.0.1'){servers.push(server);await new Promise(resolve=>server.listen(0,host,resolve));allowedPorts.add(server.address().port);return server.address().port;}
async function freePort(){const s=net.createServer();await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;}
function proxy(label,latency){
 const active=new Set();let up=true,connections=0;
 const server=net.createServer(client=>{
  track(client);active.add(client);client.once('close',()=>active.delete(client));if(!up){client.destroy();return;}
  let buffer=Buffer.alloc(0),state=0;
  function data(chunk){
   buffer=Buffer.concat([buffer,chunk]);
   if(state===0){if(buffer.length<2+buffer[1])return;assert.equal(buffer[0],5);buffer=buffer.subarray(2+buffer[1]);client.write(Buffer.from([5,0]));state=1;}
   if(state!==1||buffer.length<5)return;
   const length=buffer[3]===1?10:buffer[3]===4?22:7+buffer[4];if(buffer.length<length)return;
   assert.equal(buffer[1],1,'Only CONNECT is expected');const port=buffer.readUInt16BE(length-2);
   if(!allowedPorts.has(port)){forbiddenDials++;client.destroy();return;}
   state=2;client.off('data',data);client.pause();const extra=buffer.subarray(length);buffer=Buffer.alloc(0);
   setTimeout(()=>{
    if(!up||client.destroyed){client.destroy();return;}
    const remote=track(net.connect(port,'127.0.0.1'));active.add(remote);remote.once('close',()=>{active.delete(remote);sourcePaths.delete(remote.localPort);client.destroy();});client.once('close',()=>remote.destroy());
    remote.once('connect',()=>{connections++;sourcePaths.set(remote.localPort,label);client.write(Buffer.from([5,0,0,1,127,0,0,1,0,0]));if(extra.length)remote.write(extra);client.pipe(remote);remote.pipe(client);client.resume();});
    remote.once('error',()=>client.destroy());
   },latency).unref();
  }
  client.on('data',data);
 });
 return {server,label,get connections(){return connections;},setUp(value){up=value;if(!up)for(const socket of active)socket.destroy();}};
}
async function until(check,label,milliseconds=budget){const started=now();let last;while(elapsed(started)<milliseconds){try{const value=await check();if(value)return {value,ms:elapsed(started)};}catch(error){last=error.message;}await wait(200);}throw Error('Timed out: '+label+(last?' ('+last+')':''));}
function request(port,path='/data',domain='127.0.0.2'){
 return new Promise((resolve,reject)=>{
  const req=http.get({hostname:'127.0.0.1',port,path:`http://${domain}:${targetPort}${path}`,headers:{Host:domain+':'+targetPort},agent:false,timeout:1800},res=>{let text='';res.setEncoding('utf8');res.on('data',data=>text+=data);res.on('end',()=>{try{assert.equal(res.statusCode,200);const body=JSON.parse(text);assert.equal(body.payload,'x'.repeat(4096));resolve(body);}catch(error){reject(error);}});res.on('error',reject);});req.on('error',reject);req.on('timeout',()=>req.destroy(Error('Request timeout')));
 });
}
const a=proxy('primary',5),b=proxy('reserve',150),outer=proxy('outer',0);
let targetPort,healthWorker,canonicalBlocked=false,scopedBlocked=false;const scopedRequests={primary:0,reserve:0,direct:0};
try{
 targetPort=await listen(http.createServer((req,res)=>{const via=sourcePaths.get(req.socket.remotePort)||'direct';if(!['/health','/scoped'].includes(req.url)){targetHits++;if(via==='direct')directHits++;}if(req.url==='/scoped'){assert.ok(Object.hasOwn(scopedRequests,via));scopedRequests[via]++;if(scopedBlocked===true || scopedBlocked===via){req.socket.destroy();return;}res.writeHead(204);res.end();}else if(req.url==='/health'){if(canonicalBlocked){req.socket.destroy();return;}res.writeHead(204);res.end();}else res.end(JSON.stringify({via,payload:'x'.repeat(4096)}));}),'0.0.0.0');
 const directControl=await(await fetch(`http://127.0.0.2:${targetPort}/data`)).json();assert.equal(directControl.via,'direct');directHits=0;
 const aPort=await listen(a.server),bPort=await listen(b.server),outerPort=await listen(outer.server),controllerPort=await freePort(),port=await freePort();
 const profiles=[{id:'aaaaaaaa-primary',engine:'socks5',gatewayId:'oooooooo-outer'},{id:'bbbbbbbb-reserve',engine:'socks5'},{id:'oooooooo-outer',engine:'socks5'}];
 const modes=['url-test','fallback','select','load-balance'],groups=modes.map((mode,index)=>({id:'mode'+index,members:[profiles[1].id,profiles[0].id],selection:{mode,selectedId:profiles[1].id,strategy:'round-robin'}}));
 groups.push({id:'hash',members:groups[3].members,selection:{mode:'load-balance',strategy:'consistent-hashing'}},{id:'sticky',members:groups[3].members,selection:{mode:'load-balance',strategy:'sticky-sessions'}});
 const healthSettings={url:`http://127.0.0.1:${targetPort}/scoped`,interval:10,timeout:500,tolerance:50};if(customHealth)for(const id of ['scoped','same','scoped-balance'])groups.push({id,members:groups[3].members,health:healthSettings,selection:{mode:id==='scoped-balance'?'load-balance':'url-test',strategy:'round-robin'}});
 const routes={profiles,configs:profiles.map((p,i)=>({profile_id:p.id,engine:'socks5',config:`socks5://127.0.0.1:${[aPort,bPort,outerPort][i]}`})),groups:groups.map((g,index)=>({entries:['127.0.0.'+(index+2)],routeId:g.id})),devices:[],connectionGroups:groups};let plan;
 const config=parse(buildMihomoConfig(defaultDnsSettings,{mixedPort:port,controllerPort,controllerSecret:'isolated-fixture',sharedHealth:{url:`http://127.0.0.1:${targetPort}/health`,interval,timeoutForProfile:()=>timeout},onSharedHealth:value=>plan=value},routes));config.tun.enable=false;config.dns.enable=false;config['log-level']='warning';assert.equal(config.rules.at(-1),'MATCH,DIRECT');
 const file=join(folder,'config.json');writeFileSync(file,JSON.stringify(config),{mode:0o600});execFileSync(binary,['-t','-d',folder,'-f',file],{timeout:10000,stdio:'pipe'});
 const api=async(path,options={})=>{const response=await fetch(`http://127.0.0.1:${controllerPort}${path}`,{method:options.method || 'GET',headers:{Authorization:'Bearer isolated-fixture','Content-Type':'application/json'},...(options.body?{body:JSON.stringify(options.body)}:{}),signal:AbortSignal.timeout(options.timeout || 3000)});assert.ok([200,204].includes(response.status));return response.status===204?{}:response.json();};
 const launch=async()=>{const child=spawn(binary,['-d',folder,'-f',file],{stdio:['ignore','pipe','pipe']});children.push(child);for(const output of [child.stdout,child.stderr])output.on('data',chunk=>{coreLog=(coreLog+chunk).slice(-12000);});await until(()=>api('/version'),'core readiness',10000);healthWorker=new SharedGatewayHealth(api,{pollMs:200});healthWorker.configure(plan);await healthWorker.start();return child;};
 let core=await launch();const version=await api('/version');
 stage='initial choices';await until(async()=> (await request(port)).via==='primary','fastest chooses lower delay');await until(async()=> (await request(port,'/data','127.0.0.3')).via==='reserve','first available honors member order');assert.equal((await request(port,'/data','127.0.0.4')).via,'reserve');
 stage='round robin';await until(async()=> (await api('/proxies/cg-mode3')).now==='fg-pool-cg-mode3','balance pool ready');const balanced=[];for(let i=0;i<8;i++)balanced.push((await request(port,'/data','127.0.0.5')).via);assert.deepEqual([...new Set(balanced)].sort(),['primary','reserve']);
 const affinity={};for(const [id,host]of [['hash','127.0.0.6'],['sticky','127.0.0.7']]){await until(async()=> (await api('/proxies/cg-'+id)).now==='fg-pool-cg-'+id,id+' pool ready');const paths=[];for(let i=0;i<4;i++)paths.push((await request(port,'/data',host)).via);assert.equal(new Set(paths).size,1);affinity[id]=paths[0];}
 const telemetry=await createTelemetryCollector(path=>path==='/proxies'?healthWorker.read():api(path))(profiles,groups);assert.equal(telemetry.groups.mode3.balanced,true);assert.equal(telemetry.groups.mode3.selectedId,null);assert.equal(telemetry.groups.mode3.httpStatus,'ok');
 if(customHealth){
  stage='custom health';await until(async()=> (await api('/proxies/cg-scoped')).now==='p-aaaaaaaa-grp' && (await api('/proxies/cg-same')).now==='p-aaaaaaaa-grp','custom target selects a working gateway');assert.equal((await request(port,'/data','127.0.0.8')).via,'primary');assert.equal(scopedRequests.primary,1);assert.equal(scopedRequests.reserve,1);assert.equal(scopedRequests.direct,0);
  await until(async()=> (await api('/proxies/cg-scoped-balance')).now==='fg-pool-cg-scoped-balance','custom balance pool ready');const paths=[];for(let i=0;i<6;i++)paths.push((await request(port,'/data','127.0.0.10')).via);assert.deepEqual([...new Set(paths)].sort(),['primary','reserve']);
  const data=await healthWorker.read(),entry=healthWorker.entries.get('aaaaaaaa-primary'),extra=data.primary.get(entry.id).extra;assert.ok(extra[entry.url]);assert.equal(extra[groupProbeUrl(healthSettings)],undefined);assert.ok((await api('/proxies')).proxies[entry.tag].extra[groupProbeUrl(healthSettings)]);assert.equal(healthWorker.metric(entry.id,data).state,'ok');
  scopedBlocked='reserve';await until(()=>[...healthWorker.scoped.records.entries()].some(([key,row])=>JSON.parse(key)[0]==='p-bbbbbbbb-grp' && row.sample?.state==='error'),'only one custom path fails',18000);for(let i=0;i<6;i++)assert.equal((await request(port,'/data','127.0.0.10')).via,'primary');
  scopedBlocked=true;await until(async()=> (await api('/proxies/cg-scoped')).now==='REJECT' && (await api('/proxies/cg-scoped-balance')).now==='REJECT','custom URL failure closes only custom groups',18000);assert.equal(healthWorker.checkStatus('scoped').reason,'control-request-failed');assert.equal((await request(port)).via,'primary');assert.equal(healthWorker.metric(entry.id,await healthWorker.read()).state,'ok');
  scopedBlocked=false;await until(async()=> (await request(port,'/data','127.0.0.8')).via==='primary','custom checks recover on their configured interval',18000);assert.ok(scopedRequests.primary<=4);assert.ok(scopedRequests.reserve<=4);assert.equal(scopedRequests.direct,0);
 }
 stage='alternate control';canonicalBlocked=true;b.setUp(false);healthWorker.alternateMetric=entry=>entry.id==='aaaaaaaa-primary'?{httpStatus:'ok',ping:5,measuredAt:new Date().toISOString()}:null;await until(async()=> (await api('/proxies/cg-mode3')).now==='p-aaaaaaaa-grp' && (await request(port,'/data','127.0.0.5')).via==='primary','verified alternate member, not the unhealthy native pool').catch(async error=>{const data=await healthWorker.read();console.error(JSON.stringify({alternateDebug:{selection:await api('/proxies/cg-mode3'),metrics:[...healthWorker.entries.values()].map(entry=>({id:entry.id,primary:healthWorker.metric(entry.id,data),effective:healthWorker.overall(entry.id,data)}))}}));throw error;});canonicalBlocked=false;healthWorker.alternateMetric=null;b.setUp(true);await until(async()=> (await api('/proxies/cg-mode3')).now==='fg-pool-cg-mode3','native balancing returns after canonical recovery');
 stage='all paths fail';outer.setUp(false);b.setUp(false);await until(async()=> (await api('/proxies/cg-mode0')).now==='REJECT' && (await api('/proxies/cg-mode3')).now==='REJECT','fail closed');const hits=targetHits;for(const host of ['127.0.0.2','127.0.0.3','127.0.0.4','127.0.0.5'])await assert.rejects(request(port,'/data',host));assert.equal(targetHits,hits);assert.equal(directHits,0);
 stage='recovery';outer.setUp(true);await until(async()=> (await request(port)).via==='primary' && (await request(port,'/data','127.0.0.3')).via==='primary' && (await request(port,'/data','127.0.0.5')).via==='primary','automatic modes recover');await assert.rejects(request(port,'/data','127.0.0.4'));b.setUp(true);await until(async()=> (await request(port,'/data','127.0.0.4')).via==='reserve','manual recovers same chosen server');
 stage='restart';healthWorker.stop();const stopped=new Promise(resolve=>core.once('exit',resolve));core.kill('SIGTERM');await stopped;core=await launch();assert.equal((await request(port,'/data','127.0.0.4')).via,'reserve');assert.equal(forbiddenDials,0);assert.equal(directHits,0);
 const result={task:customHealth?'FG-49.2':'FG-49.1',scopedChecks:customHealth?{counts:scopedRequests,deduplicated:true,isolatedHistory:true,customFailureKeepsDefaultWorking:true,recovered:true}:undefined,passed:true,architecture:process.arch,version,fastest:'primary',firstAvailable:'reserve',manual:'reserve',manualAfterRestart:'reserve',roundRobin:balanced,affinity,verifiedAlternateFallback:true,nativeBalanceReturns:true,allFailedNoDirect:true,automaticRecovery:true,manualDoesNotSwitch:true,sharedProviderChecks:plan.entries.length,forbiddenDials,directRequests:directHits,limits:['Loopback-only namespace and controlled SOCKS TCP proxies','No public DPI or real provider effectiveness claim']};console.log(JSON.stringify(result));if(process.env.FG_GROUP_REPORT)writeFileSync(process.env.FG_GROUP_REPORT,JSON.stringify(result,null,2)+'\n',{mode:0o600});
}catch(error){console.error(JSON.stringify({stage,targetHits,directHits,forbiddenDials,proxyConnections:{a:a.connections,b:b.connections,outer:outer.connections},coreLog},null,2));throw error;}finally{
 healthWorker?.stop();
 for(const stream of streams){stream.request.destroy();stream.response?.destroy();}
 for(const child of children){if(child.exitCode===null&&child.signalCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await exited;}}
 for(const socket of sockets)socket.destroy();for(const server of servers)server.closeAllConnections?.();
 await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));rmSync(folder,{recursive:true,force:true});
}
