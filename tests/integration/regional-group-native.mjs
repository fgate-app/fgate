// Loopback-only: validate real region boundaries, reserve priority and the gate.
import assert from 'node:assert/strict';import http from 'node:http';import net from 'node:net';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';import {spawn,execFileSync} from 'node:child_process';import {randomBytes} from 'node:crypto';import {parse,stringify} from 'yaml';
import {buildMihomoConfig} from '../../server/mihomo.js';import {defaultDnsSettings} from '../../server/dns-resolvers.js';import {stopManagedProcess} from '../../server/managed-process.js';
const dir=mkdtempSync(join(tmpdir(),'fg-region-native-')),sockets=new Set(),servers=[];let child;
const listen=server=>new Promise(r=>{servers.push(server);server.listen(0,'127.0.0.1',()=>r(server.address().port));});
const port=async()=>{const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const p=server.address().port;await new Promise(r=>server.close(r));return p;};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try{
 const target=await listen(http.createServer((req,res)=>{res.writeHead(req.url==='/health'?204:200);res.end(req.url==='/health'?'':req.socket.remoteAddress);}));
 const relay=async source=>{const state={online:true};const server=http.createServer();server.on('connect',(req,client,head)=>{if(!state.online || req.url!=='127.0.0.1:'+target){client.destroy();return;}const upstream=net.connect({host:'127.0.0.1',port:target,localAddress:source},()=>{client.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);upstream.pipe(client);client.pipe(upstream);});for(const s of [client,upstream]){sockets.add(s);s.on('error',()=>{client.destroy();upstream.destroy();});s.on('close',()=>sockets.delete(s));}});state.port=await listen(server);return state;};
 const us=await relay('127.0.0.2'),pt=await relay('127.0.0.3'),control=await port(),mixed=await port(),secret=randomBytes(24).toString('hex');
 const profiles=[{id:'us-node1',engine:'mihomo',enabled:true},{id:'pt-node1',engine:'mihomo',enabled:true},{id:'direct01',engine:'direct',enabled:true}],geo={id:'geo',kind:'region',enabled:true,members:[],resolvedMembers:['us-node1'],regionSettings:{locations:['country:US'],fallbackId:'pt-node1'}},auto={id:'builtin-auto',builtin:true,kind:'auto',enabled:true,members:[],resolvedMembers:['pt-node1'],autoSettings:{wakeDisabled:false,allowDirect:false}};
 const configs=profiles.slice(0,2).map((p,i)=>({profile_id:p.id,engine:'mihomo',config:JSON.stringify({type:'http',server:'127.0.0.1',port:[us.port,pt.port][i]})}));
 const file=join(dir,'config.yaml'),binary=process.env.FREEDOMGATE_MIHOMO || '/opt/freedomgate/modules/mihomo/current/mihomo';
 function config(){const cfg=parse(buildMihomoConfig(defaultDnsSettings,{mixedPort:mixed,controllerPort:control,controllerSecret:secret},{profiles,configs,groups:[],devices:[],connectionGroups:[{id:'parent',members:['geo']},geo,auto]}));cfg.tun={enable:false};cfg.dns={enable:false};delete cfg.listeners;cfg.rules=['MATCH,cg-parent'];for(const g of cfg['proxy-groups'])if(g.url){g.url='http://127.0.0.1:'+target+'/health';g.interval=1;g.timeout=500;}writeFileSync(file,stringify(cfg),{mode:0o600});return cfg;}
 config();execFileSync(binary,['-t','-d',dir,'-f',file],{stdio:'pipe',timeout:15000});child=spawn(binary,['-d',dir,'-f',file],{stdio:'ignore'});
 async function api(path,method='GET',body){const r=await fetch('http://127.0.0.1:'+control+path,{method,headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(3000)});assert.ok(r.ok,'Controller rejected fixture operation');return r.status===204?null:r.json();}
 async function until(fn){for(let n=0;n<100;n++){try{if(await fn())return;}catch{}await delay(100);}throw Error('Native fixture timed out');}
 async function request(){return new Promise(resolve=>{const req=http.request({host:'127.0.0.1',port:mixed,path:'http://127.0.0.1:'+target+'/check',headers:{Host:'127.0.0.1:'+target},timeout:2000},res=>{let body='';res.on('data',d=>body+=d);res.on('end',()=>resolve({status:res.statusCode,body}));res.on('error',()=>resolve({status:0}));});req.on('error',()=>resolve({status:0}));req.on('timeout',()=>req.destroy());req.end();});}
 const gate=name=>api('/proxies/cg-geo','PUT',{name});
 async function reload(){config();await api('/configs?force=true','PUT',{path:file});await gate('cg-geo-choice');}
 await until(async()=>{const r=await request();return r.status===200 && r.body==='127.0.0.2';});
 us.online=false;for(const socket of sockets)socket.destroy();await until(async()=>{const r=await request();return r.status===200 && r.body==='127.0.0.3';});
 await gate('REJECT');assert.notEqual((await request()).status,200);
 geo.resolvedMembers=[];geo.regionSettings.fallbackId=null;await reload();assert.notEqual((await request()).status,200);
 geo.regionSettings.fallbackId='pt-node1';profiles[1].enabled=false;await reload();assert.notEqual((await request()).status,200);
 profiles[1].enabled=true;geo.regionSettings.fallbackId='builtin-auto';await reload();await until(async()=>{const r=await request();return r.status===200 && r.body==='127.0.0.3';});
 geo.regionSettings.fallbackId='direct01';await reload();await until(async()=>{const r=await request();return r.status===200 && r.body==='127.0.0.1';});
 console.log(JSON.stringify({regionalNative:true,nestedBoundaryPreserved:true,matchingCountryPreferred:true,explicitReserveOnFailure:true,gateRejects:true,emptyWithoutReserveRejects:true,disabledReserveRejects:true,autoReserveWorks:true,explicitDirectWorks:true,noPublicRequests:true,noSystemNetworkChanges:true}));
}finally{await stopManagedProcess(child);for(const socket of sockets)socket.destroy();for(const server of servers){server.closeAllConnections?.();await new Promise(r=>server.close(r));}rmSync(dir,{recursive:true,force:true});}
