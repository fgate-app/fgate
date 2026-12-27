import {readFileSync,realpathSync,writeFileSync,renameSync,rmSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {isIP} from 'node:net';
import {networkInterfaces} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const bindingPath=()=>join(process.env.FREEDOMGATE_STATE_DIR || '/var/lib/freedomgate','http-binding.json');
export function recordManagedHttpAddress(address,{path=bindingPath(),pid=process.pid}={}){
 if(!address || !isIP(address.address) || !Number.isInteger(address.port) || address.port<1 || address.port>65535)throw Error('Invalid service HTTP listener.');
 const temporary=path+'.'+pid+'.tmp';
 mkdirSync(dirname(path),{recursive:true,mode:0o700});
 try{writeFileSync(temporary,JSON.stringify({pid,host:address.address,port:address.port}),{mode:0o600,flag:'wx'});renameSync(temporary,path);}finally{rmSync(temporary,{force:true});}
}
export function managedHttpAddress({run=execFileSync,read=readFileSync,path=bindingPath(),interfaces=networkInterfaces}={}){
 for(const unit of ['freedomgate.service','freedomgate-network.service'])run('systemctl',['is-active','--quiet',unit],{timeout:1000,stdio:'pipe'});
 const pid=String(run('systemctl',['show','freedomgate.service','--property=MainPID','--value'],{timeout:1000,stdio:'pipe'})).trim();
 if(!/^[1-9]\d*$/.test(pid))throw Error('The web service is not running.');
 const environmentPath='/proc/'+pid+'/environ';let rawEnvironment;
 try{rawEnvironment=read(environmentPath,'utf8');}catch(error){
  if(!['EACCES','EPERM'].includes(error.code))throw error;
  // A capability-bounded helper cannot inspect another service's proc environment.
  // The web process records its actual listener once after listen(), tied to MainPID.
  const binding=JSON.parse(String(read(path,'utf8')));
  const local=new Set(['0.0.0.0','::',...Object.values(interfaces()).flat().map(row=>row.address)]);
  if(binding.pid!==Number(pid) || !local.has(binding.host) || !Number.isInteger(binding.port))throw Error('Invalid or stale service HTTP binding.');
  rawEnvironment=`HOST=${binding.host}\0PORT=${binding.port}\0`;
 }
 const environment=Object.fromEntries(String(rawEnvironment).split('\0').filter(row=>row.includes('=')).map(row=>{const index=row.indexOf('=');return [row.slice(0,index),row.slice(index+1)];}));
 const port=environment.PORT || '80';if(!/^\d+$/.test(port) || Number(port)<1 || Number(port)>65535)throw Error('Invalid service HTTP port.');
 let host=environment.HOST || '0.0.0.0';if(host==='0.0.0.0')host='127.0.0.1';else if(host==='::')host='::1';
 if(!isIP(host) && host!=='localhost')throw Error('The service HTTP bind address must be a literal IP or localhost.');
 return `http://${isIP(host)===6?'['+host+']':host}:${port}`;
}
export async function installHealth({address=managedHttpAddress,fetchImpl=fetch}={}){
 try{
  const base=address();
  const health=await fetchImpl(base+'/api/health',{signal:AbortSignal.timeout(1500),redirect:'error'});
  if(!health.ok || (await health.json()).ready!==true)return false;
  const session=await fetchImpl(base+'/api/auth/session',{signal:AbortSignal.timeout(1500),redirect:'error'});
  return session.ok && typeof (await session.json()).setupRequired==='boolean';
 }catch{return false;}
}
// Startup includes network and proxy initialization; an open HTTP port alone is insufficient.
export async function waitForInstallHealth({check=installHealth,timeoutMs=120000,intervalMs=1000,now=()=>performance.now(),pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const deadline=now()+timeoutMs;
 while(true){
  if(await check())return true;
  const remaining=deadline-now();if(remaining<=0)return false;
  await pause(Math.min(intervalMs,remaining));
 }
}
let main=false;try{main=!!process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url);}catch{}
if(main)process.exit(await (process.argv.includes('--wait')?waitForInstallHealth():installHealth())?0:1);
