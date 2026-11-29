// Isolated native probe: no TUN, system DNS, routing or working service changes.
// Explicit private key file only; reports never contain credentials or addresses.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {parse,stringify} from 'yaml';
import {GephGateway,verifyGeph} from '../server/geph/runtime.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
import {unusedPort} from '../server/xray.js';
import {stopManagedProcess} from '../server/managed-process.js';
const args=Object.fromEntries(process.argv.slice(2).map((value,index,all)=>value.startsWith('--')?[value.slice(2),all[index+1]]:null).filter(Boolean));
assert.ok(args.directory && args.binary && args.mihomo && args['key-file'],'Explicit test paths are required.');
const directory=args.directory;mkdirSync(directory,{recursive:true,mode:0o700});
if(args.interface)assert.match(args.interface,/^[A-Za-z0-9_.:-]{1,32}$/);
const secret=readFileSync(args['key-file'],'utf8').trim(),port=await unusedPort(),controllerPort=await unusedPort(),dnsPort=await unusedPort(),mixedPort=await unusedPort(),controllerSecret='native-fixture-controller-secret';
let engine,gateway;const checks=[],delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,timeout){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await delay(500);}throw Error('Native Geph fixture timed out.');}
async function api(path){return(await fetch('http://127.0.0.1:'+controllerPort+path,{headers:{Authorization:'Bearer '+controllerSecret},signal:AbortSignal.timeout(2000)})).json();}
async function startEngine(){engine=spawn(args.mihomo,['-d',join(directory,'mihomo'),'-f',join(directory,'mihomo.yaml')],{stdio:'ignore'});await until(async()=>{try{return !!(await api('/version')).version;}catch{return false;}},15000);}
function https(){return new Promise(resolve=>{const child=spawn('curl',['--disable','--silent','--show-error','--noproxy','','--proxy','http://127.0.0.1:'+gateway.port,'--connect-timeout','10','--max-time','25','--output','/dev/null','--write-out','%{http_code}','https://example.com/'],{stdio:['ignore','pipe','ignore']});let status='';child.stdout.on('data',chunk=>status+=chunk);child.once('error',()=>resolve(false));child.once('exit',code=>resolve(code===0 && status==='200'));});}
try{
 gateway=new GephGateway({id:'native-fixture',stateDir:directory,binary:args.binary,secret,wrapEndpoint:{port,username:'fg-native',password:'fixture-egress-authentication'},...(args.emulator?{verify:binary=>verifyGeph(binary,{platform:'linux',arch:'x64'}),spawnProcess:(binary,values,options)=>spawn(args.emulator,[binary,...values],options)}:{})});await gateway.start({deferLaunch:true});
 const direct={id:'direct-fixture',engine:'direct',protocol:'direct',enabled:true,builtin:1},geph={id:'native-fixture',name:'Geph',engine:'geph',protocol:'geph',enabled:true,builtin:1},outer=args['outer-file']?JSON.parse(readFileSync(args['outer-file'])):null,outerProfile={id:'outer-fixture',name:'Outer fixture',engine:'mihomo',protocol:'socks5',enabled:true};
 const selected=outer?outerProfile:direct;if(outer)geph.gatewayId=outerProfile.id;
 const config=parse(buildMihomoConfig(structuredClone(defaultDnsSettings),{mixedPort,dnsPort,controllerPort,controllerSecret,wrapperEndpoints:new Map([[selected.id,{port,username:'fg-native',password:'fixture-egress-authentication'}]])},{profiles:[direct,geph,...(outer?[outerProfile]:[])],configs:[{profile_id:geph.id,engine:'geph',config:'{}'},...(outer?[{profile_id:outerProfile.id,engine:'mihomo',config:JSON.stringify({type:'socks5',server:'127.0.0.1',...outer,'interface-name':'lo',udp:false})}]:[])],devices:[],groups:[],bridges:{[geph.id]:{address:'127.0.0.1',port:gateway.port,type:'http',udp:false}}}));
 config.tun.enable=false;config.dns.enable=false;config['allow-lan']=false;if(args.interface)config['interface-name']=args.interface;writeFileSync(join(directory,'mihomo.yaml'),stringify(config),{mode:0o600});await startEngine();console.error('Native test: isolated engine ready.');gateway.activate();
 await until(()=>gateway.state==='running',180000);console.error('Native test: Geph connected.');assert.ok(await https(),'HTTPS through Geph must succeed');checks.push('public-https-via-managed-egress');console.error('Native test: public HTTPS passed.');
 const connections=(await api('/connections')).connections||[];assert.ok(connections.some(row=>row.metadata?.inboundName==='fg-wrap-'+selected.id),'Geph must use the assigned authenticated egress listener');checks.push('managed-egress-observed');
 await stopManagedProcess(engine);engine=null;await until(()=>gateway.state!=='running',30000);assert.equal(await https(),false,'Unavailable outer transport must not fall back to direct');checks.push('failed-egress-rejects-traffic');console.error('Native test: failed egress rejects traffic.');
 await startEngine();await until(()=>gateway.state==='running',180000);assert.ok(await https(),'Geph must reconnect through recovered egress');checks.push('recovery-https');
 console.log(JSON.stringify({platform:process.platform,arch:args.emulator?'x64':process.arch,emulated:!!args.emulator,wrapped:!!args['outer-file'],tests:checks,noSystemNetworkChanges:true}));
}finally{await gateway?.stop();await stopManagedProcess(engine);}
