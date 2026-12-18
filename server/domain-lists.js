import {validDomainCatalog} from './domain-catalog-validation.js';
import {METACUBE_REPOSITORY,METACUBE_BRANCH,PRESET_LIMIT,presetId,buildMetaCatalog} from './metacube-catalog.js';
import {openCatalogDatabase,isCatalogDatabaseError} from './domain-catalog-db.js';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {normalizeRouteEntry} from '../shared/route-preset-entries.js';
import {DomainSearch} from './domain-search.js';
import {PublicError} from './public-error.js';
import {createGunzip} from 'node:zlib';
import {Readable} from 'node:stream';
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {validRouteEntry} from './route-entries.js';
const REPOSITORY=METACUBE_REPOSITORY;
const ID=presetId;
const bundled=JSON.parse(readFileSync(new URL('../packaging/domain-list-catalog.json',import.meta.url),'utf8'));
export const DOMAIN_PRESETS=bundled.presets;
const TRACKING_PRESETS=[
 {id:'tracking--all',label:'Реклама и трекеры — все',kind:'tracking'},
 {id:'tracking--yandex--telemetry',label:'Яндекс Метрика и AppMetrica',kind:'tracking',hidden:true},
 {id:'tracking--vk--ads',label:'VK — реклама и трекеры',kind:'tracking',hidden:true},
];

