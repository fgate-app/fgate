import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync,readFileSync,existsSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {startInstallerNetwork} from '../server/installer-network.js';
const [id,command,...args]=process.argv.slice(2);
if(!['system','lantern','geph'].includes(id)||!['go','npm','cargo'].includes(command))throw Error('Invalid build progress command.');
let network,prepared=false,cargoFile,cargoPrevious;
try{
 const previous=process.env.FREEDOMGATE_BUILD_PROXY;
 if(previous && !/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}\/$/.test(previous))throw Error('Invalid build resource adapter.');
 // Older updaters only expose the generic resource route, not Cargo routes.
 // Keep their per-resource gateway selection through this local translation.
 if(!previous || command==='cargo')network=await startInstallerNetwork({...(previous?{fetchImpl:(url,options)=>fetch(previous+'resource/'+Buffer.from(url).toString('base64url'),{signal:options.signal})}:{}),onProgress:value=>{
  if(process.env.FREEDOMGATE_RESOURCE_JOB)console.log('FG_DOWNLOAD_PROGRESS '+JSON.stringify({id,...value}));
  else console.log('Download '+id+'/build resource: '+(value.receivedBytes/1048576).toFixed(1)+(value.totalBytes?' / '+(value.totalBytes/1048576).toFixed(1):'')+' MiB; last data '+Math.max(0,Math.floor((Date.now()-value.lastProgressAt)/1000))+'s ago; '+value.state);
 }});
 const env={...process.env,...network?.environment};
 if(!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}\/$/.test(env.FREEDOMGATE_BUILD_PROXY||''))throw Error('Invalid build resource adapter.');
 if(command==='cargo'){const directory=join(process.cwd(),'.cargo');mkdirSync(directory,{recursive:true});cargoFile=join(directory,'config.toml');cargoPrevious=existsSync(cargoFile)?readFileSync(cargoFile):null;writeFileSync(cargoFile,['[source.crates-io]','replace-with = "fg-build"','[source.fg-build]','registry = '+JSON.stringify('sparse+'+env.FREEDOMGATE_BUILD_PROXY+'cargo-index/'),'[http]','proxy = ""',''].join('\n'),{mode:0o600});}
 if(command==='npm'){execFileSync(process.execPath,[fileURLToPath(new URL('./configure-build-network.mjs',import.meta.url)),'prepare',process.cwd()],{env,stdio:'inherit'});prepared=true;}
 const child=spawn(command,args,{env,stdio:'inherit'});
 const forward=signal=>child.kill(signal);process.on('SIGTERM',forward);process.on('SIGINT',forward);
 try{process.exitCode=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve(code??1));});}
 finally{process.removeListener('SIGTERM',forward);process.removeListener('SIGINT',forward);}
}finally{
 if(cargoFile){if(cargoPrevious)writeFileSync(cargoFile,cargoPrevious);else unlinkSync(cargoFile);}
 if(prepared)execFileSync(process.execPath,[fileURLToPath(new URL('./configure-build-network.mjs',import.meta.url)),'restore',process.cwd()],{stdio:'inherit'});
 await network?.close();
}
