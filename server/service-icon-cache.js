import catalog from '../packaging/service-icons.json' with {type:'json'};
import {mkdir,readFile,writeFile,rename,rm,readdir,stat,utimes} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
export function validServiceIcon(bytes,record){
 if(bytes.length!==record.size || bytes.length>1024*1024 || createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==record.sha)return false;
 const format=record.format || 'png';
 if(format==='png')return bytes.length>=33 && bytes.subarray(0,8).equals(signature) && bytes.toString('ascii',12,16)==='IHDR' && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0 && bytes.readUInt32BE(16)<=2048 && bytes.readUInt32BE(20)<=2048;
 if(format==='webp')return bytes.length>=20 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' && bytes.readUInt32LE(4)+8===bytes.length && ['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16));
 if(format==='svg'){
  const text=bytes.toString('utf8');
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(text) && /<\/svg>\s*$/i.test(text) && !/<(?:script|foreignObject)\b|<!DOCTYPE|<!ENTITY|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["'](?:https?:|\/\/|javascript:)/i.test(text);
 }
 return false;
}
export class ServiceIconCache{
 constructor({fetchImpl=fetch,stateDir=process.env.FREEDOMGATE_STATE_DIR || dirname(process.env.FREEDOMGATE_DB || '.data/freedomgate.sqlite'),manifest=catalog,now=Date.now,maxBytes=64*1024*1024,maxFiles=256}={}){
  this.manifest=manifest;this.fetch=fetchImpl;this.root=join(stateDir,'service-icons');this.now=now;this.maxBytes=maxBytes;this.maxFiles=maxFiles;this.pending=new Map();this.failed=new Map();this.queue=[];this.active=0;this.closed=false;this.abort=new AbortController();this.writes=Promise.resolve();
 }
 record(id){return typeof id==='string' && /^[a-z0-9][a-z0-9-]*$/.test(id) && Object.hasOwn(this.manifest.icons,id)?this.manifest.icons[id]:null;}
 cacheId(id){return id;}
 valid(bytes,record){return validServiceIcon(bytes,record);}
 url(id,record){return `https://raw.githubusercontent.com/${record.repository || this.manifest.repository}/${record.revision || this.manifest.revision}/${record.path || (record.format || 'png')+'/'+id+'.'+(record.format || 'png')}`;}
 get(id){
  const record=this.record(id);
  if(this.closed || !record)return Promise.resolve(null);
  if(this.pending.has(id))return this.pending.get(id);
  if(this.pending.size>=64)return Promise.resolve(null);
  const task=this.load(id,record).catch(()=>null).finally(()=>this.pending.delete(id));this.pending.set(id,task);return task;
 }
 async load(id,record){
  const path=join(this.root,record.revision || this.manifest.revision,this.cacheId(id)+'.'+(record.format || 'png'));
  try{const info=await stat(path);if(info.size<=1024*1024 && (record.size===undefined || info.size===record.size)){const bytes=await readFile(path);if(this.valid(bytes,record)){await utimes(path,new Date(),new Date()).catch(()=>{});return bytes;}}await rm(path,{force:true});}catch{}
  if(this.closed || (this.failed.get(id) || 0)>this.now())return null;
  if(this.queue.length>=32)return null;
  return new Promise(resolve=>{this.queue.push({id,path,record,resolve});this.pump();});
 }
 pump(){
  while(!this.closed && this.active<3 && this.queue.length){const row=this.queue.shift();this.active++;this.download(row).then(row.resolve).catch(()=>{this.failed.delete(row.id);this.failed.set(row.id,this.now()+60000);if(this.failed.size>256)this.failed.delete(this.failed.keys().next().value);row.resolve(null);}).finally(()=>{this.active--;this.pump();});}
 }
 async download({id,path,record}){
  const signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(9000)]);
  const response=await this.fetch(this.url(id,record),{signal,redirect:'error',maxBytes:Math.min(record.size ?? 262144,1024*1024),timeoutMs:4000,stallTimeoutMs:6000,validate:bytes=>{if(!this.valid(bytes,record))throw Error('Invalid service icon.');}});
  if(!response.ok)throw Error('Service icon is unavailable.');
  const bytes=Buffer.from(await response.arrayBuffer());if(!this.valid(bytes,record) || signal.aborted || this.closed)throw Error('Invalid service icon.');
  const save=this.writes.then(async()=>{
   if(this.closed)return;
   await mkdir(dirname(path),{recursive:true,mode:0o700});await this.prune(bytes.length);
   const temporary=path+'.'+randomUUID()+'.tmp';
   try{await writeFile(temporary,bytes,{flag:'wx',mode:0o600});if(this.closed)return;await rename(temporary,path);}finally{await rm(temporary,{force:true}).catch(()=>{});}
  });this.writes=save.catch(()=>{});await save;
  return this.closed?null:bytes;
 }
 async prune(incoming){
  const files=[];
  for(const revision of await readdir(this.root,{withFileTypes:true})){
   if(!revision.isDirectory() || !/^[a-f0-9]{40}$/.test(revision.name))continue;
   for(const file of await readdir(join(this.root,revision.name),{withFileTypes:true})){
    if(!file.isFile() || !/^[a-z0-9][a-z0-9-]*\.(?:svg|png|webp|ico)$/.test(file.name))continue;
    const path=join(this.root,revision.name,file.name),info=await stat(path);files.push({path,size:info.size,time:info.mtimeMs});
   }
  }
  let total=files.reduce((sum,row)=>sum+row.size,0),count=files.length;
  for(const file of files.sort((a,b)=>a.time-b.time)){if(total+incoming<=this.maxBytes && count<this.maxFiles)break;await rm(file.path,{force:true});total-=file.size;count--;}
  if(incoming>this.maxBytes)throw Error('Service icon cache capacity exceeded.');
 }
 close(){this.closed=true;this.abort.abort();for(const row of this.queue.splice(0))row.resolve(null);}
}
