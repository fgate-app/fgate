import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createResourceFetch,curlRequest} from '../server/resource-fetch.js';
const response=(status,location)=>({status,body:Buffer.from(status===200?'verified':'redirect'),headers:new Headers(location?{location}:{})});
const body='{"synthetic":"body"}',headers={aUtHoRiZaTiOn:'Bearer SYNTHETIC_SECRET',COOKIE:'session=SYNTHETIC_COOKIE','Proxy-Authorization':'Basic SYNTHETIC_PROXY','X-API-Key':'SYNTHETIC_API_KEY','Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),Accept:'application/octet-stream',Range:'bytes=0-99','If-None-Match':'"synthetic-etag"',Host:'original.example',Referer:'https://original.example/SYNTHETIC_TOKEN'};
function requestLog(log,status,location){return async(url,options)=>{log.push({url,method:options.method,body:options.body,headers:new Headers(options.headers),gateway:options.gateway?.id});return log.length===1?response(status,location):response(200);};}

for(const status of [301,302,303])test('POST '+status+' becomes a body-free GET without leaking credentials across origins',async()=>{
 const log=[],get=createResourceFetch({request:requestLog(log,status,'https://cdn.example/file')});await get('https://api.example/source',{method:'POST',body,headers});
 assert.equal(log.length,2);assert.equal(log[1].method,'GET');assert.equal(log[1].body,undefined);
 for(const name of ['authorization','cookie','proxy-authorization','x-api-key','host','referer','content-type','content-length'])assert.equal(log[1].headers.has(name),false,name);
 for(const name of ['accept','range','if-none-match','user-agent'])assert.ok(log[1].headers.has(name),name);
 assert.equal(log[0].headers.get('authorization'),headers.aUtHoRiZaTiOn);assert.equal(log[0].body,body);
});

for(const status of [307,308])test('same-origin '+status+' preserves method, body and authorization',async()=>{
 const log=[],get=createResourceFetch({request:requestLog(log,status,'/destination')});await get('https://api.example/source',{method:'PUT',body,headers});assert.equal(log[1].method,'PUT');assert.equal(log[1].body,body);assert.equal(log[1].headers.get('authorization'),headers.aUtHoRiZaTiOn);assert.equal(log[1].headers.get('content-length'),headers['Content-Length']);
});

for(const [status,method,withBody] of [[307,'POST',true],[308,'POST',true],[301,'PUT',true],[302,'PUT',true],[307,'GET',true],[308,'POST',false]])test('cross-origin replay is blocked for '+status+'/'+method+'/'+withBody,async()=>{
 const log=[],get=createResourceFetch({request:requestLog(log,status,'https://other.example/receive')});await assert.rejects(get('https://api.example/source',{method,...(withBody?{body}:{}),headers}));assert.equal(log.length,1,'second origin must never be requested');
});

test('303 preserves HEAD; same-origin 303 drops body headers while retaining authorization',async()=>{
 const head=[],getHead=createResourceFetch({request:requestLog(head,303,'/next')});await getHead('https://api.example/source',{method:'HEAD',headers});assert.equal(head[1].method,'HEAD');
 const log=[],get=createResourceFetch({request:requestLog(log,303,'/next')});await get('https://api.example/source',{method:'PUT',body,headers:{...headers,'Content-Encoding':'identity','Content-Language':'en','Transfer-Encoding':'chunked',Trailer:'digest',Expect:'100-continue',Digest:'synthetic','Repr-Digest':'synthetic'}});
 assert.equal(log[1].method,'GET');assert.equal(log[1].body,undefined);assert.equal(log[1].headers.get('authorization'),headers.aUtHoRiZaTiOn);for(const name of ['content-type','content-length','content-encoding','content-language','transfer-encoding','trailer','expect','digest','repr-digest'])assert.equal(log[1].headers.has(name),false,name);
});

test('implicit POST, header normalization and caller options are preserved independently',async()=>{
 const original=new Headers(headers),before=[...original],log=[],get=createResourceFetch({request:requestLog(log,302,'/next')});const options={body,headers:original};await get('https://api.example/source',options);assert.equal(log[0].method,'POST');assert.equal(log[0].headers.get('authorization'),headers.aUtHoRiZaTiOn);assert.equal(log[1].method,'GET');assert.deepEqual([...original],before);assert.equal(options.body,body);
});

test('canonical same origin keeps credentials, but port, scheme and subdomain changes strip them',async()=>{
 for(const [initial,next,same] of [['https://API.example:443/source','https://api.example/next',true],['https://api.example/source','https://api.example:8443/next',false],['http://api.example/source','https://api.example/next',false],['https://api.example/source','https://sub.api.example/next',false]]){
  const log=[],get=createResourceFetch({request:requestLog(log,307,next)});await get(initial,{headers});assert.equal(log[1].headers.has('authorization'),same,next);
 }
});

test('A to B to A never restores stripped headers, and each retry starts from the original request',async()=>{
 const log=[],get=createResourceFetch({request:async(url,options)=>{log.push({url,headers:new Headers(options.headers)});return log.length===1?response(302,'https://other.example/next'):log.length===2?response(302,'https://api.example/return'):response(200);}});await get('https://api.example/source',{headers});assert.equal(log[1].headers.has('authorization'),false);assert.equal(log[2].headers.has('authorization'),false);
 const gateway={id:'working',port:28001,secret:'a'.repeat(64)},paths=[],retry=createResourceFetch({gateways:()=>[gateway],request:async(url,options)=>{paths.push({url,method:options.method,body:options.body,headers:new Headers(options.headers),gateway:options.gateway?.id});if(options.gateway)return response(200);return url.includes('api.example')?response(303,'https://other.example/fail'):response(500);}});
 await retry('https://api.example/source',{method:'POST',body,headers});assert.equal(paths.length,3);assert.equal(paths[2].gateway,'working');assert.equal(paths[2].url,'https://api.example/source');assert.equal(paths[2].method,'POST');assert.equal(paths[2].body,body);assert.equal(paths[2].headers.get('authorization'),headers.aUtHoRiZaTiOn);
});

test('redirect:error and cancellation never send a redirected request',async()=>{
 for(const cancel of [false,true]){const log=[],controller=new AbortController(),get=createResourceFetch({request:async(url,options)=>{log.push(url);if(cancel)controller.abort();return response(302,'https://other.example/next');}});await assert.rejects(get('https://api.example/source',{headers,signal:controller.signal,...(!cancel?{redirect:'error'}:{})}));assert.equal(log.length,1);}
});

test('file redirects still verify only the final resource and retry an invalid final file safely',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-redirect-file-')),destination=join(dir,'asset'),gateway={id:'verified',port:28001,secret:'b'.repeat(64)};let validated=0;const calls=[];
 try{
  const get=createResourceFetch({gateways:()=>[gateway],request:async(url,options)=>{calls.push([url,options.gateway?.id]);await writeFile(destination,options.gateway?'verified':'blocked');return url.includes('api.example')?{...response(302,'https://cdn.example/asset'),body:{length:0},file:destination}:{...response(200),body:{length:8},file:destination};}});
  const result=await get('https://api.example/source',{destination,headers,validateFile:async file=>{validated++;assert.equal(await readFile(file,'utf8'),'verified');}});assert.equal(result.downloadPath,'verified');assert.equal(await readFile(result.downloadedFile,'utf8'),'verified');assert.equal(validated,2);assert.equal(calls.length,4);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('real curl transport never forwards redirected credentials/body to a second HTTP server',async()=>{
 const received=[],servers=[];
 const capture=handler=>createServer((req,res)=>{let data='';req.on('data',chunk=>data+=chunk);req.on('end',()=>handler(req,res,data));});
 const target=capture((req,res,data)=>{received.push({server:'target',method:req.method,headers:req.headers,body:data});res.end('verified');});servers.push(target);await new Promise(resolve=>target.listen(0,'127.0.0.1',resolve));
 const source=capture((req,res,data)=>{received.push({server:'source',method:req.method,headers:req.headers,body:data});if(req.url==='/same-final'){res.end('verified');return;}res.writeHead(req.url==='/same'?307:req.url==='/blocked'?308:303,{location:req.url==='/same'?'/same-final':'http://cdn.fixture.example/file'});res.end('redirect');});servers.push(source);await new Promise(resolve=>source.listen(0,'127.0.0.1',resolve));
 try{
  const get=createResourceFetch({request:(url,options)=>{const value=new URL(url),port=value.hostname==='api.fixture.example'?source.address().port:target.address().port;return curlRequest('http://127.0.0.1:'+port+value.pathname,options);}});
  const requestHeaders={Authorization:headers.aUtHoRiZaTiOn,Cookie:headers.COOKIE,'X-API-Key':headers['X-API-Key'],'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))};
  await get('http://api.fixture.example/cross',{method:'POST',body,headers:requestHeaders,timeoutMs:2000});const other=received.find(row=>row.server==='target');assert.equal(other.method,'GET');assert.equal(other.body,'');for(const name of ['authorization','cookie','x-api-key','content-type','content-length'])assert.equal(other.headers[name],undefined,name);
  const count=received.filter(row=>row.server==='target').length;await assert.rejects(get('http://api.fixture.example/blocked',{method:'POST',body,headers:requestHeaders,timeoutMs:2000}));assert.equal(received.filter(row=>row.server==='target').length,count);
  await get('http://api.fixture.example/same',{method:'POST',body,headers:requestHeaders,timeoutMs:2000});const same=received.at(-1);assert.equal(same.server,'source');assert.equal(same.method,'POST');assert.equal(same.body,body);assert.equal(same.headers.authorization,headers.aUtHoRiZaTiOn);
 }finally{await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));}
});

test('GET release redirects keep signed destination URLs and portable headers for every supported status',async()=>{
 const destination='https://release-assets.githubusercontent.com/asset?signature=synthetic%2Fvalue&expires=123';
 for(const status of [301,302,303,307,308]){const log=[],get=createResourceFetch({request:requestLog(log,status,destination)});await get('https://github.com/project/release',{headers:{...headers,'user-agent':'Synthetic downloader'}});assert.equal(log[1].url,destination);assert.equal(log[1].method,'GET');assert.equal(log[1].body,undefined);assert.equal(log[1].headers.get('user-agent'),'Synthetic downloader');assert.equal(log[1].headers.get('accept'),headers.Accept);assert.equal(log[1].headers.get('range'),headers.Range);assert.equal(log[1].headers.has('authorization'),false);}
});

test('invalid method or header errors cannot echo secrets or start a transport',async()=>{
 let calls=0;const get=createResourceFetch({request:async()=>{calls++;return response(200);}});
 for(const options of [{method:'POST\r\nSYNTHETIC_SECRET'},{headers:{authorization:'Bearer SYNTHETIC_SECRET\r\nInjected: value'}}])await assert.rejects(get('https://api.example/SYNTHETIC_TOKEN',options),error=>!error.message.includes('SYNTHETIC') && /^Invalid resource request/.test(error.message));assert.equal(calls,0);
});
