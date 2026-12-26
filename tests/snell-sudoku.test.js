import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizeMihomoProxy,mihomoDraft,mihomoFromDraft} from '../shared/mihomo-proxy.js';
import {mihomoCompatibilityError,needsMihomoVersionCheck} from '../shared/mihomo-versions.js';
import {checkMihomoCompatibility,readMihomoProxies} from '../server/mihomo-compatibility.js';
import {Store} from '../server/store.js';
import {ModuleUpdates} from '../server/module-updates.js';
import {MihomoSupervisor} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
const base={server:'proxy.example.com',port:443};
const v6={...base,type:'snell',version:6,psk:'fixture-secret-at-least-12',userkey:'fixture-user',mode:'default'};
const v2={...base,type:'sudoku',key:Buffer.alloc(32,2).toString('base64url'),'server-key':Buffer.alloc(32,1).toString('base64url'),'padding-rate':0.25,'udp-mode':'off',conns:2};

test('Snell keeps legacy versions and supports v6 userkey/mode without upgrading existing configurations',()=>{
 for(const version of [undefined,0,1,2,3,4,5,6]){
  const p={...base,type:'snell',psk:'fixture-secret',...(version===undefined?{}:{version})};assert.deepEqual(normalizeMihomoProxy(p),p);assert.deepEqual(mihomoFromDraft('snell',mihomoDraft(p)),p);
 }
 assert.deepEqual(mihomoFromDraft('snell',mihomoDraft(v6)),v6);
 for(const extra of [{version:7},{version:4,userkey:'user'},{version:4,mode:'default'},{psk:'short'},{userkey:'я'.repeat(128)},{mode:'invalid'},{'obfs-opts':{mode:'tls'}},{'obfs-opts':{mode:'http'}}])assert.throws(()=>normalizeMihomoProxy({...v6,...extra}));
 assert.throws(()=>normalizeMihomoProxy({...v6,version:1,userkey:'',mode:'',udp:true}),/udp/);
});

test('Sudoku v2 preserves fractional padding, keys and pool; rejects silently ignored v1 options',()=>{
 assert.deepEqual(mihomoFromDraft('sudoku',mihomoDraft(v2)),v2);
 for(const extra of [{'padding-rate':-0.01},{'padding-rate':1.01},{'server-key':'bad'},{key:'bad'},{conns:65},{conns:1.2},{'udp-mode':'auto'},{'aead-method':'none'},{'padding-min':0},{'table-type':'up_ascii_down_entropy'},{httpmask:{mode:'auto'}},{httpmask:{host:'https://example.com'}},{httpmask:{unknown:1}},{httpmask:{tls:'true'}},{'http-mask':false},{'udp-mode':'force',httpmask:{tls:false}}])assert.throws(()=>normalizeMihomoProxy({...v2,...extra}));
 assert.equal(normalizeMihomoProxy({...v2,conns:0}).conns,0);assert.equal(normalizeMihomoProxy({...v2,httpmask:{tls:true,host:'example.com'}}).httpmask.tls,true);
 const old={...base,type:'sudoku',key:'legacy-key','padding-min':10,'padding-max':30};assert.deepEqual(normalizeMihomoProxy(old),old);assert.deepEqual(mihomoFromDraft('sudoku',mihomoDraft(old)),old);
 for(const extra of [{conns:2},{'udp-mode':'off'},{'server-key':''},{'padding-min':30,'padding-max':10}])assert.throws(()=>normalizeMihomoProxy({...old,...extra}));
});

