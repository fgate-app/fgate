import {constants} from 'node:fs';
import {writeFile,mkdir,rename,rm,readdir,lstat,open} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {PublicError} from './public-error.js';
async function trimCache(directory,keep){
 const files=[];for(const name of await readdir(directory)){if(!/^[a-f0-9]{64}$/.test(name))continue;const path=join(directory,name);let info;try{info=await lstat(path);}catch(error){if(error.code==='ENOENT')continue;throw error;}if(info.isFile()&&!info.isSymbolicLink())files.push({path,size:info.size,time:info.mtimeMs});}
 let total=files.reduce((sum,file)=>sum+file.size,0);for(const file of files.sort((a,b)=>a.time-b.time)){if(total<=512*1024*1024)break;if(file.path===keep)continue;await rm(file.path,{force:true});total-=file.size;}
}
export async function verifiedResource(fetchImpl,candidate,{destination,cacheDirectory,onProgress}={}){
 if(!/^[a-f0-9]{64}$/.test(candidate.sha256||''))throw new PublicError('Invalid download checksum.');
 const startedAt=Date.now(),limit=128*1024*1024,valid=bytes=>(candidate.size==null || bytes.length===candidate.size) && bytes.length<=limit && createHash('sha256').update(bytes).digest('hex')===candidate.sha256;
 const cached=cacheDirectory?join(cacheDirectory,candidate.sha256):null;
 let transfer;const report=value=>{transfer={...value,totalBytes:value.totalBytes??candidate.size??null};try{onProgress?.(transfer);}catch{}};
 const notify=(state,size)=>report({receivedBytes:size,totalBytes:candidate.size??size,startedAt:transfer?.startedAt??startedAt,lastProgressAt:Date.now(),state,...(['direct','gateway'].includes(transfer?.downloadPath)?{downloadPath:transfer.downloadPath}:{})});
 let bytes;
 if(cached){
  let file;try{
   file=await open(cached,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const info=await file.stat();
   if(info.isFile() && info.size<=limit && (candidate.size==null || info.size===candidate.size)){
    const found=await file.readFile();if(valid(found)){bytes=found;notify('reuse',bytes.length);}
   }
  }catch{}finally{await file?.close();}
 }
 if(!bytes){
  const response=await fetchImpl(candidate.url,{headers:{'User-Agent':'FreedomGate'},timeoutMs:600000,signal:AbortSignal.timeout(600000),maxBytes:limit,onProgress:report,validate:value=>{if(!valid(value))throw new PublicError('The update checksum does not match.');}});
  if(!response.ok)throw new PublicError('Could not download the update.');
  const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>limit || candidate.size!=null && size>candidate.size)throw new PublicError('The update archive is too large.');chunks.push(chunk);}
  bytes=Buffer.concat(chunks);if(!valid(bytes))throw new PublicError('The update checksum does not match.');
  notify('complete',bytes.length);
  if(cached){await mkdir(dirname(cached),{recursive:true,mode:0o700});const pending=cached+'.'+randomUUID();try{await writeFile(pending,bytes,{mode:0o600});await rename(pending,cached);await trimCache(cacheDirectory,cached);}finally{await rm(pending,{force:true});}}
 }
 if(destination)await writeFile(destination,bytes,{mode:0o600});
 return bytes;
}
