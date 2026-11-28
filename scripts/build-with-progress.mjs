import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {startInstallerNetwork} from '../server/installer-network.js';
const [id,command,...args]=process.argv.slice(2);
if(!['system','lantern'].includes(id)||!['go','npm'].includes(command))throw Error('Invalid build progress command.');
let network,prepared=false;
try{
 network=await startInstallerNetwork({onProgress:value=>{
  if(process.env.FREEDOMGATE_RESOURCE_JOB)console.log('FG_DOWNLOAD_PROGRESS '+JSON.stringify({id,...value}));
  else console.log('Download '+id+'/build resource: '+(value.receivedBytes/1048576).toFixed(1)+(value.totalBytes?' / '+(value.totalBytes/1048576).toFixed(1):'')+' MiB; last data '+Math.max(0,Math.floor((Date.now()-value.lastProgressAt)/1000))+'s ago; '+value.state);
 }});
 const env={...process.env,...network.environment};
 if(command==='npm'){execFileSync(process.execPath,[fileURLToPath(new URL('./configure-build-network.mjs',import.meta.url)),'prepare',process.cwd()],{env,stdio:'inherit'});prepared=true;}
 const child=spawn(command,args,{env,stdio:'inherit'});
 const forward=signal=>child.kill(signal);process.on('SIGTERM',forward);process.on('SIGINT',forward);
 try{process.exitCode=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve(code??1));});}
 finally{process.removeListener('SIGTERM',forward);process.removeListener('SIGINT',forward);}
}finally{
 if(prepared)execFileSync(process.execPath,[fileURLToPath(new URL('./configure-build-network.mjs',import.meta.url)),'restore',process.cwd()],{stdio:'inherit'});
 await network?.close();
}
