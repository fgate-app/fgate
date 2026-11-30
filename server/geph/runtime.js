import net from 'node:net';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,chmodSync,rmSync,readdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {releaseModule} from '../release-modules.js';
import {unusedPort} from '../xray.js';
import {stopManagedProcess} from '../managed-process.js';
export const gephLock=JSON.parse(readFileSync(new URL('../../packaging/geph.lock.json',import.meta.url)));
export const gephBinary=()=>join(releaseModule('geph').root,'geph-client');
export function verifyGeph(binary,{platform=process.platform,arch=process.arch}={}){
 if(platform!=='linux' || !['arm64','x64'].includes(arch))throw Error('Geph is supported on Linux ARM64 and AMD64.');
 let manifest,data;try{manifest=JSON.parse(readFileSync(join(dirname(binary),'manifest.json')));data=readFileSync(binary);}catch{throw Error('The Geph module is not installed.');}
 if(data.length<20 || data.subarray(0,4).toString('hex')!=='7f454c46' || data[4]!==2 || data[5]!==1 || data.readUInt16LE(18)!==(arch==='arm64'?183:62) || manifest.platform!=='linux-'+(arch==='x64'?'amd64':arch) || manifest.version!==gephLock.version || manifest.transport!=='fg-egress-socks-v1' || manifest.binarySha256!==createHash('sha256').update(data).digest('hex'))throw Error('The Geph module is incompatible or unverified.');
 return manifest;
}
export function gephRpc(endpoint,method,{timeoutMs=2000}={}){
 return new Promise((resolve,reject)=>{let buffer='',done=false;const finish=(error,value)=>{if(done)return;done=true;socket.destroy();error?reject(error):resolve(value);};const socket=net.connect(typeof endpoint==='string'?{path:endpoint}:{port:endpoint,host:'127.0.0.1'},()=>socket.write(JSON.stringify({jsonrpc:'2.0',id:'fg',method,params:[]})+'\n'));socket.setTimeout(timeoutMs,()=>finish(Error('Geph control timed out.')));socket.on('error',()=>finish(Error('Geph control is unavailable.')));socket.on('end',()=>finish(Error('Geph control closed.')));socket.on('data',data=>{buffer+=data;if(buffer.length>1024*1024)return finish(Error('Invalid Geph control response.'));if(buffer.includes('\n'))try{const value=JSON.parse(buffer.split('\n')[0]);if(value.error)throw Error();finish(null,value.result);}catch{finish(Error('Invalid Geph control response.'));}});});
}
export class GephGateway{
 constructor({id,stateDir,secret,wrapEndpoint,binary=gephBinary(),spawnProcess=spawn,verify=verifyGeph,poll=gephRpc}={}){if(typeof id!=='string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id))throw Error('Invalid Geph gateway ID.');Object.assign(this,{id,secret,wrapEndpoint,binary,spawnProcess,verify,poll});this.dir=join(stateDir,'geph',id,createHash('sha256').update(JSON.stringify([secret,wrapEndpoint])).digest('hex').slice(0,24));this.cacheDir=join(stateDir,'geph',id,'account-'+createHash('sha256').update(JSON.stringify([secret,gephLock.upstreamVersion])).digest('hex').slice(0,24));this.state='stopped';this.sockets=new Set();this.stopped=false;this.child=null;this.retries=0;}
 snapshot(){return {state:this.state,startedAt:this.startedAt,udp:false};}
 async start({deferLaunch=false}={}){
  this.verify(this.binary);if(!this.secret || !this.wrapEndpoint?.port)throw Error('Geph requires an account key and managed egress.');
  mkdirSync(this.dir,{recursive:true,mode:0o700});chmodSync(this.dir,0o700);mkdirSync(this.cacheDir,{recursive:true,mode:0o700});chmodSync(this.cacheDir,0o700);this.rawPort=await unusedPort();this.controlDir=mkdtempSync('/tmp/fg-geph-control-');chmodSync(this.controlDir,0o700);this.controlPath=join(this.controlDir,'control.sock');
  const config={...JSON.parse(readFileSync(new URL('./bootstrap.json',import.meta.url))),credentials:{secret:this.secret},cache:join(this.cacheDir,'cache.sqlite'),http_proxy_listen:'127.0.0.1:'+this.rawPort,control_listen:null,control_listen_unix:this.controlPath,control_listen_pipe:null,socks5_listen:null,pac_listen:null,dry_run:false,allow_lan:false,allow_direct:false,passthrough_china:false,spoof_dns:false,port_forward:[]};
  this.configPath=join(this.dir,'client.json');this.egressPath=join(this.dir,'egress.json');writeFileSync(this.configPath,JSON.stringify(config),{mode:0o600});chmodSync(this.configPath,0o600);writeFileSync(this.egressPath,JSON.stringify({port:this.wrapEndpoint.port,username:this.wrapEndpoint.username,password:this.wrapEndpoint.password}),{mode:0o600});chmodSync(this.egressPath,0o600);
  this.gate=net.createServer(client=>{if(this.state!=='running' || this.stopped){client.destroy();return;}const upstream=net.connect(this.rawPort,'127.0.0.1');this.sockets.add(client);this.sockets.add(upstream);const close=()=>{client.destroy();upstream.destroy();this.sockets.delete(client);this.sockets.delete(upstream);};client.on('error',close);upstream.on('error',close);client.on('close',close);upstream.on('close',close);upstream.pipe(client);client.pipe(upstream);});
  await new Promise((resolve,reject)=>{this.gate.once('error',reject);this.gate.listen(0,'127.0.0.1',resolve);});this.port=this.gate.address().port;this.state='connecting';this.startedAt=new Date().toISOString();if(!deferLaunch)this.activate();return this;
 }
 activate(){
  if(this.stopped || this.child)return;clearTimeout(this.restart);this.state='connecting';
  let owned;const failed=()=>{if(this.stopped || owned && this.child!==owned)return;clearTimeout(this.timer);this.state='error';this.drop();const child=this.child;this.child=null;stopManagedProcess(child).catch(()=>{});this.restart=setTimeout(()=>this.activate(),Math.min(30000,1000*2**Math.min(this.retries++,5)));this.restart.unref?.();};
  try{this.child=this.spawnProcess(this.binary,['--config',this.configPath],{stdio:['ignore','ignore','ignore'],env:{...process.env,FG_GEPH_EGRESS_FILE:this.egressPath}});owned=this.child;this.child.once('error',failed);this.child.once('exit',failed);this.tick();}catch{failed();}
 }
 async tick(){
  if(this.stopped || !this.child)return;const owned=this.child;
  try{const info=await this.poll(this.controlPath,'conn_info');if(this.stopped || this.child!==owned)return;const running=info?.state==='Connected' && info.sessions?.length>0;if(!running)this.drop();this.state=running?'running':'connecting';if(running)this.retries=0;}catch{if(!this.stopped && this.child===owned){this.state='connecting';this.drop();}}
  if(!this.stopped && this.child===owned){this.timer=setTimeout(()=>this.tick(),1000);this.timer.unref?.();}
 }
 drop(){for(const socket of this.sockets)socket.destroy();this.sockets.clear();}
 async stop(){this.stopped=true;this.state='stopped';clearTimeout(this.timer);clearTimeout(this.restart);this.drop();const child=this.child;this.child=null;await stopManagedProcess(child);if(this.gate)await new Promise(resolve=>this.gate.close(resolve));for(const file of ['client.json','egress.json'])rmSync(join(this.dir,file),{force:true});if(this.controlDir)rmSync(this.controlDir,{recursive:true,force:true});}
}
export class GephSupervisor{
 constructor({stateDir=process.env.FREEDOMGATE_STATE_DIR || '/var/lib/freedomgate',create=options=>new GephGateway(options)}={}){Object.assign(this,{stateDir,create});this.entries=new Map();this.pending=false;}
 async isRateLimited(id){const row=this.entries.get(id);if(!row)return false;try{return (await gephRpc(row.controlPath,'recent_logs')).some(line=>{try{const entry=JSON.parse(line);return Date.parse(entry.timestamp)>=Date.parse(row.startedAt) && /rate[ _-]?limit/i.test(JSON.stringify(entry.fields));}catch{return false;}});}catch{return false;}}
 available(){try{verifyGeph(gephBinary());return true;}catch{return false;}}
 status(){return Object.fromEntries([...this.entries].map(([id,row])=>[id,row.snapshot()]));}
 async prepare(configs){
  if(this.pending)throw Error('A Geph configuration update is already pending.');this.pending=true;const rows=configs.filter(row=>row.engine==='geph'),created=[],next=new Map();
  try{if(rows.length>1)throw Error('Only one Geph gateway is supported.');for(const config of rows){const key=createHash('sha256').update(JSON.stringify([config.secret,config.wrapEndpoint])).digest('hex');let row=this.entries.get(config.profile_id);if(!row || row.key!==key){row=this.create({id:config.profile_id,stateDir:this.stateDir,secret:config.secret,wrapEndpoint:config.wrapEndpoint});row.key=key;created.push(row);await row.start({deferLaunch:true});}next.set(config.profile_id,row);}}
  catch(error){await Promise.allSettled(created.map(async row=>{await row.stop();rmSync(row.dir,{recursive:true,force:true});}));this.pending=false;throw error;}
  let settled=false;return {bridges:Object.fromEntries([...next].map(([id,row])=>[id,{address:'127.0.0.1',port:row.port,type:'http',udp:false}])),commit:async()=>{if(settled)return;settled=true;try{const old=this.entries;this.entries=next;await Promise.all([...old].filter(([id,row])=>next.get(id)!==row).map(async([id,row])=>{await row.stop();if(next.get(id)?.dir!==row.dir)rmSync(row.dir,{recursive:true,force:true});}));for(const id of new Set([...old.keys(),...next.keys()]))this.pruneCache(id,next.get(id)?.dir,next.get(id)?.cacheDir || old.get(id)?.cacheDir);for(const row of created)row.activate();}finally{this.pending=false;}},rollback:async()=>{if(settled)return;settled=true;try{await Promise.all(created.map(async row=>{await row.stop();rmSync(row.dir,{recursive:true,force:true});}));}finally{this.pending=false;}}};
 }
 pruneCache(id,keep,keepAccount){
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(id))return;
  const root=join(this.stateDir,'geph',id);
  try{for(const name of readdirSync(root))if((/^[a-f0-9]{24}$/.test(name) && join(root,name)!==keep) || (/^account-[a-f0-9]{24}$/.test(name) && join(root,name)!==keepAccount))rmSync(join(root,name),{recursive:true,force:true});}
  catch(error){if(error.code!=='ENOENT')console.error('FreedomGate: unused Geph cache cleanup failed.');}
 }
 async stop(){const old=this.entries;this.entries=new Map();await Promise.all([...old.values()].map(row=>row.stop()));}
}
