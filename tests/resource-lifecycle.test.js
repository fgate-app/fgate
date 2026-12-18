import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtempSync,existsSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {curlRequest,createResourceFetch} from '../server/resource-fetch.js';
import {execute} from '../server/access-points/ssh.js';
import {BoundedBytes} from '../server/bounded-bytes.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function waitFor(predicate){const deadline=Date.now()+2000;while(!predicate()){assert.ok(Date.now()<deadline,'Expected asynchronous state did not arrive');await new Promise(resolve=>setTimeout(resolve,2));}}
function child(){const value=new EventEmitter();value.stdout=new PassThrough();value.stderr=new PassThrough();value.stdin=new PassThrough();value.signals=[];value.kill=signal=>{value.signals.push(signal);return true;};return value;}
const headers='HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\n';
async function local(handler,action){const server=createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{await action('http://127.0.0.1:'+server.address().port);}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
function folder(action){const dir=mkdtempSync(join(tmpdir(),'fg-lifecycle-'));return Promise.resolve().then(()=>action(dir)).finally(()=>rmSync(dir,{recursive:true,force:true}));}
test('bounded chunks keep exact UTF-8 and bounded metadata for tiny and large pieces',()=>{
 const bytes=Buffer.from('Привет 🌍'.repeat(8000)),collector=new BoundedBytes(bytes.length);
 for(const byte of bytes)assert.equal(collector.push(Buffer.from([byte])),true);
 assert.deepEqual(collector.buffer(),bytes);assert.equal(collector.blocks.length,Math.ceil(bytes.length/65536));assert.equal(collector.push(Buffer.from('x')),false);assert.equal(collector.length,bytes.length);
});
test('curl abort waits for close, ignores late bytes and preserves first sanitized error',async()=>{
 const c=child(),controller=new AbortController(),values=[];let settled=false,args;
 const pending=curlRequest('https://example.com/PRIVATE',{maxBytes:8,body:'SECRET',gateway:{port:28000,secret:'PROXY_SECRET'},signal:controller.signal,onProgress:value=>values.push(value)},(_bin,a)=>{args=a;return c;}).finally(()=>{settled=true;});
 c.stdout.write(headers+'a');controller.abort();c.stdout.write('LATE');c.emit('error',Error('SECRET'));await tick();assert.equal(settled,false);assert.deepEqual(c.signals,['SIGKILL']);assert.doesNotMatch(args.join(' '),/PRIVATE|SECRET/);
 c.emit('close',0);await assert.rejects(pending,/cancelled/);assert.equal(values.some(v=>v.state==='complete'),false);const count=values.length;await tick();assert.equal(values.length,count);
});
test('file overflow is checked before write and old process closes before cleanup or gateway retry',()=>folder(async dir=>{
 const path=join(dir,'archive'),children=[],spawn=()=>{const c=child();children.push(c);return c;};
 const fetch=createResourceFetch({gateways:()=>[{id:'one',port:28000,secret:'x'.repeat(20)}],request:(url,options)=>curlRequest(url,options,spawn)});
 writeFileSync(path,'');const pending=fetch('https://example.com/archive',{destination:path,maxBytes:4});await waitFor(()=>children.length===1);
 children[0].stdout.write(headers+'abcd');await tick();children[0].stdout.write('overflow');await tick();assert.equal(children.length,1);assert.deepEqual(children[0].signals,['SIGKILL']);assert.ok(readFileSync(path).length<=4);
 children[0].stdout.write('late');children[0].emit('close',null);await waitFor(()=>children.length===2);assert.equal(children.length,2);
 children[1].stdout.write(headers+'new');children[1].emit('close',0);const result=await pending;assert.equal(result.downloadPath,'one');assert.equal(readFileSync(path,'utf8'),'new');
}));
test('incremental informational headers, split separators and exact body limit work in memory and file',()=>folder(async dir=>{
 for(const destination of [undefined,join(dir,'file')]){
  const c=child(),bytes=Buffer.from('HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 103 Early Hints\r\nLink: </x>\r\n\r\n'+headers+'🌍');
  const pending=curlRequest('https://example.com',{maxBytes:4,destination},()=>c);
  for(const byte of bytes)c.stdout.write(Buffer.from([byte]));c.emit('close',0);const result=await pending;assert.equal(result.status,200);assert.equal(result.headers.get('link'),null);assert.equal((destination?readFileSync(destination):result.body).toString(),'🌍');
 }
}));
test('headers have independent cumulative cap and invalid response is not body slack',async()=>{
 for(const raw of ['HTTP/1.1 200 OK\r\nX: '+'a'.repeat(65536),'HTTP/1.1 101 Switching Protocols\r\n\r\n',('HTTP/1.1 103 Early Hints\r\n\r\n').repeat(3000)]){
  const c=child();let settled=false;const pending=curlRequest('https://example.com',{maxBytes:100000},()=>c).finally(()=>{settled=true;});
  c.stdout.write(raw);await tick();assert.equal(settled,false);assert.deepEqual(c.signals,['SIGKILL']);c.emit('close',null);await assert.rejects(pending,/Invalid download/);
 }
});
test('file cancellation waits for child and closed writer; aborted input spawns nothing',()=>folder(async dir=>{
 const path=join(dir,'file'),c=child(),controller=new AbortController();let settled=false;
 writeFileSync(path,'');const pending=curlRequest('https://example.com',{destination:path,maxBytes:20,signal:controller.signal},()=>c).finally(()=>{settled=true;});c.stdout.write(headers+'part');await tick();controller.abort();await tick();assert.equal(settled,false);assert.equal(existsSync(path),true);
 c.emit('close',null);await assert.rejects(pending,/cancelled/);assert.equal(existsSync(path),false);
 let calls=0;await assert.rejects(curlRequest('https://example.com',{destination:path,maxBytes:20,signal:controller.signal},()=>{calls++;}),/cancelled/);assert.equal(calls,0);assert.equal(existsSync(path),false);
}));
test('deadline works independently from curl and waits for delayed close',async()=>{
 const c=child();let settled=false;const pending=curlRequest('https://example.com',{maxBytes:20,timeoutMs:20},()=>c).finally(()=>{settled=true;});
 await new Promise(resolve=>setTimeout(resolve,45));assert.deepEqual(c.signals,['SIGKILL']);assert.equal(settled,false);c.emit('close',0);await assert.rejects(pending,/timed out/);
});
test('spawn failure and file I/O errors reject safely after owned process close',()=>folder(async dir=>{
 for(const destination of [undefined,join(dir,'missing','file')]){
  const c=child();let settled=false;const pending=curlRequest('https://example.com',{maxBytes:20,destination},()=>c).finally(()=>{settled=true;});
  if(destination){await waitFor(()=>c.signals.includes('SIGKILL'));assert.ok(c.signals.includes('SIGKILL'));}else c.emit('error',Error('SECRET'));
  await tick();assert.equal(settled,false);c.emit('close',null);await assert.rejects(pending,error=>!/SECRET/.test(error.message));
 }
}));
test('real curl bounds streaming unknown lengths and removes partial files',()=>local((_req,res)=>{res.writeHead(200);res.write('1234');setTimeout(()=>res.end('56789'),20);},url=>folder(async dir=>{
 for(const destination of [undefined,join(dir,'file')]){await assert.rejects(curlRequest(url,{maxBytes:5,destination}));if(destination)assert.equal(existsSync(destination),false);}
})));
test('real curl handles UTF-8, informational responses and files with byte progress',()=>local((_req,res)=>{res.writeEarlyHints({link:'</x>'});res.writeHead(200,{'Content-Length':'8'});res.write(Buffer.from('🌍'));setTimeout(()=>res.end(Buffer.from('🌍')),20);},url=>folder(async dir=>{
 const path=join(dir,'file'),values=[];const result=await curlRequest(url,{maxBytes:8,destination:path,onProgress:v=>values.push(v)});assert.equal(readFileSync(path,'utf8'),'🌍🌍');assert.equal(result.body.length,8);assert.equal(values.at(-1).receivedBytes,8);assert.equal(values.at(-1).totalBytes,8);assert.equal(values.at(-1).state,'complete');
})));
test('SSH preserves split UTF-8 and caps stderr bytes',async()=>{
 const c=child(),pending=execute('ssh',[],{},()=>c),bytes=Buffer.from('Привет 🌍');for(const byte of bytes)c.stdout.write(Buffer.from([byte]));c.stderr.write(Buffer.alloc(9000,120));c.stderr.write(Buffer.alloc(9000,120));c.emit('close',0);const result=await pending;assert.equal(result.output,'Привет 🌍');assert.equal(Buffer.byteLength(result.error),8192);
});
test('SSH overflow and timeout wait for close and ignore late output',async()=>{
 for(const timeout of [false,true]){const c=child();let settled=false;const pending=execute('ssh',[],{maxOutput:4,timeout:timeout?10:1000},()=>c).finally(()=>{settled=true;});
  if(timeout)await new Promise(resolve=>setTimeout(resolve,30));else c.stdout.write('12345');await tick();assert.equal(settled,false);assert.deepEqual(c.signals,['SIGKILL']);c.stdout.write('LATE');c.emit('close',0);await assert.rejects(pending,timeout?/timed out/:/too large/);
 }
});
test('native files enforce unknown-length limit even without curl max-filesize support',()=>local((_req,res)=>{res.writeHead(200);res.end(Buffer.alloc(200000,120));},url=>folder(async dir=>{
 const {spawn}=await import('node:child_process'),path=join(dir,'large');let owned;
 const request=(_binary,args,options)=>{const index=args.indexOf('--max-filesize');args.splice(index,2);owned=spawn('curl',args,options);return owned;};
 await assert.rejects(curlRequest(url,{destination:path,maxBytes:1000},request),/too large/);assert.equal(existsSync(path),false);assert.throws(()=>process.kill(owned.pid,0),{code:'ESRCH'});
})));
test('native cancellation, deadline and stalled file transfers reap their children before removal',()=>local((_req,res)=>{res.writeHead(200);res.write('a');},url=>folder(async dir=>{
 const {spawn}=await import('node:child_process');
 for(const mode of ['abort','deadline','stall']){
  const path=join(dir,mode),controller=new AbortController();let owned;
  const pending=curlRequest(url,{destination:path,maxBytes:100,signal:controller.signal,timeoutMs:mode==='deadline'?40:5000,stallTimeoutMs:mode==='stall'?30:30000},(binary,args,options)=>(owned=spawn(binary,args,options)));
  if(mode==='abort')setTimeout(()=>controller.abort(),40);
  await assert.rejects(pending,mode==='abort'?/cancelled/:mode==='deadline'?/timed out/:/stalled/);assert.equal(existsSync(path),false);assert.throws(()=>process.kill(owned.pid,0),{code:'ESRCH'});
 }
})));
test('native file backpressure preserves a multi-megabyte stream with a fixed memory path',()=>local((_req,res)=>{res.writeHead(200);res.end(Buffer.alloc(3*1024*1024,120));},url=>folder(async dir=>{
 const path=join(dir,'large'),result=await curlRequest(url,{destination:path,maxBytes:3*1024*1024});assert.equal(result.body.length,3*1024*1024);assert.deepEqual(readFileSync(path),Buffer.alloc(3*1024*1024,120));
})));
test('native SSH executor reassembles split UTF-8, bounds output and waits for killed child',async()=>{
 const result=await execute(process.execPath,['-e',"const b=Buffer.from('Привет 🌍');let i=0;const t=setInterval(()=>{if(i<b.length)process.stdout.write(b.subarray(i,i+++1));else clearInterval(t)},1)"]);
 assert.equal(result.output,'Привет 🌍');
 const {spawn}=await import('node:child_process');let owned;
 await assert.rejects(execute(process.execPath,['-e',"process.stdout.write('x'.repeat(10000));setInterval(()=>{},1000)"],{maxOutput:100},(binary,args,options)=>(owned=spawn(binary,args,options))),/too large/);assert.throws(()=>process.kill(owned.pid,0),{code:'ESRCH'});
});
test('missing executables fail without leaking or leaving a partial file',()=>folder(async dir=>{
 const path=join(dir,'file'),{spawn}=await import('node:child_process');await assert.rejects(curlRequest('https://example.com',{destination:path,maxBytes:100},(_binary,args,options)=>spawn('/missing/fg-synthetic',args,options)),/unavailable/);assert.equal(existsSync(path),false);
 await assert.rejects(execute('/missing/fg-synthetic',[]),/unavailable/);
}));
test('failed cleanup stops fallback and does not expose a local path',()=>folder(async dir=>{
 let calls=0;const fetch=createResourceFetch({gateways:()=>[{id:'one',port:28000,secret:'x'.repeat(20)}],request:async()=>{calls++;throw Error('PRIVATE');}});
 await assert.rejects(fetch('https://example.com',{destination:dir}),{message:'Could not remove the partial download.'});assert.equal(calls,1);
}));
