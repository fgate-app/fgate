import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {curlRequest,createResourceFetch} from '../server/resource-fetch.js';import {verifiedResource} from '../server/verified-resource.js';import {componentProgress} from '../server/system-update-progress.js';import {downloadFraction,downloadLabel} from '../web/src/lib/download-progress.js';
async function local(handler,action){const server=createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));try{await action('http://127.0.0.1:'+server.address().port);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}}
test('real curl reports growing body bytes, size and fresh timestamps without exposing URL secrets',()=>local((req,res)=>{res.writeHead(200,{'Content-Length':'4'});res.write('a');setTimeout(()=>res.write('b'),550);setTimeout(()=>res.end('cd'),1100);},async url=>{
 const values=[];const response=await curlRequest(url+'/PRIVATE_TOKEN',{maxBytes:100,onProgress:v=>values.push(v)});assert.equal(response.body.toString(),'abcd');assert.ok(values.some(v=>v.receivedBytes>0&&v.receivedBytes<4));assert.equal(values.at(-1).receivedBytes,4);assert.equal(values.at(-1).totalBytes,4);assert.equal(values.at(-1).state,'complete');assert.equal(JSON.stringify(values).includes('PRIVATE'),false);
}));
test('stalled transfer is aborted, partial data rejected and heartbeat stopped',()=>local((req,res)=>{res.writeHead(200,{'Content-Length':'4'});res.write('a');},async url=>{
 const values=[];await assert.rejects(curlRequest(url,{maxBytes:100,onProgress:v=>values.push(v),stallTimeoutMs:100}),/stalled/);const count=values.length;await new Promise(r=>setTimeout(r,1100));assert.equal(values.length,count);
}));
test('progress resets per fallback attempt while download source and errors stay sanitized',async()=>{
 const values=[],gateways=[{id:'working',port:28000,secret:'x'.repeat(20)}];const fetch=createResourceFetch({gateways:()=>gateways,request:async(url,o)=>{o.onProgress({receivedBytes:0,totalBytes:4,startedAt:1,lastProgressAt:1,state:'downloading'});if(!o.gateway)throw Error('PRIVATE');return {status:200,headers:new Headers(),body:Buffer.from('abcd')};}});await fetch('https://example.com/PRIVATE',{onProgress:v=>values.push(v)});assert.deepEqual(values.map(v=>v.downloadPath),['direct','gateway']);assert.equal(JSON.stringify(values).includes('PRIVATE'),false);
});
test('only verified complete archives are cached and corrupt cache is downloaded again',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'fg-download-'));try{const bytes=Buffer.from('fixture'),sha256=createHash('sha256').update(bytes).digest('hex'),candidate={url:'https://example.com/PRIVATE',sha256,size:bytes.length};let calls=0;const fetch=async()=>{calls++;return new Response(bytes);};const states=[];
 await verifiedResource(fetch,candidate,{cacheDirectory:directory,onProgress:v=>states.push(v)});await verifiedResource(fetch,candidate,{cacheDirectory:directory,onProgress:v=>states.push(v)});assert.equal(calls,1);assert.equal(states.at(-1).state,'reuse');await writeFile(join(directory,sha256),'damaged');await verifiedResource(fetch,candidate,{cacheDirectory:directory});assert.equal(calls,2);assert.deepEqual(await readFile(join(directory,sha256)),bytes);await assert.rejects(verifiedResource(async()=>new Response('bad'),candidate,{cacheDirectory:join(directory,'other')}),/checksum/);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('installer download protocol is bounded and cannot inject arbitrary resource strings',()=>{
 assert.equal(componentProgress('FG_DOWNLOAD_PROGRESS null'),null);const event={id:'tor',receivedBytes:5,totalBytes:10,startedAt:100,lastProgressAt:150,state:'waiting',url:'SECRET',resource:'SECRET'};const value=componentProgress('FG_DOWNLOAD_PROGRESS '+JSON.stringify(event));assert.equal(value.download.receivedBytes,5);assert.equal(JSON.stringify(value).includes('SECRET'),false);assert.equal(componentProgress('FG_DOWNLOAD_PROGRESS '+JSON.stringify({...event,receivedBytes:-1})),null);assert.equal(componentProgress('FG_DOWNLOAD_PROGRESS '+JSON.stringify({...event,id:'../shell'})),null);assert.equal(downloadFraction(value.download),.5);assert.match(downloadLabel(value.download,5150,(key,p)=>key.replace('{seconds}',p.seconds)),/5 s/);assert.equal(downloadFraction({...value.download,totalBytes:null}),null);
});
test('native installer download fixtures cover heartbeat, cache, timeout and checksum rejection',async()=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');const result=await promisify(execFile)('python3',['-m','unittest','discover','-s','tests','-p','test_download_progress.py']);assert.match(result.stderr,/OK/);
});
test('native build adapter restores npm lockfile after a failed build and preserves tool checksums',async()=>{
 const {mkdir,chmod}=await import('node:fs/promises'),{execFile}=await import('node:child_process'),{promisify}=await import('node:util');const directory=await mkdtemp(join(tmpdir(),'fg-build-progress-'));try{
  await mkdir(join(directory,'bin'));const lock=JSON.stringify({packages:{fixture:{resolved:'https://example.com/archive',integrity:'sha512-fixture'}}});await writeFile(join(directory,'package-lock.json'),lock);const tool=join(directory,'bin/npm');await writeFile(tool,'#!/bin/sh\nnode -e \'const fs=require("fs");const value=JSON.parse(fs.readFileSync("package-lock.json")).packages.fixture;if(!value.resolved.startsWith("http://127.0.0.1:")||value.integrity!=="sha512-fixture")process.exit(1);\'\nexit 9\n');await chmod(tool,0o755);
  const script=new URL('../scripts/build-with-progress.mjs',import.meta.url).pathname;await assert.rejects(promisify(execFile)(process.execPath,[script,'system','npm','ci'],{cwd:directory,env:{...process.env,PATH:join(directory,'bin')+':'+process.env.PATH}}),e=>e.code===9);assert.equal(await readFile(join(directory,'package-lock.json'),'utf8'),lock);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('build resource adapter forwards byte progress while preserving original Go/npm response bytes',async()=>{
 const {startInstallerNetwork}=await import('../server/installer-network.js');const values=[],bytes=Buffer.from('original build archive');const adapter=await startInstallerNetwork({onProgress:value=>values.push(value),fetchImpl:async(url,options)=>{options.onProgress({receivedBytes:4,totalBytes:bytes.length,startedAt:1,lastProgressAt:2,state:'downloading'});return new Response(bytes);}});
 try{const response=await fetch(adapter.environment.GOPROXY+'/fixture/@v/v1.zip');assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);assert.equal(values[0].receivedBytes,4);assert.equal(JSON.stringify(values).includes('golang'),false);assert.ok(adapter.environment.GOSUMDB.startsWith('sum.golang.org '));}finally{await adapter.close();}
});
test('stalled curl is bounded even when no progress observer is attached',()=>local((req,res)=>{res.writeHead(200,{'Content-Length':'4'});res.write('a');},async url=>{
 await assert.rejects(curlRequest(url,{maxBytes:100,stallTimeoutMs:100}),/stalled/);
}));
test('curl distinguishes timeout from cancellation and ignores a late successful close',async()=>{
 await local((req,res)=>{res.writeHead(200,{'Content-Length':'4'});res.write('a');},async url=>{
  await assert.rejects(curlRequest(url,{maxBytes:100,signal:AbortSignal.timeout(40)}),/timed out/);
 });
 const {EventEmitter}=await import('node:events'),{PassThrough}=await import('node:stream');const controller=new AbortController(),values=[];
 const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>{queueMicrotask(()=>child.emit('close',0));return true;};
 const pending=curlRequest('https://example.com',{maxBytes:100,signal:controller.signal,onProgress:value=>values.push(value)},()=>child);
 child.stdout.write('HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\na');controller.abort();
 await assert.rejects(pending,/cancelled/);await new Promise(resolve=>setImmediate(resolve));assert.ok(!values.some(value=>value.state==='complete'));
});
test('verified archive cache rejects symbolic links, oversized files and named pipes before reuse',async()=>{
 const {symlink,open}=await import('node:fs/promises');const directory=await mkdtemp(join(tmpdir(),'fg-cache-audit-'));
 try{
  const bytes=Buffer.from('fixture'),sha256=createHash('sha256').update(bytes).digest('hex'),outside=join(directory,'outside'),cached=join(directory,sha256);await writeFile(outside,bytes);await symlink(outside,cached);let calls=0;
  const fetchImpl=async()=>{calls++;return new Response(bytes);},candidate={url:'https://example.com/archive',sha256};
  await verifiedResource(fetchImpl,candidate,{cacheDirectory:directory});assert.equal(calls,1);assert.equal(await readFile(outside,'utf8'),'fixture');
  const file=await open(cached,'r+');try{await file.truncate(128*1024*1024+1);}finally{await file.close();}
  await verifiedResource(fetchImpl,candidate,{cacheDirectory:directory});assert.equal(calls,2);
  const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');await rm(cached);await promisify(execFile)('mkfifo',[cached]);
  await verifiedResource(fetchImpl,candidate,{cacheDirectory:directory});assert.equal(calls,3);
  await verifiedResource(fetchImpl,candidate,{cacheDirectory:directory});assert.equal(calls,3);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('slow curl data keeps the stall deadline fresh without a progress observer',()=>local((req,res)=>{
 res.writeHead(200,{'Content-Length':'4'});res.write('a');setTimeout(()=>res.write('b'),550);setTimeout(()=>res.end('cd'),1100);
},async url=>{
 const result=await curlRequest(url,{maxBytes:100,stallTimeoutMs:700});assert.equal(result.body.toString(),'abcd');
}));