test('compatibility rejects silent downgrades and removed legacy padding; ordinary configurations do not probe versions',async()=>{
 assert.equal(needsMihomoVersionCheck([{type:'snell',version:3}]),false);
 let calls=0;const execute=async()=>{calls++;return {stdout:'Mihomo Meta v1.19.36 linux arm64'};};
 assert.equal(await checkMihomoCompatibility('/missing',[{type:'http'}],{execute}),null);assert.equal(calls,0);
 assert.equal(await checkMihomoCompatibility('/missing',[v2],{execute}),null);assert.equal(calls,1);
 for(const version of [null,'v1.19.35','garbage'])for(const p of [v2,v6])assert.match(mihomoCompatibilityError([p],version),/1.19.36/);
 for(const version of ['v1.19.36','1.19.37','v1.20.0','v2.0.0'])assert.equal(mihomoCompatibilityError([v2,v6],version),null);
 const old={type:'sudoku','padding-min':10,'padding-max':30};assert.equal(mihomoCompatibilityError([old],'v1.19.35'),null);assert.match(mihomoCompatibilityError([old],'v1.19.36'),/Set padding-rate explicitly/);
});

test('Sudoku force mode rejects TCP-only wrappers, including a change in an outer chain',()=>{
 const store=new Store(':memory:');try{
  const p=store.importProfile({value:JSON.stringify({...v2,'udp-mode':'force'})}),outer=store.importProfile({value:'socks5://u:p@outer.example.com:1080'}),tor=store.profiles().find(p=>p.engine==='tor');
  assert.throws(()=>store.updateProfile(p.id,{gatewayId:tor.id}),/UDP-only/);store.updateProfile(p.id,{gatewayId:outer.id});assert.throws(()=>store.updateProfile(outer.id,{gatewayId:tor.id}),/UDP-only/);
 }finally{store.close();}
});

test('old core cannot silently run Sudoku v2 as v1; existing running configuration is preserved',async()=>{
 const stateDir=mkdtempSync(join(tmpdir(),'fg-sudoku-compat-')),store=new Store(':memory:');let supervisor;
 try{
  const binary=join(stateDir,'old-core');writeFileSync(binary,'#!/bin/sh\nif [ "$1" = "-v" ]; then echo "Mihomo Meta v1.19.35 linux arm64"; exit 0; fi\nexit 0\n',{mode:0o700});supervisor=new MihomoSupervisor({binary,stateDir});
  const p=store.importProfile({value:JSON.stringify(v2)});supervisor.setRoutes([],[],[store.profiles().find(row=>row.id===p.id)],[store.profileSnapshot(p.id).config]);mkdirSync(supervisor.dir,{recursive:true});writeFileSync(supervisor.configPath,'previous config');
  const result=await supervisor.apply(defaultDnsSettings);assert.equal(result.ok,false);assert.match(result.error,/1.19.36/);assert.equal(readFileSync(supervisor.configPath,'utf8'),'previous config');assert.equal(existsSync(supervisor.configPath+'.new'),false);assert.equal(supervisor.process,null);
 }finally{await supervisor?.stop();store.close();rmSync(stateDir,{recursive:true,force:true});}
});

test('module staging inspects proxy options only and refuses loss of legacy Sudoku padding',async()=>{
 const stateDir=mkdtempSync(join(tmpdir(),'fg-sudoku-upgrade-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=stateDir;let checks=0;
 try{
  mkdirSync(join(stateDir,'mihomo'));const path=join(stateDir,'mihomo/config.yaml');writeFileSync(path,'proxies:\n  - '+JSON.stringify({...base,type:'sudoku',key:'legacy','padding-min':10})+'\nrules:\n  - MATCH,DIRECT\n');assert.equal((await readMihomoProxies(path))[0]['padding-min'],10);
  const manager=new ModuleUpdates({state:join(stateDir,'updates'),root:join(stateDir,'modules'),execute:async(_binary,args)=>{if(args.includes('-t'))checks++;return {stdout:'Mihomo Meta v1.19.36 linux arm64'};}});
  await assert.rejects(manager.validateConfig('mihomo','/fake-core'),/Set padding-rate explicitly/);assert.equal(checks,0);
  writeFileSync(path,'proxies:\n  - '+JSON.stringify(v2)+'\nrules:\n - malformed: [\n');await manager.validateConfig('mihomo','/fake-core');assert.equal(checks,1,'The compatibility reader must not parse the huge rules section.');
 }finally{if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(stateDir,{recursive:true,force:true});}
});
