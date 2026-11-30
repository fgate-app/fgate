// Bounded public-network research; never applies TUN/DNS or edits saved profiles.
// Credentials stay in memory and private per-trial files, which are removed.
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {parse,stringify} from 'yaml';
import {GephGateway,gephBinary} from '../server/geph/runtime.js';
import {AccessPointRepository} from '../server/access-points/repository.js';
import {unusedPort} from '../server/xray.js';
import {stopManagedProcess} from '../server/managed-process.js';
import {gephLogEvidence,gephSessionEvidence,freeGephExits,connectedFreeGephExit,gephResearchRpc} from './helpers/geph-research.js';
const args=Object.fromEntries(process.argv.slice(2).map((value,i,all)=>value.startsWith('--')?[value.slice(2),all[i+1]]:null).filter(Boolean));
if(!args.directory || !args.interface || !/^[A-Za-z0-9_.:-]{1,32}$/.test(args.interface))throw Error('Explicit private directory and uplink interface are required.');
const root=args.directory;mkdirSync(root,{recursive:true,mode:0o700});
const budget=Number(args.budget||75);if(!Number.isInteger(budget)||budget<20||budget>180)throw Error('Invalid per-trial budget.');
const production=parse(readFileSync('/var/lib/freedomgate/mihomo/config.yaml','utf8'));
const db=new DatabaseSync('/var/lib/freedomgate/freedomgate.sqlite',{readOnly:true});
const repository=Object.assign(Object.create(AccessPointRepository.prototype),{db,stateDir:'/var/lib/freedomgate',table:'geph_credentials'});
const saved=db.prepare("SELECT id FROM profiles WHERE engine='geph'").get();
const secret=repository.get(saved.id).secrets.key;
const directListener=production.listeners.find(x=>x.name.startsWith('fg-geo-')&&x.proxy==='DIRECT');
const outerProfiles=db.prepare("SELECT id,name FROM profiles WHERE enabled=1 AND engine NOT IN ('direct','zapret','tor','lantern','geph')").all();
const selected=outerProfiles.find(p=>/amnezia/i.test(p.name))||outerProfiles.find(p=>production.listeners.some(x=>x.name==='fg-geo-'+p.id));
const outerListener=selected&&production.listeners.find(x=>x.name==='fg-geo-'+selected.id);
db.close();
if(!directListener || !outerListener)throw Error('A direct listener and an enabled external control gateway are required.');
function endpoint(listener){const user=listener.users?.[0];if(!user?.username||!user.password)throw Error('Authenticated test egress is required.');return {port:listener.port,username:user.username,password:user.password};}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const rpc=gephResearchRpc;
function https(port){return new Promise(resolve=>{
 const child=spawn('curl',['--disable','--silent','--noproxy','','--proxy','http://127.0.0.1:'+port,'--connect-timeout','8','--max-time','20','--output','/dev/null','--write-out','%{http_code}','https://example.com/'],{stdio:['ignore','pipe','ignore']});let code='';child.stdout.on('data',x=>code+=x);child.on('error',()=>resolve(false));child.on('exit',status=>resolve(status===0&&code==='200'));
});}
let core,lastConnectedInfo,rateLimited=false;const results=[],report={schema:1,startedAt:new Date().toISOString(),platform:process.platform,architecture:process.arch,upstream:'0.5.5',authCacheMode:'shared-per-run',savedProfilesChanged:false,systemNetworkChanged:false,lte:'user-reported-only',trials:results};
const physical={port:await unusedPort(),username:'fg-research',password:randomBytes(24).toString('hex')},controller=await unusedPort(),controllerSecret=randomBytes(24).toString('hex');
const physicalFile=join(root,'physical.yaml');
writeFileSync(physicalFile,stringify({'mixed-port':await unusedPort(),'external-controller':'127.0.0.1:'+controller,secret:controllerSecret,'interface-name':args.interface,'allow-lan':false,'log-level':'silent',ipv6:true,tun:{enable:false},dns:{enable:false},listeners:[{name:'research-direct',type:'socks',listen:'127.0.0.1',port:physical.port,users:[{username:physical.username,password:physical.password}],proxy:'DIRECT'}],rules:['MATCH,DIRECT']}),{mode:0o600});
async function trial(name,egress,allowDirect=false,constraint='auto'){
 if(rateLimited){(report.skippedTrials ||= []).push({name,reason:'server-rate-limit'});return null;}
 const directory=join(root,name);mkdirSync(directory,{mode:0o700});let gateway,info,networkStatus;
 const started=Date.now(),row={name,allowDirect,constraint:constraint==='auto'?'auto':constraint.country?{country:constraint.country}:'pinned-exit',ready:false,https:false};
 console.log(JSON.stringify({event:'trial-start',name}));
 try{
  gateway=new GephGateway({id:'research',stateDir:directory,secret,binary:gephBinary(),wrapEndpoint:egress,spawnProcess:(file,values,options)=>spawn(file,values,{...options,env:{...options.env,RUST_LOG:'geph5_client=debug,warn'}})});
  await gateway.start({deferLaunch:true});const config=JSON.parse(readFileSync(gateway.configPath));config.allow_direct=allowDirect;config.exit_constraint=constraint;config.cache=join(root,'session.sqlite');writeFileSync(gateway.configPath,JSON.stringify(config),{mode:0o600});gateway.activate();
  const end=Date.now()+budget*1000;let nextLog=0;
  while(Date.now()<end){
   try{info=await rpc(gateway.controlPath,'conn_info');if(info?.state==='Connected'&&info.sessions?.length){row.ready=true;break;}}catch{}
   if(Date.now()-started>nextLog){
    const stage=gephLogEvidence(await rpc(gateway.controlPath,'recent_logs').catch(()=>[]),{since:started});
    if(stage.rateLimited){rateLimited=true;row.outcome='server-rate-limit';break;}
    console.log(JSON.stringify({event:'trial-wait',name,seconds:Math.round((Date.now()-started)/1000)}));nextLog+=15000;}
   await sleep(1000);
  }
  row.session=gephSessionEvidence(info);if(row.ready)lastConnectedInfo=info;
  if(row.ready){await gateway.tick();row.https=await https(gateway.port);}
  row.evidence=gephLogEvidence(await rpc(gateway.controlPath,'recent_logs').catch(()=>[]),{since:started});
  rateLimited ||= row.evidence.rateLimited;
  networkStatus=rateLimited?null:await rpc(gateway.controlPath,'net_status',[],20000).catch(()=>null);row.brokerStatusAvailable=!!(networkStatus?.Ok||networkStatus)?.exits;
  row.lastConfirmedStage=row.ready?'geph-session':row.evidence.rateLimited?'broker-rate-limit':row.evidence.exitRoute?'signed-exit-route':row.evidence.connectToken?'connection-token':row.evidence.brokerResponse?'broker-response':'unconfirmed';
 }catch{row.outcome='probe-error';}
 finally{await gateway?.stop();rmSync(directory,{recursive:true,force:true});row.seconds=Math.round((Date.now()-started)/1000);results.push(row);writeFileSync(join(root,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({event:'trial-complete',...row}));}
 return networkStatus;
}
try{
 core=spawn('/opt/freedomgate/modules/mihomo/current/mihomo',['-d',join(root,'physical-core'),'-f',physicalFile],{stdio:'ignore'});
 let ready=false;for(let n=0;n<50;n++){try{const r=await fetch('http://127.0.0.1:'+controller+'/version',{headers:{Authorization:'Bearer '+controllerSecret},signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break;}}catch{}await sleep(200);}if(!ready)throw Error('Isolated physical egress did not start.');
 if(args.matrix!=='pair'){await trial('system-direct',endpoint(directListener));await trial('physical-direct',physical);}
 const status=await trial('wrapped-control',endpoint(outerListener));
 const exits=freeGephExits(status);report.freeCountries=[...new Set(exits.map(x=>x.country))].sort();
 const chosen=connectedFreeGephExit(status,lastConnectedInfo);
 if(chosen){
  report.pairedExitCountry=chosen.country;
  await trial('pinned-bridges',physical,false,{hostname:chosen.hostname});await trial('pinned-direct-allowed',physical,true,{hostname:chosen.hostname});
  if(args.matrix!=='pair')for(const country of report.freeCountries.slice(0,2))await trial('country-'+country,physical,false,{country});
 }else report.pairedTrialsSkipped='The connected free exit could not be mapped to the verified list; no hostname was guessed.';
 if(args.matrix==='pair')await trial('wrapped-after-pair',endpoint(outerListener));
 report.finishedAt=new Date().toISOString();writeFileSync(join(root,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
}finally{await stopManagedProcess(core);rmSync(physicalFile,{force:true});rmSync(join(root,'physical-core'),{recursive:true,force:true});for(const suffix of ['','-wal','-shm'])rmSync(join(root,'session.sqlite'+suffix),{force:true});}
