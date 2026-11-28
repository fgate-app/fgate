import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createResourceFetch} from '../server/resource-fetch.js';
const [destination,sha256]=process.argv.slice(2);
try{
 if(!/^[a-f0-9]{64}$/.test(sha256||''))throw Error();
 const chunks=[];for await(const chunk of process.stdin){chunks.push(chunk);if(chunks.reduce((n,b)=>n+b.length,0)>8192)throw Error();}const url=Buffer.concat(chunks).toString();
 const job=JSON.parse(await readFile(process.env.FREEDOMGATE_RESOURCE_JOB,'utf8'));
 const known=['tor','lantern','outline','frp','mihomo','xray','adguard','zapret'],id=known.includes(process.env.FREEDOMGATE_ACTIVE_MODULE)?process.env.FREEDOMGATE_ACTIVE_MODULE:'system';
 const get=createResourceFetch({gateways:()=>job.gateways||[]});
 const response=await get(url,{timeoutMs:600000,signal:AbortSignal.timeout(600000),onProgress:value=>console.log('FG_DOWNLOAD_PROGRESS '+JSON.stringify({id,...value})),validate:bytes=>{if(createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error();}});
 const temporary=destination+'.download';
 try{await writeFile(temporary,Buffer.from(await response.arrayBuffer()),{mode:0o600});await rename(temporary,destination);}finally{await rm(temporary,{force:true});}
 if(id!=='system')console.log('FG_MODULE_PATH '+id+' '+(response.downloadPath==='direct'?'direct':'gateway'));
}catch{console.error('Could not complete the verified resource download. Check connectivity and retry.');process.exitCode=1;}
