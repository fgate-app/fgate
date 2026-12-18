import {createWriteStream,rmSync} from 'node:fs';
import {BoundedBytes} from './bounded-bytes.js';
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
function curlResponseParser(){
 const bytes=Buffer.allocUnsafe(65536);let length=0,start=0,delimiter=0,response=null;
 return {
  get response(){return response;},
  push(chunk){
   if(response)return chunk;
   let index=0;
   while(index<chunk.length){
    if(length===bytes.length)throw new PublicError('Invalid download response.');
    const byte=chunk[index++];bytes[length++]=byte;delimiter=((delimiter<<8)|byte)>>>0;
    if(delimiter!==0x0d0a0d0a)continue;
    const lines=bytes.subarray(start,length-4).toString('latin1').split('\r\n');
    const match=/^HTTP\/\S+ ([1-5]\d{2})(?:\s|$)/.exec(lines.shift());
    if(!match)throw new PublicError('Invalid download response.');
    const status=Number(match[1]);start=length;delimiter=0;
    if(status<200){if(status===101)throw new PublicError('Invalid download response.');continue;}
    const headers=new Headers();
    for(const line of lines){const at=line.indexOf(':');if(at<=0)throw new PublicError('Invalid download response.');headers.append(line.slice(0,at),line.slice(at+1).trim());}
    response={status,headers};return chunk.subarray(index);
   }
   return chunk.subarray(index);
  }
 };
}
function removePartialDownload(path){try{rmSync(path,{force:true});}catch{throw new PublicError('Could not remove the partial download.');}}
function downloadAbortError(signal){return new PublicError(signal?.reason?.name==='TimeoutError'?'The download timed out.':'Download cancelled.');}
function curlConfiguration(url,{gateway,method,body,headers={}}){return [...(method?[`request = ${JSON.stringify(method)}`]:[]),...(body!==undefined?[`data = ${JSON.stringify(body)}`]:[]),`url = ${JSON.stringify(url)}`,`proxy = ${JSON.stringify(gateway?'http://127.0.0.1:'+gateway.port:'')}`,...(gateway?[`proxy-user = ${JSON.stringify('fg-geo:'+gateway.secret)}`]:[]),...Object.entries(headers).map(([key,value])=>`header = ${JSON.stringify(key+': '+value)}`)].join('\n')+'\n';}
export function curlRequest(url,{gateway,signal,maxBytes,timeoutMs,headers={},method,body,onProgress,stallTimeoutMs=30000,destination},spawnProcess=spawn){
 if(signal?.aborted)return Promise.reject(downloadAbortError(signal));
 if(!Number.isSafeInteger(maxBytes) || maxBytes<0)return Promise.reject(new PublicError('Invalid download size limit.'));
 const duration=Math.min(600000,Math.max(1,timeoutMs ?? (destination?600000:25000)));
 return new Promise((resolve,reject)=>{
  const configuration=curlConfiguration(url,{gateway,headers,method,body});
  const child=spawnProcess('curl',['--disable','--no-buffer','--config','-','--silent','--show-error','--suppress-connect-headers','--dump-header','-','--output','-','--proto','=http,https','--connect-timeout','5','--max-time',String(duration/1000),'--max-filesize',String(maxBytes),'--noproxy',gateway?'':'*'],{stdio:['pipe','pipe','pipe']});
  const parser=curlResponseParser(),chunks=destination?null:new BoundedBytes(maxBytes),startedAt=Date.now();
  let receivedBytes=0,totalBytes=null,lastProgressAt=startedAt,lastNotice=0,failure=null,settled=false,childClosed=false,fileClosed=!destination;
  const writer=destination?createWriteStream(destination,{mode:0o600}):null;
  function notify(state){try{onProgress?.({receivedBytes,totalBytes,startedAt,lastProgressAt,state});}catch{}}
  function cleanup(){clearInterval(timer);clearTimeout(deadline);signal?.removeEventListener('abort',abort);}
  function finish(){
   if(settled || !childClosed || !fileClosed)return;
   settled=true;cleanup();
   if(failure){try{if(destination)removePartialDownload(destination);}catch(error){failure=error;}reject(failure);return;}
   notify('complete');resolve({...parser.response,body:destination?{length:receivedBytes}:chunks.buffer(),...(destination?{file:destination}:{})});
  }
  function stop(error){
   if(failure || settled)return;failure=error;cleanup();
   if(!childClosed)try{child.kill('SIGKILL');}catch{}
   writer?.destroy();child.stdout.resume();finish();
  }
  function abort(){stop(downloadAbortError(signal));}
  const timer=setInterval(()=>{const idle=Date.now()-lastProgressAt;notify(idle>=5000?'waiting':'downloading');if(idle>=stallTimeoutMs)stop(new PublicError('The download stalled while waiting for data.'));},1000);timer.unref();
  const deadline=setTimeout(()=>stop(new PublicError('The download timed out.')),duration);deadline.unref();
  writer?.once('error',()=>stop(new PublicError('Could not save the downloaded file.')));
  writer?.once('close',()=>{fileClosed=true;finish();});
  child.once('error',()=>stop(new PublicError('The download transport is unavailable.')));
  child.stderr.on('data',()=>{});
  child.stdout.on('error',()=>stop(new PublicError('Invalid download response.')));
  child.stdout.on('data',chunk=>{
   if(failure || settled)return;
   try{
    const bytes=parser.push(chunk);
    if(parser.response && totalBytes===null){const value=Number(parser.response.headers.get('content-length'));if(Number.isSafeInteger(value)&&value>0)totalBytes=value;}
    if(bytes.length>maxBytes-receivedBytes){stop(new PublicError('The downloaded file is too large.'));return;}
    receivedBytes+=bytes.length;
    if(bytes.length){
     lastProgressAt=Date.now();
     if(writer){if(!writer.write(bytes)){child.stdout.pause();writer.once('drain',()=>{if(!failure)child.stdout.resume();});}}
     else chunks.push(bytes);
    }
    if(Date.now()-lastNotice>=500){lastNotice=Date.now();notify('downloading');}
   }catch{stop(new PublicError('Invalid download response.'));}
  });
  child.once('close',code=>{
   childClosed=true;
   if(!failure && code!==0)stop(new PublicError(code===28?'The download timed out.':'Could not download the resource.'));
   if(!failure && !parser.response)stop(new PublicError('Invalid download response.'));
   if(!failure)writer?.end();finish();
  });
  child.stdin.on('error',()=>{});
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();else {notify('downloading');try{child.stdin.end(configuration);}catch{stop(new PublicError('The download transport is unavailable.'));}}
 });
}
// Only non-credential download headers survive a change of origin. In
// particular, unknown integration headers may themselves contain API keys.
const portableResourceHeaders=new Set(['accept','accept-encoding','accept-language','user-agent','cache-control','pragma','range','if-range','if-match','if-none-match','if-modified-since','if-unmodified-since']);
const bodyRequestHeaders=new Set(['transfer-encoding','trailer','expect','digest','repr-digest']);
function initialResourceRequest(url,options){
 const method=options.method || (options.body===undefined?'GET':'POST');
 if(typeof method!=='string' || !/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]+$/.test(method))throw new PublicError('Invalid resource request method.');
 let headers;try{headers=new Headers(options.headers ?? undefined);}catch{throw new PublicError('Invalid resource request headers.');}
 if(!headers.has('user-agent'))headers.set('user-agent','FreedomGate');
 return {url,method:method.toUpperCase(),body:options.body,headers:Object.fromEntries(headers)};
}
function redirectedResourceRequest(state,status,location){
 const previous=new URL(state.url),target=new URL(location,previous),url=resourceUrl(target.href);
 if(previous.protocol==='https:' && target.protocol!=='https:')throw Error('Insecure resource redirect.');
 let {method,body,headers}=state;
 if(([301,302].includes(status) && method==='POST') || status===303 && !['GET','HEAD'].includes(method)){
  method='GET';body=undefined;
  headers=Object.fromEntries(Object.entries(headers).filter(([name])=>!name.startsWith('content-') && !bodyRequestHeaders.has(name)));
 }
 if(target.origin!==previous.origin){
  if(!['GET','HEAD'].includes(method) || body!==undefined)throw Error('Cross-origin resource replay is not allowed.');
  headers=Object.fromEntries(Object.entries(headers).filter(([name])=>portableResourceHeaders.has(name)));
 }
 return {url,method,body,headers};
}
// Both module updates and subscriptions use this adapter. Complete bodies are
// bounded before returning, so a truncated download can retry on another path.
export function createResourceFetch({gateways=()=>[],request=curlRequest,maxBytes=128*1024*1024,allowDirect=true}={}){
 return async (input,options={})=>{
  const initial=initialResourceRequest(resourceUrl(String(input)),options),paths=[...(allowDirect?[null]:[]),...validDownloadGateways(await gateways()).filter(gateway=>!options.excludeGatewayIds?.includes(gateway.id))],limit=options.maxBytes ?? maxBytes;
  let lastError;
  for(const gateway of paths){
   if(options.signal?.aborted)throw downloadAbortError(options.signal);
   try{let state={...initial,headers:{...initial.headers}};
    for(let redirects=0;redirects<=5;redirects++){
     if(options.signal?.aborted)throw downloadAbortError(options.signal);
     const response=await request(state.url,{gateway,destination:options.destination,signal:options.signal,maxBytes:limit,timeoutMs:options.timeoutMs,method:state.method,body:state.body,onProgress:options.onProgress?value=>options.onProgress({...value,downloadPath:gateway?'gateway':'direct'}):undefined,stallTimeoutMs:options.stallTimeoutMs,headers:state.headers});
     if([301,302,303,307,308].includes(response.status)){
      if(options.redirect==='error' || redirects===5)throw Error();const location=response.headers.get('location');if(!location)throw Error();state=redirectedResourceRequest(state,response.status,location);continue;
     }
     if((response.status<200 || response.status>=300) && !options.acceptStatus?.(response.status) || response.body.length>limit)throw Error();
     await options.validate?.(response.body,response.headers);
     if(options.destination && response.file)await options.validateFile?.(response.file);
     const result=new Response(response.file?null:response.body,{status:response.status,headers:response.headers});if(response.file)Object.defineProperty(result,'downloadedFile',{value:response.file});Object.defineProperty(result,'downloadPath',{value:gateway?.id || 'direct'});return result;
    }
   }catch(error){if(options.destination)removePartialDownload(options.destination);lastError=error;if(options.signal?.aborted)throw downloadAbortError(options.signal);}
  }
  if(lastError instanceof PublicError && ['The download stalled while waiting for data.','The download timed out.'].includes(lastError.message))throw lastError;
  throw new PublicError('The resource is unavailable directly and through the available gateways.');
 };
}
