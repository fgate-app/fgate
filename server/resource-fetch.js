import {statSync,rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {PublicError} from './public-error.js';
export function resourceUrl(value){
 let url;try{if(typeof value!=='string' || value.length>8192)throw Error();url=new URL(value);}catch{throw new PublicError('Enter a valid HTTP(S) subscription URL.');}
 const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();
 if(!['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash || host==='localhost' || host.endsWith('.localhost') || /^(?:127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host) || host==='::1' || host==='::' || host.includes(':') && /^(?:fc|fd|fe80:|::ffff:)/i.test(host))throw new PublicError('Enter a public HTTP(S) URL without credentials.');
 return url.href;
}
export function downloadGateways(store,supervisor){
 return store.profiles().filter(p=>p.enabled!==false && !['direct','zapret'].includes(p.engine)).flatMap(profile=>{
  const endpoint=supervisor?.locationEndpoint?.(profile);return endpoint && endpoint.transportState!=='unavailable'?[{id:profile.id,port:endpoint.port,secret:endpoint.secret}]:[];
 });
}
export function validDownloadGateways(rows){return Array.isArray(rows)?rows.slice(0,200).filter(p=>p && typeof p.id==='string' && Number.isInteger(p.port) && p.port>=28000 && p.port<=37999 && typeof p.secret==='string' && /^[a-zA-Z0-9_-]{16,256}$/.test(p.secret)).map(({id,port,secret})=>({id,port,secret})):[];}
function readCurlResponse(bytes,maxBytes){
 let offset=0;
 while(true){
  const end=bytes.indexOf('\r\n\r\n',offset);
  if(end<0 || end+4>65536)throw Error();
  const lines=bytes.subarray(offset,end).toString('latin1').split('\r\n');
  const match=/^HTTP\/\S+ ([1-5]\d{2})(?:\s|$)/.exec(lines.shift());
  if(!match)throw Error();
  const status=Number(match[1]);offset=end+4;
  // 100 Continue and 103 Early Hints precede the final HTTP response.
  if(status<200){if(status===101)throw Error();continue;}
  const headers=new Headers();
  for(const line of lines){const at=line.indexOf(':');if(at<=0)throw Error();headers.append(line.slice(0,at),line.slice(at+1).trim());}
  const body=bytes.subarray(offset);if(body.length>maxBytes)throw Error();
  return {status,headers,body};
 }
}
function downloadAbortError(signal){return new PublicError(signal?.reason?.name==='TimeoutError'?'The download timed out.':'Download cancelled.');}
function curlConfiguration(url,{gateway,method,body,headers={}}){return [...(method?[`request = ${JSON.stringify(method)}`]:[]),...(body!==undefined?[`data = ${JSON.stringify(body)}`]:[]),`url = ${JSON.stringify(url)}`,`proxy = ${JSON.stringify(gateway?'http://127.0.0.1:'+gateway.port:'')}`,...(gateway?[`proxy-user = ${JSON.stringify('fg-geo:'+gateway.secret)}`]:[]),...Object.entries(headers).map(([key,value])=>`header = ${JSON.stringify(key+': '+value)}`)].join('\n')+'\n';}
function curlFileRequest(url,{destination,gateway,signal,maxBytes,timeoutMs=600000,headers,method,body,onProgress,stallTimeoutMs=30000},spawnProcess){
 return new Promise((resolve,reject)=>{
  const child=spawnProcess('curl',['--disable','--config','-','--silent','--show-error','--suppress-connect-headers','--dump-header','-','--output',destination,'--proto','=http,https','--connect-timeout','5','--max-time',String(Math.min(timeoutMs,600000)/1000),'--max-filesize',String(maxBytes),'--noproxy',gateway?'':'*'],{stdio:['pipe','pipe','pipe']});
  let done=false,size=0,lastProgressAt=Date.now(),headerSize=0;const chunks=[],startedAt=Date.now();
  function notice(state){try{const next=statSync(destination).size;if(next!==size){size=next;lastProgressAt=Date.now();}}catch{}try{onProgress?.({receivedBytes:size,totalBytes:null,startedAt,lastProgressAt,state});}catch{}}
  function finish(error,value){if(done)return;done=true;clearInterval(timer);signal?.removeEventListener('abort',abort);if(error){rmSync(destination,{force:true});reject(error);}else resolve(value);}
  function abort(){child.kill('SIGKILL');finish(downloadAbortError(signal));}
  const timer=setInterval(()=>{notice(Date.now()-lastProgressAt>=5000?'waiting':'downloading');if(Date.now()-lastProgressAt>=stallTimeoutMs){child.kill('SIGKILL');finish(new PublicError('The download stalled while waiting for data.'));}},1000);timer.unref();
  child.on('error',()=>finish(new PublicError('The download transport is unavailable.')));child.stderr.on('data',()=>{});
  child.stdout.on('data',chunk=>{headerSize+=chunk.length;if(headerSize>65536){child.kill('SIGKILL');finish(Error('Invalid download headers.'));}else chunks.push(chunk);});
  child.on('close',code=>{if(done)return;try{notice('complete');if(code!==0 || size>maxBytes)throw Error('Release download failed.');const response=readCurlResponse(Buffer.concat(chunks),0);finish(null,{...response,body:{length:size},file:destination});}catch(error){finish(error);}});
  child.stdin.on('error',()=>{});child.stdin.end(curlConfiguration(url,{gateway,headers,method,body}));
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 });
}
export function curlRequest(url,{gateway,signal,maxBytes,timeoutMs=25000,headers={},method,body,onProgress,stallTimeoutMs=30000,destination},spawnProcess=spawn){
 if(destination)return curlFileRequest(url,{gateway,signal,maxBytes,timeoutMs,headers,method,body,onProgress,stallTimeoutMs,destination},spawnProcess);
 return new Promise((resolve,reject)=>{
  const child=spawnProcess('curl',['--disable','--no-buffer','--config','-','--silent','--show-error','--suppress-connect-headers','--dump-header','-','--output','-','--proto','=http,https','--connect-timeout','5','--max-time',String(Math.min(600000,Math.max(1000,timeoutMs))/1000),'--max-filesize',String(maxBytes),'--noproxy',gateway?'':'*'],{stdio:['pipe','pipe','pipe']});
  const chunks=[];let size=0,done=false,offset=null,totalBytes=null,lastNotice=0;
  const startedAt=Date.now();let lastProgressAt=startedAt;
  const notify=state=>{if(!onProgress)return;try{onProgress({receivedBytes:Math.max(0,size-(offset??size)),totalBytes,startedAt,lastProgressAt,state});}catch{}};
  const timer=setInterval(()=>{const now=Date.now();notify(now-lastProgressAt>=5000?'waiting':'downloading');if(now-lastProgressAt>=stallTimeoutMs){child.kill('SIGKILL');finish(new PublicError('The download stalled while waiting for data.'));}},1000);timer.unref();
  notify('downloading');
  function finish(error,value){if(done)return;done=true;clearInterval(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);}
  function abort(){child.kill('SIGKILL');finish(downloadAbortError(signal));}
  child.on('error',()=>finish(new PublicError('The download transport is unavailable.')));child.stderr.on('data',()=>{});
  child.stdout.on('data',chunk=>{if(done)return;size+=chunk.length;if(size>maxBytes+65536){child.kill('SIGKILL');finish(new PublicError('The downloaded file is too large.'));}else {chunks.push(chunk);
   if(offset===null){try{const response=readCurlResponse(Buffer.concat(chunks),maxBytes);offset=size-response.body.length;const length=Number(response.headers.get('content-length'));totalBytes=Number.isSafeInteger(length)&&length>0?length:null;}catch{}}
   if(offset!==null && size>offset)lastProgressAt=Date.now();
   if(Date.now()-lastNotice>=500){lastNotice=Date.now();notify('downloading');}
  }});
  child.once('close',code=>{
   if(done)return;
   if(code!==0)return finish(new PublicError(code===28?'The download timed out.':'Could not download the resource.'));
   try{const response=readCurlResponse(Buffer.concat(chunks),maxBytes);notify('complete');finish(null,response);}catch{finish(new PublicError('Invalid download response.'));}
  });
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
  child.stdin.on('error',()=>{});child.stdin.end(curlConfiguration(url,{gateway,headers,method,body}));
 });
}
// Both module updates and subscriptions use this adapter. Complete bodies are
// bounded before returning, so a truncated download can retry on another path.
export function createResourceFetch({gateways=()=>[],request=curlRequest,maxBytes=128*1024*1024,allowDirect=true}={}){
 return async (input,options={})=>{
  const original=resourceUrl(String(input)),paths=[...(allowDirect?[null]:[]),...validDownloadGateways(await gateways()).filter(gateway=>!options.excludeGatewayIds?.includes(gateway.id))],limit=options.maxBytes ?? maxBytes;
  let lastError;
  for(const gateway of paths){
   if(options.signal?.aborted)throw downloadAbortError(options.signal);
   try{let url=original;
    for(let redirects=0;redirects<=5;redirects++){
     const response=await request(url,{gateway,destination:options.destination,signal:options.signal,maxBytes:limit,timeoutMs:options.timeoutMs,method:options.method,body:options.body,onProgress:options.onProgress?value=>options.onProgress({...value,downloadPath:gateway?'gateway':'direct'}):undefined,stallTimeoutMs:options.stallTimeoutMs,headers:{'User-Agent':'FreedomGate',...options.headers}});
     if([301,302,303,307,308].includes(response.status)){
      if(options.redirect==='error' || redirects===5)throw Error();const location=response.headers.get('location');if(!location)throw Error();const next=resourceUrl(new URL(location,url).href);if(url.startsWith('https:') && !next.startsWith('https:'))throw Error();url=next;continue;
     }
     if((response.status<200 || response.status>=300) && !options.acceptStatus?.(response.status) || response.body.length>limit)throw Error();
     await options.validate?.(response.body,response.headers);
     if(options.destination && response.file)await options.validateFile?.(response.file);
     const result=new Response(response.file?null:response.body,{status:response.status,headers:response.headers});if(response.file)Object.defineProperty(result,'downloadedFile',{value:response.file});Object.defineProperty(result,'downloadPath',{value:gateway?.id || 'direct'});return result;
    }
   }catch(error){if(options.destination)rmSync(options.destination,{force:true});lastError=error;if(options.signal?.aborted)throw downloadAbortError(options.signal);}
  }
  if(lastError instanceof PublicError && ['The download stalled while waiting for data.','The download timed out.'].includes(lastError.message))throw lastError;
  throw new PublicError('The resource is unavailable directly and through the available gateways.');
 };
}
