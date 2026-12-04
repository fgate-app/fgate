import {readFileSync,lstatSync,chownSync,renameSync,statSync} from 'node:fs';
import {dirname} from 'node:path';
import {parseUpdateSource} from '../shared/update-source.js';
import {replaceConfigurationFile} from './configuration-files.js';
export function readUpdateSource(path,legacy={}){
 try{if(!lstatSync(path).isFile())throw Error('Invalid system update source.');return parseUpdateSource(readFileSync(path,'utf8'));}
 catch(error){if(error.code!=='ENOENT')throw error;}
 return ['release','alpha'].includes(legacy.channel)?legacy.channel:/^[a-f0-9]{40}$/.test(legacy.candidate?.version||'')?'alpha':'release';
}
export function writeUpdateSource(path,channel){
 const bytes=JSON.stringify({channel});parseUpdateSource(bytes);
 try{if(readFileSync(path,'utf8')===bytes)return;}catch(error){if(error.code!=='ENOENT')throw error;}
 replaceConfigurationFile(path,bytes,{rename:(pending,target)=>{
  // The root helper publishes state readable by its unprivileged owner.
  const owner=statSync(dirname(path));if(process.getuid?.()===0)chownSync(pending,owner.uid,owner.gid);renameSync(pending,target);
 }});
}
