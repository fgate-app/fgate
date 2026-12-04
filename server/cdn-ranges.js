// Official diagnostic reference only; never used for routing or DNS rules.
import {PublicError} from './public-error.js';
import {BlockList,isIP} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,statSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createResourceFetch} from './resource-fetch.js';
export const cdnSource=Object.freeze({id:'cloudflare-public-proxy',provider:'Cloudflare',url:'https://api.cloudflare.com/client/v4/ips',reference:'https://www.cloudflare.com/ips/',terms:'https://www.cloudflare.com/website-terms/'});
export const limits=Object.freeze({bytes:128*1024,rangesPerFamily:2048,staleMs:7*24*60*60*1000});
const digest=value=>createHash('sha256').update(value).digest('hex'),pendingUpdates=new Set();
const fail=code=>Object.assign(new PublicError(({invalid:'Invalid CDN range data.',unavailable:'No valid CDN snapshot is available.',busy:'A CDN range update is already running.'})[code] || 'CDN range operation failed.'),{code:'CDN_'+code.toUpperCase()});
const canonical=({ipv4,ipv6})=>JSON.stringify({ipv4,ipv6});
function ranges(values,family){
 if(!Array.isArray(values) || !values.length || values.length>limits.rangesPerFamily)throw fail('invalid');
 return [...new Set(values.map(value=>{
  if(typeof value!=='string' || value.length>80 || value.includes('%'))throw fail('invalid');
  const parts=value.split('/');if(parts.length!==2 || isIP(parts[0])!==family || !/^(0|[1-9]\d*)$/.test(parts[1]))throw fail('invalid');
  const prefix=Number(parts[1]);if(prefix<(family===4?8:16) || prefix>(family===4?32:128))throw fail('invalid');
  // Node handles both address families and subnet arithmetic; no custom IP parser.
  const block=new BlockList();block.addSubnet(parts[0],prefix,'ipv'+family);return value.toLowerCase();
 }))].sort();
}
export function parseCdnResponse(bytes){
 if(Buffer.byteLength(bytes)>limits.bytes)throw fail('invalid');
 let data;try{data=JSON.parse(bytes.toString());}catch{throw fail('invalid');}
 const value=data?.result;
 if(data?.success!==true || !Array.isArray(data.errors) || data.errors.length || !value || typeof value.etag!=='string' || !/^[\x21-\x7e]{1,128}$/.test(value.etag))throw fail('invalid');
 return {upstreamEtag:value.etag,ipv4:ranges(value.ipv4_cidrs,4),ipv6:ranges(value.ipv6_cidrs,6)};
}
function validSnapshot(data){
 if(data?.schemaVersion!==1 || data.source!==cdnSource.id || data.sourceUrl!==cdnSource.url || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(data.fetchedAt || '') || !Number.isFinite(Date.parse(data.fetchedAt)))throw fail('invalid');
 const parsed=parseCdnResponse(Buffer.from(JSON.stringify({success:true,errors:[],result:{etag:data.upstreamEtag,ipv4_cidrs:data.ipv4,ipv6_cidrs:data.ipv6}})));
 if(canonical(parsed)!==canonical(data) || digest(canonical(parsed))!==data.sha256)throw fail('invalid');
 return {...data,...parsed};
}
function atomicWrite(path,bytes){
 const temporary=path+'.'+randomUUID()+'.tmp';
 try{writeFileSync(temporary,bytes,{mode:0o600,flag:'wx',flush:true});renameSync(temporary,path);}
 finally{rmSync(temporary,{force:true});}
}
export class CdnRanges {
 constructor({directory,fetchImpl=createResourceFetch(),now=()=>Date.now(),commit=atomicWrite}={}){
  if(typeof directory!=='string' || !directory)throw new TypeError('An explicit CDN cache directory is required.');
  this.directory=resolve(directory);this.fetchImpl=fetchImpl;this.now=now;this.commit=commit;
 }
 readFile(name){try{const path=join(this.directory,name);if(statSync(path).size>limits.bytes*2)return null;return validSnapshot(JSON.parse(readFileSync(path,'utf8')));}catch{return null;}}
 read(){const current=this.readFile('current.json');if(current)return {data:current,cacheState:'current'};const previous=this.readFile('previous.json');return previous?{data:previous,cacheState:'previous'}:null;}
 snapshot(){
  const value=this.read(),data=value?.data,now=this.now();
  const metadata=Object.freeze({source:cdnSource.id,provider:cdnSource.provider,sourceUrl:cdnSource.url,reference:cdnSource.reference,terms:cdnSource.terms,loaded:!!data,cacheState:value?.cacheState || 'unavailable',upstreamEtag:data?.upstreamEtag || null,sha256:data?.sha256 || null,fetchedAt:data?.fetchedAt || null,stale:!!data && (now-Date.parse(data.fetchedAt)>limits.staleMs || Date.parse(data.fetchedAt)>now+300000),counts:Object.freeze({ipv4:data?.ipv4.length || 0,ipv6:data?.ipv6.length || 0})});
  const entries=data?[...data.ipv4,...data.ipv6].map(cidr=>{const [ip,prefix]=cidr.split('/'),block=new BlockList();block.addSubnet(ip,Number(prefix),'ipv'+isIP(ip));return {cidr,block};}):[];
  return Object.freeze({metadata,lookup(address){
   const family=typeof address==='string' && !address.includes('%')?isIP(address):0;
   if(!family)return {...metadata,state:'unavailable',reason:'invalid-ip',matchedCidr:null};
   if(!data)return {...metadata,state:'unavailable',reason:'list-unavailable',matchedCidr:null};
   const match=entries.find(entry=>entry.block.check(address,'ipv'+family));
   return {...metadata,state:match?'in-source':'not-in-source',reason:null,matchedCidr:match?.cidr || null};
  }});
 }
 async inspect({onProgress}={}){
  const response=await this.fetchImpl(cdnSource.url,{signal:AbortSignal.timeout(15000),timeoutMs:15000,maxBytes:limits.bytes,redirect:'error',validate:parseCdnResponse,onProgress});
  if(response.status!==200 || !response.body)throw fail('invalid');
  let size=0;const chunks=[];for await(const chunk of response.body){size+=chunk.length;if(size>limits.bytes)throw fail('invalid');chunks.push(Buffer.from(chunk));}
  const parsed=parseCdnResponse(Buffer.concat(chunks));return {...parsed,sha256:digest(canonical(parsed))};
 }
 async update({expected,onProgress,onStage=()=>{}}={}){
  if(pendingUpdates.has(this.directory))throw fail('busy');pendingUpdates.add(this.directory);
  try{
   const parsed=await this.inspect({onProgress});if(expected && parsed.sha256!==expected)throw fail('invalid');
   const data={schemaVersion:1,source:cdnSource.id,sourceUrl:cdnSource.url,fetchedAt:new Date(this.now()).toISOString(),...parsed};
   validSnapshot(data);onStage('installing');mkdirSync(this.directory,{recursive:true,mode:0o700});
   const current=this.readFile('current.json');if(current)this.commit(join(this.directory,'previous.json'),JSON.stringify(current));
   this.commit(join(this.directory,'current.json'),JSON.stringify(data));
   return this.snapshot().metadata;
  }finally{pendingUpdates.delete(this.directory);}
 }
}
