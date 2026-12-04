import {UPDATE_SOURCE_FILE} from '../shared/update-source.js';
import {mkdirSync,writeFileSync,renameSync,unlinkSync,openSync,closeSync,fsyncSync,lstatSync,readFileSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';

// Atomic publication defaults to private permissions for configuration state.
export function replaceConfigurationFile(path,bytes,{rename=renameSync,mode=0o600}={}){
 if(bytes===null){try{unlinkSync(path);syncDirectory(dirname(path));}catch(error){if(error.code!=='ENOENT')throw error;}return;}
 mkdirSync(dirname(path),{recursive:true,mode:0o700});const pending=path+'.pending-'+randomUUID();
 try{writeFileSync(pending,bytes,{mode,flag:'wx',flush:true});rename(pending,path);syncDirectory(dirname(path));}
 finally{try{unlinkSync(pending);}catch(error){if(error.code!=='ENOENT')throw error;}}
}

function syncDirectory(path){const file=openSync(path,'r');try{fsyncSync(file);}finally{closeSync(file);}}
export const CONFIGURATION_FILES=Object.freeze(['adguard/AdGuardHome.yaml','domain-lists/catalog.json',UPDATE_SOURCE_FILE]);
const journalFolder=stateDir=>join(stateDir,'configuration-restore');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const invalid=()=>Error('The interrupted configuration restore could not be recovered. Check the local restore journal.');
export function finishConfigurationFiles(stateDir){rmSync(journalFolder(stateDir),{recursive:true,force:true});syncDirectory(stateDir);}
export function beginConfigurationFiles(db,stateDir,previous){
 recoverConfigurationFiles(db,stateDir);
 db.exec('CREATE TABLE IF NOT EXISTS configuration_restore_commit(id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL)');
 mkdirSync(stateDir,{recursive:true,mode:0o700});const folder=journalFolder(stateDir);mkdirSync(folder,{mode:0o700});const id=randomUUID(),files=[];
 try{
  for(const [index,name] of CONFIGURATION_FILES.entries()){
   const bytes=previous[name]??null;if(bytes!==null)replaceConfigurationFile(join(folder,String(index)),bytes);
   files.push({name,sha256:bytes===null?null:digest(bytes)});
  }
  replaceConfigurationFile(join(folder,'journal.json'),JSON.stringify({version:1,id,files}));syncDirectory(stateDir);return id;
 }catch(error){finishConfigurationFiles(stateDir);throw error;}
}
export function commitConfigurationFiles(db,id){db.prepare('INSERT INTO configuration_restore_commit VALUES(1,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token').run(id);}
export function recoverConfigurationFiles(db,stateDir){
 const folder=journalFolder(stateDir);let folderInfo;try{folderInfo=lstatSync(folder);}catch(error){if(error.code==='ENOENT')return;throw invalid();}
 try{
  if(!folderInfo.isDirectory())throw invalid();
  const journal=join(folder,'journal.json');let info;try{info=lstatSync(journal);}catch(error){if(error.code==='ENOENT'){finishConfigurationFiles(stateDir);return;}throw error;}
  if(!info.isFile() || info.size>4096)throw invalid();
  const value=JSON.parse(readFileSync(journal,'utf8'));
  if(value.version!==1 || !/^[a-f0-9-]{36}$/.test(value.id) || !Array.isArray(value.files) || ![CONFIGURATION_FILES.length,2].includes(value.files.length) || value.files.some((file,index)=>file.name!==CONFIGURATION_FILES[index] || file.sha256!==null && !/^[a-f0-9]{64}$/.test(file.sha256)))throw invalid();
  let committed=false;
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='configuration_restore_commit'").get())committed=db.prepare('SELECT token FROM configuration_restore_commit WHERE id=1').get()?.token===value.id;
  if(!committed){
   const previous=value.files.map((entry,index)=>{
    if(entry.sha256===null)return null;const path=join(folder,String(index)),stat=lstatSync(path);if(!stat.isFile() || stat.size>64*1024*1024)throw invalid();const bytes=readFileSync(path);if(digest(bytes)!==entry.sha256)throw invalid();return bytes;
   });
   for(const [index,entry] of value.files.entries())replaceConfigurationFile(join(stateDir,entry.name),previous[index]);
  }
  try{finishConfigurationFiles(stateDir);}catch(error){if(!committed)throw error;}
 }catch{throw invalid();}
}
