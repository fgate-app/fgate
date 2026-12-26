import {statSync,createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {parseDocument} from 'yaml';
import {diagnosticVersion} from './diagnostic-metadata.js';
import {needsMihomoVersionCheck,mihomoCompatibilityError} from '../shared/mihomo-versions.js';
const versions=new Map();
export async function checkMihomoCompatibility(binary,proxies,{execute}={}){
 if(!needsMihomoVersionCheck(proxies))return null;
 let key;try{const s=statSync(binary);key=[binary,s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');}catch{}
 let pending=!execute && key && versions.get(key);
 if(!pending){pending=diagnosticVersion('mihomo',binary,{execute});if(!execute && key){versions.set(key,pending);if(versions.size>32)versions.delete(versions.keys().next().value);}}
 const result=await pending;if(result.state!=='ok' && key)versions.delete(key);
 return mihomoCompatibilityError(proxies,result.version);
}

// Read only the managed proxy section, never the large generated rule lists.
export async function readMihomoProxies(path){
 const stream=createReadStream(path,{encoding:'utf8'}),lines=createInterface({input:stream,crlfDelay:Infinity});let active=false,size=0,section='';
 try{for await(const line of lines){
  if(!active){if(line==='proxies:')active=true;continue;}
  if(/^\S/.test(line))break;
  size+=line.length;if(size>16*1024*1024)throw Error('Could not read the existing mihomo proxy configuration.');
  section+=line+'\n';
 }}finally{lines.close();stream.destroy();}
 if(!active)return [];
 const doc=parseDocument('proxies:\n'+section,{uniqueKeys:true,schema:'core'});
 if(doc.errors.length)throw Error('Could not read the existing mihomo proxy configuration.');
 const proxies=doc.toJS({maxAliasCount:20})?.proxies;
 if(proxies===null)return [];
 if(!Array.isArray(proxies) || proxies.some(row=>!row || typeof row!=='object' || Array.isArray(row)))throw Error('Could not read the existing mihomo proxy configuration.');
 return proxies;
}
