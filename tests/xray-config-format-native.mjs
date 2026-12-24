// Isolated loopback interoperability; no public server or production config.
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import http from 'node:http';
import {XraySupervisor,unusedPort} from '../server/xray.js';
import {xrayRuntimeConfig} from '../server/xray-config-format.js';
import {diagnosticVersion} from '../server/diagnostic-metadata.js';
const execute=promisify(execFile),uuid='c761077e-69c6-4f67-a18f-f94cc4b22426',checks=[];
for(const binary of process.argv.slice(2)){
 const runtime=await diagnosticVersion('xray',binary);assert.equal(runtime.state,'ok');
 const dir=await mkdtemp(join(tmpdir(),'fg-native-format-')),children=[];
 const site=http.createServer((req,res)=>res.end('fg-format-ok'));await new Promise(resolve=>site.listen(0,'127.0.0.1',resolve));
 const port=await unusedPort(),wrapperPort=await unusedPort();
 const server={log:{loglevel:'info'},inbounds:[{listen:'127.0.0.1',port,protocol:'vless',settings:{clients:[{id:uuid}],decryption:'none'},streamSettings:{network:'tcp',security:'none'}},{listen:'127.0.0.1',port:wrapperPort,protocol:'socks',settings:{auth:'password',accounts:[{user:'fixture',pass:'fixture-secret'}],udp:true}}],outbounds:[{protocol:'freedom',settings:{finalRules:[{action:'allow',ip:['127.0.0.1/32']}]}}]};
 const config=join(dir,'server.json');await writeFile(config,JSON.stringify(xrayRuntimeConfig(server,runtime.version)),{mode:0o600});
 try{
  await execute(binary,['run','-test','-config',config]);const child=spawn(binary,['run','-config',config],{stdio:['ignore','pipe','pipe']});child.stdout.on('data',v=>process.stderr.write(v));child.stderr.on('data',v=>process.stderr.write(v));children.push(child);
  const validator=new XraySupervisor({binary,stateDir:dir});await validator.ready({process:child,port});
  for(const flat of [false,true])for(const wrapped of [false,true]){
   const settings={address:'127.0.0.1',port,id:uuid,encryption:'none'};
   const value={outbounds:[{protocol:'vless',settings:flat?settings:{vnext:[{address:settings.address,port,users:[{id:uuid,encryption:'none'}]}]},streamSettings:{network:'tcp',security:'none'}}]};
   console.log(JSON.stringify({checking:runtime.version,flat,wrapped}));
   const client=new XraySupervisor({binary,stateDir:dir,diagnosticLog:v=>process.stderr.write(v)});try{
    const transaction=await client.prepare([{profile_id:'fixture',engine:'xray',config:JSON.stringify(value),...(wrapped?{wrapEndpoint:{port:wrapperPort,username:'fixture',password:'fixture-secret'}}:{})}]);await transaction.commit();
    const endpoint=client.entries.get('fixture');const response=await execute('curl',['-q','--noproxy','','--socks5-hostname','127.0.0.1:'+endpoint.port,'--max-time','5','--silent','--show-error','http://127.0.0.1:'+site.address().port]);assert.equal(response.stdout,'fg-format-ok');
    checks.push({version:runtime.version,input:flat?'flat':'legacy',wrapped,ok:true});
   }finally{for(const entry of client.entries.values())await client.stopEntry(entry);}
  }
 }finally{for(const child of children)if(child.exitCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;}await new Promise(resolve=>site.close(resolve));await rm(dir,{recursive:true,force:true});}
}
assert.ok(checks.length>=4);console.log(JSON.stringify({checks}));