export function domainListRef(){
 const lock=JSON.parse(readFileSync(new URL('../packaging/modules.lock.json',import.meta.url),'utf8'));
 const ref=lock.sourceModules?.find(module=>module.id==='metacube-rules')?.commit;
 if(!/^[a-f0-9]{40}$/.test(ref || ''))throw new PublicError("The domain lists version is not pinned.");
 return ref;
}
function records(text){
 const result=[];
 for(const raw of String(text || '').split(/\r?\n/)){
  const line=raw.split('#')[0].trim();if(!line)continue;
  const [token,...attributes]=line.split(/\s+/);
  if(token.startsWith('include:')){
   const category=token.slice(8);if(!ID.test(category))throw new PublicError("Invalid include in the domain list.");
   result.push({category,filters:attributes.filter(value=>value.startsWith('@')).map(value=>value.slice(1))});continue;
  }
  const value=normalizeRouteEntry(token);
  if(value.startsWith('exclude:') || !validRouteEntry(value))throw new PublicError("Unsupported rule in the domain list.");
  result.push({entry:value,attributes:attributes.filter(value=>value.startsWith('@')).map(value=>value.slice(1)),affiliations:attributes.filter(value=>value.startsWith('&')).map(value=>value.slice(1))});
 }
 return result;
}
export function parseDomainList(text){return [...new Set(records(text).filter(row=>row.entry).map(row=>row.entry))].sort();}
function dataDir(){return join(process.env.FREEDOMGATE_STATE_DIR || '/var/lib/freedomgate','domain-lists');}
let catalogCache=null,catalogBuild=null,backgroundCatalog=false,catalogFailure=null;
const preparedListeners=new Set();
export function onDomainCatalogReady(listener){preparedListeners.add(listener);return ()=>preparedListeners.delete(listener);}
function catalogPrepared(){for(const listener of preparedListeners)void Promise.resolve().then(listener).catch(()=>console.error('FreedomGate: prepared domain rules could not be applied.'));}
export function useBackgroundDomainCatalog(enabled=true){backgroundCatalog=enabled;}
function requestCatalogPreparation(){
 const {path}=catalogPaths();let key;try{key=catalogSignature(path);}catch{return;}
 if(catalogFailure?.path===path && catalogFailure.key===key && catalogFailure.until>Date.now())return;
 void prepareDomainCatalog().catch(()=>{catalogFailure={path,key,until:Date.now()+30000};});
}
export function domainCatalogPreparation(){
 const {path}=catalogPaths();let key;try{key=catalogSignature(path);}catch{return {state:"missing"};}
 if(catalogCache?.path===path && catalogCache.key===key)return {state:"ready"};
 if(catalogFailure?.path===path && catalogFailure.key===key && catalogFailure.until>Date.now())return {state:"error",code:"catalog_preparation_failed"};
 return {state:"preparing"};
}
function invalidateCatalog(){catalogCache?.value.close();catalogCache=null;}
function catalogPaths(folder=dataDir()){return {path:join(folder,'catalog.json'),database:join(folder,'catalog-search.sqlite')};}
function catalogSignature(path){const info=statSync(path);return [info.ino,info.mtimeMs,info.size].join(':');}
function indexArguments(source,destination,key){return [fileURLToPath(new URL('./domain-catalog-import.js',import.meta.url)),source,destination,key];}
function openMatchingCatalog(database,key){
 try{const value=openCatalogDatabase(database);if(value.metadata.signature===key && value.metadata.setupFiltersVersion===1)return value;value.close();}catch{}
 return null;
}
function buildCatalogIndex(source,destination,key){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,indexArguments(source,destination,key),{stdio:'ignore',timeout:300000});
  const stop=()=>child.kill();process.once('exit',stop);
  child.once('error',error=>{process.removeListener('exit',stop);reject(error);});
  child.once('close',code=>{process.removeListener('exit',stop);code===0?resolve():reject(new Error('Failed to build the domain catalog index.'));});
 });
}
function splitServicePresets(snapshot){
 const lists={...snapshot.lists},presets=snapshot.presets.map(preset=>({...preset}));
 for(const preset of presets.filter(row=>(row.kind || 'service')==='service')){
  if(preset.id==='vk')preset.label='VK';
  const tracking=[...new Set(['ads','telemetry'].flatMap(attribute=>lists[`tracking--${preset.id}--${attribute}`] || []))].sort();
  if(!tracking.length)continue;
  const id='tracking--'+preset.id;
  if(Object.hasOwn(lists,id))throw new PublicError('Tracker preset names conflict.');
  const excluded=new Set(tracking);lists[preset.id]=lists[preset.id].filter(entry=>!excluded.has(entry));lists[id]=tracking;
  preset.exclusions=tracking;preset.count=lists[preset.id].length;
  presets.push({id,label:preset.label,kind:'tracking',combined:true,serviceId:preset.id,count:tracking.length});
 }
 for(const preset of presets)if(preset.kind==='tracking' && preset.attribute)preset.hidden=true;
 return {...snapshot,version:4,lists,presets};
}
export function normalizeDomainCatalog(value){
 if(!validDomainCatalog(value))return null;
 return value.version===3?splitServicePresets(value):value;
}
// The large JSON parse and index construction stay outside the web process.
export async function prepareDomainCatalog({build=buildCatalogIndex}={}){
 const {path,database}=catalogPaths();
 let key;try{key=catalogSignature(path);}catch(error){if(error.code==='ENOENT')return;throw error;}
 if(catalogCache?.path===path && catalogCache.key===key)return;
 if(catalogBuild){
  const pending=catalogBuild;
  try{await pending.task;}
  catch(error){
   let current=null;try{current=catalogSignature(path);}catch(readError){if(readError.code!=='ENOENT')throw readError;}
   if(pending.path===path && pending.key===current)throw error;
  }
  finally{if(catalogBuild===pending)catalogBuild=null;}
  return prepareDomainCatalog({build});
 }
 const value=openMatchingCatalog(database,key);
 if(value){invalidateCatalog();catalogCache={path,key,value};return;}
 const temporary=database+'.'+randomUUID()+'.tmp';
 const task=(async()=>{
  try{
   await build(path,temporary,key);
   if(catalogSignature(path)!==key)throw new Error('The domain catalog changed while indexing.');
   invalidateCatalog();renameSync(temporary,database);
   catalogCache={path,key,value:openCatalogDatabase(database)};catalogPrepared();
  }finally{rmSync(temporary,{force:true});}
 })();
 const pending={path,key,task};catalogBuild=pending;
 try{await task;}finally{if(catalogBuild===pending)catalogBuild=null;}
}
function storedCatalog({prepare=true}={}){
 const {path,database}=catalogPaths();
 if(catalogBuild?.path===path){try{return catalogCache?.path===path && catalogCache.key===catalogSignature(path)?catalogCache.value:null;}catch{return null;}}
 try{
  const key=catalogSignature(path);
  if(catalogCache?.path===path && catalogCache.key===key)return catalogCache.value;
  invalidateCatalog();
  let value=openMatchingCatalog(database,key);
  if(!value){
   if(!prepare || backgroundCatalog){if(backgroundCatalog)requestCatalogPreparation();return null;}
   const temporary=database+'.'+randomUUID()+'.tmp';
   try{
    const result=spawnSync(process.execPath,indexArguments(path,temporary,key),{encoding:'utf8',timeout:300000,maxBuffer:65536});
    if(result.error || result.status!==0)throw new Error('Failed to build the domain catalog index.');
    renameSync(temporary,database);value=openCatalogDatabase(database);
   }finally{rmSync(temporary,{force:true});}
  }
  catalogCache={path,key,value};return value;
 }catch{invalidateCatalog();return null;}
}
export function domainListSnapshot(){try{return readFileSync(join(dataDir(),'catalog.json'));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
export function restoreDomainListSnapshot(snapshot){
 const folder=dataDir(),path=join(folder,'catalog.json');
 invalidateCatalog();
 if(snapshot===null){rmSync(path,{force:true});rmSync(join(folder,'catalog-search.sqlite'),{force:true});}
 else{mkdirSync(folder,{recursive:true,mode:0o700});const temporary=join(folder,'restore-'+randomUUID()+'.tmp');try{writeFileSync(temporary,snapshot,{mode:0o600});renameSync(temporary,path);}finally{rmSync(temporary,{force:true});}}
}
// Recover once after a cached reader sees damaged pages or a changed schema.
// Do not turn unrelated programming errors or locked databases into rebuilds.
function readCatalog(action,fallback){
 const catalog=storedCatalog();if(!catalog)return fallback;
 try{return action(catalog);}
 catch(error){
  if(!isCatalogDatabaseError(error))throw error;
  invalidateCatalog();rmSync(catalogPaths().database,{force:true});
  const rebuilt=storedCatalog();return rebuilt?action(rebuilt):fallback;
 }
}
export function domainListsStatus({prepare=true}={}){
 const catalog=storedCatalog({prepare}),stored=catalog?{...catalog.metadata,presets:catalog.presets}:null;
 const available=stored?.version>=3?stored.presets:DOMAIN_PRESETS;
 const counts=new Map(available.map(preset=>[preset.id,stored?preset.count || 0:0]));
 const presets=[...available,...TRACKING_PRESETS.filter(preset=>!available.some(item=>item.id===preset.id))];
 return {preparation:domainCatalogPreparation(),loaded:!!stored,partial:!!stored?.partial,repository:stored?.repository || REPOSITORY,branch:METACUBE_BRANCH,ref:stored?.ref || domainListRef(),updatedAt:stored?.updatedAt || null,
  presets:presets.map(preset=>({id:preset.id,label:preset.label || DOMAIN_PRESETS.find(item=>item.id===preset.id)?.label || preset.id,kind:preset.kind || 'service',hidden:!!preset.hidden,combined:!!preset.combined,attribute:preset.attribute || null,categories:[preset.id],count:counts.get(preset.id) || 0,available:!!counts.get(preset.id)}))};
}
export function searchDomainPresets(query){return readCatalog(catalog=>catalog.search(query),[]);}
// HTTP owns its worker; the synchronous helper above is retained for offline callers.
export function createDomainPresetSearch(){
 const worker=new DomainSearch();
 return {close:()=>worker.close(),search:async(query,{signal}={})=>{
  if(!String(query || '').trim() || String(query).length>1024)return [];
  for(let attempt=0;attempt<2;attempt++){
   const catalog=storedCatalog({prepare:false});
   if(!catalog){requestCatalogPreparation();return [];}
   const {path,database}=catalogPaths(),signature=catalogCache.key;
   try{
    const result=await worker.search({path:database,signature,query},{signal});
    try{if(catalogSignature(path)===signature)return result;}catch(error){if(error.code==='ENOENT')return [];throw error;}
   }catch(error){
    if(!isCatalogDatabaseError(error))throw error;
    try{if(catalogSignature(path)!==signature)continue;}catch(readError){if(readError.code==='ENOENT')return [];throw readError;}
    invalidateCatalog();rmSync(database,{force:true});requestCatalogPreparation();return [];
   }
  }
  return [];
 }};
}
export function domainListExclusions(id){return ID.test(id)?readCatalog(catalog=>catalog.entries('exclude:'+id),[]):[];}
export function domainListDomains(id){
 if(!ID.test(id))return null;
 const fallback=[...DOMAIN_PRESETS,...TRACKING_PRESETS].some(preset=>preset.id===id)?[]:null;
 return readCatalog(catalog=>catalog.presets.some(preset=>preset.id===id)?catalog.entries(id):fallback,fallback);
}

// Stream past binary/ASN members; retain only the canonical textual GeoSite/GeoIP files.
export async function readDomainArchive(archive){
 const stream=Readable.from([archive]).pipe(createGunzip()),sources={};let buffer=Buffer.alloc(0),remaining=0,padding=0,id=null,chunks=[],expanded=0,ended=false,metadata=null,pendingPath=null;
 try{for await(const chunk of stream){
  expanded+=chunk.length;if(expanded>512*1024*1024)throw new PublicError('The domain lists archive is too large.');
  buffer=buffer.length?Buffer.concat([buffer,chunk]):chunk;
  while(buffer.length&&!ended){
   if(remaining){const count=Math.min(remaining,buffer.length);if(id||metadata)chunks.push(buffer.subarray(0,count));buffer=buffer.subarray(count);remaining-=count;if(!remaining&&(id||metadata)){const content=Buffer.concat(chunks).toString('utf8');if(metadata)pendingPath=metadata==='long'?content.split('\0')[0]:/(?:^|\n)\d+ path=([^\n]+)\n/.exec(content)?.[1]||pendingPath;else sources[id]=content;chunks=[];id=null;metadata=null;}continue;}
   if(padding){const count=Math.min(padding,buffer.length);buffer=buffer.subarray(count);padding-=count;continue;}
   if(buffer.length<512)break;
   const header=buffer.subarray(0,512);buffer=buffer.subarray(512);if(header.every(byte=>byte===0)){ended=true;break;}
   const text=(a,b)=>header.subarray(a,b).toString().split('\0')[0],name=pendingPath||(text(345,500)?text(345,500)+'/':'')+text(0,100),size=parseInt(text(124,136).trim()||'0',8);
   if(!Number.isSafeInteger(size)||size<0)throw new PublicError('The domain lists archive is corrupt.');
   if(header[156]===120||header[156]===76){if(size>65536)throw new PublicError('Invalid domain list file.');metadata=header[156]===76?'long':'pax';remaining=size;padding=(512-size%512)%512;continue;}
   pendingPath=null;
   const meta=/^[^/]+\/geo\/(geosite|geoip)\/classical\/([^/]+)\.list$/.exec(name),legacy=/^[^/]+\/data\/([^/]+)$/.exec(name);
   if((meta||legacy)&&(header[156]===48||header[156]===0)){
    id=meta?meta[1]+'/'+meta[2]:legacy[1];if(!ID.test(meta?meta[2]:id)||size>16*1024*1024||Object.hasOwn(sources,id))throw new PublicError('Invalid domain list file.');
    if(!size){sources[id]='';id=null;}
   }
   remaining=size;padding=(512-size%512)%512;
  }
 }}finally{stream.destroy();}
 if(remaining||padding||!Object.keys(sources).length||Object.keys(sources).length>10000)throw new PublicError('The domain lists archive is corrupt.');
 return sources;
}
const updates=new Map();
export async function updateDomainLists({fetchImpl=fetch,ref=domainListsStatus().repository===REPOSITORY?domainListsStatus().ref:domainListRef(),sources=null,onProgress=()=>{},onStage=()=>{}}={}){
 const folder=dataDir();
 if(updates.has(folder))return updates.get(folder);
 const task=performUpdate(folder,fetchImpl,ref,sources,onProgress,onStage);
 updates.set(folder,task);
 try{return await task;}finally{updates.delete(folder);}
}
async function performUpdate(folder,fetchImpl,ref,sources,onProgress,onStage){
 if(!/^[a-zA-Z0-9._-]{1,80}$/.test(ref))throw new PublicError("Invalid domain lists version.");
 if(!sources){
  const response=await fetchImpl(`https://codeload.github.com/${REPOSITORY}/tar.gz/${ref}`,{signal:AbortSignal.timeout(600000),redirect:'error',maxBytes:64*1024*1024,timeoutMs:600000,onProgress,validate:bytes=>readDomainArchive(bytes)});
  if(!response.ok)throw new PublicError("Failed to download the catalog: HTTP "+response.status);
  const chunks=[];let size=0;
  if(response.body){for await(const chunk of response.body){size+=chunk.length;if(size>64*1024*1024)throw new PublicError("The domain lists archive is too large.");chunks.push(chunk);}}
  else{const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>64*1024*1024)throw new PublicError("The domain lists archive is too large.");chunks.push(bytes);}
  onStage('verifying');
  sources=await readDomainArchive(Buffer.concat(chunks));
 }
 onStage('installing');
 if(Object.keys(sources).some(id=>id.startsWith('geosite/')))return saveCatalog(folder,buildMetaCatalog(sources,{ref,labels:new Map(DOMAIN_PRESETS.map(p=>[p.id,p.label]))}));
 const ids=Object.keys(sources).sort();
 if(!ids.length || ids.length>10000 || ids.some(id=>!ID.test(id)))throw new PublicError("Invalid domain lists catalog.");
 const parsed=new Map(ids.map(id=>[id,records(sources[id])]));
 // Affiliations add a rule to another list as defined by the upstream format.
 for(const id of ids)for(const row of [...parsed.get(id)])if(row.entry)for(const target of row.affiliations || []){
  if(!parsed.has(target))continue;
  parsed.get(target).push({...row,affiliations:[]});
 }
 const loaded=new Map();
 function load(category,ancestors=[]){
  if(ancestors.includes(category) || ancestors.length>100)throw new PublicError("Cyclic include in domain lists.");
  if(loaded.has(category))return loaded.get(category);
  if(!parsed.has(category))throw new PublicError("Included list not found: "+category);
  const result=new Map();
  for(const row of parsed.get(category)){
   const rows=row.entry?[row]:load(row.category,[...ancestors,category]).filter(item=>row.filters.every(filter=>filter.startsWith('-') || filter.startsWith('!')?!item.attributes.includes(filter.slice(1)):item.attributes.includes(filter)));
   for(const item of rows)result.set(item.entry+'@'+[...item.attributes].sort().join(','),item);
   if(result.size>100000)throw new PublicError("The preset contains too many addresses.");
  }
  const rows=[...result.values()];loaded.set(category,rows);return rows;
 }
 const lists=Object.fromEntries(ids.map(id=>[id,[...new Set(load(id).map(row=>row.entry))].sort()]));
 const updatedAt=new Date().toISOString(),labels=new Map(DOMAIN_PRESETS.map(preset=>[preset.id,preset.label]));
 const presets=ids.map(id=>({id,label:labels.get(id) || id,count:lists[id].length}));
 // Keep upstream attributes: a service's tracking subset must not inherit its
 // ordinary domains, even when a parent service includes that same list.
 const allTracking=new Set();
 for(const category of ids)for(const attribute of ['ads','telemetry']){
  const entries=[...new Set(load(category).filter(row=>row.attributes.includes(attribute)).map(row=>row.entry))].sort();
  if(!entries.length)continue;
  const id=`tracking--${category}--${attribute}`;
  if(Object.hasOwn(lists,id))throw new PublicError("Tracker preset names conflict.");
  lists[id]=entries;entries.forEach(entry=>allTracking.add(entry));
  presets.push({id,label:TRACKING_PRESETS.find(preset=>preset.id===id)?.label || labels.get(category) || category,kind:'tracking',attribute,count:entries.length});
 }
 if(allTracking.size){
  if(Object.hasOwn(lists,'tracking--all'))throw new PublicError("Tracker preset names conflict.");
  lists['tracking--all']=[...allTracking].sort();
  presets.push({...TRACKING_PRESETS[0],count:allTracking.size});
 }
 if(presets.length>10000 || Object.values(lists).some(entries=>entries.length>PRESET_LIMIT))throw new PublicError("The preset contains too many addresses.");
 const snapshot=splitServicePresets({version:3,repository:REPOSITORY,ref,updatedAt,presets,lists});
 if(snapshot.presets.length>10000)throw new PublicError("The preset contains too many addresses.");
 return saveCatalog(folder,snapshot);
}
async function saveCatalog(folder,snapshot){
 mkdirSync(folder,{recursive:true,mode:0o700});
 const {path,database}=catalogPaths(folder);
 const candidate=join(folder,'catalog-'+randomUUID()+'.tmp'),index=candidate+'.sqlite';
 let previous=null;try{previous=catalogSignature(path);}catch(error){if(error.code!=='ENOENT')throw error;}
 try{
  writeFileSync(candidate,JSON.stringify(snapshot),{mode:0o600});
  const key=catalogSignature(candidate);
  await buildCatalogIndex(candidate,index,key);
  let current=null;try{current=catalogSignature(path);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(current!==previous)throw new Error('The domain catalog changed while indexing.');
  // Publish only a complete pair. A crash between renames leaves an index which
  // does not match the old JSON; the next read safely rebuilds it from that JSON.
  invalidateCatalog();renameSync(index,database);renameSync(candidate,path);
  catalogCache={path,key,value:openCatalogDatabase(database)};
 }finally{rmSync(candidate,{force:true});rmSync(index,{force:true});}
 return {repository:snapshot.repository,ref:snapshot.ref,updatedAt:snapshot.updatedAt,presets:snapshot.presets};
}
