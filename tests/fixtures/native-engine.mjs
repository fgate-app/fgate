import net from 'node:net';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,openSync,closeSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parse} from 'yaml';
import {nativeMihomoConfig} from '../native-mihomo-config.mjs';
export const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port));});
export async function unusedPort(){const server=net.createServer(),port=await listen(server);await new Promise(r=>server.close(r));return port;}
export function stopChild(child){if(child.exitCode!==null || child.signalCode!==null)return Promise.resolve();return new Promise(resolve=>{child.once('close',resolve);child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),3000);timer.unref();});}
export async function ready(port,child){for(let n=0;n<100;n++){if(child.exitCode!==null)throw Error('Test engine exited.');if(await new Promise(resolve=>{const socket=net.connect({host:'127.0.0.1',port});socket.once('connect',()=>{socket.destroy();resolve(true);});socket.once('error',()=>resolve(false));}))return;await new Promise(r=>setTimeout(r,50));}throw Error('Test listener timed out.');}
export const curlViaSocks=(port,url,body)=>new Promise((resolve,reject)=>{const args=['--silent','--show-error','--fail','--max-time','8','--noproxy','','--proxy','socks5h://127.0.0.1:'+port,...(body?['--data-binary','@-']:[]),url];const child=spawn('curl',args,{stdio:['pipe','pipe','pipe']}),chunks=[];child.stdout.on('data',x=>chunks.push(x));child.stderr.resume();child.once('error',reject);child.once('close',code=>resolve({code,data:Buffer.concat(chunks)}));child.stdin.end(body);});
export function createNativeLab(binary,prefix='fg-native-'){
 const root=mkdtempSync(join(tmpdir(),prefix)),children=[];
 function launch(name,config){const dir=join(root,name);mkdirSync(dir);const file=join(dir,'config.json');writeFileSync(file,JSON.stringify(config),{mode:0o600});execFileSync(binary,['-t','-d',dir,'-f',file],{stdio:'pipe',timeout:20000});const fd=openSync(join(dir,'core.log'),'w',0o600);const child=spawn(binary,['-d',dir,'-f',file],{stdio:['ignore',fd,fd]});closeSync(fd);children.push(child);return child;}
 async function client(name,value){const config=parse(nativeMihomoConfig(JSON.stringify(value))),port=await unusedPort();config['mixed-port']=0;config.listeners=config.listeners.filter(row=>row.name==='native-fixture');config.listeners[0].port=port;delete config['external-controller'];delete config.secret;config['log-level']='warning';const child=launch(name,config);await ready(port,child);return {child,port};}
 async function close(){await Promise.all(children.map(stopChild));if(!process.env.FREEDOMGATE_KEEP_NATIVE_FIXTURE)rmSync(root,{recursive:true,force:true});else console.log('Fixture directory: '+root);}
 return {root,launch,client,close};
}
