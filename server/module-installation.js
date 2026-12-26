import {statSync,readFileSync,openSync,readSync,closeSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const binaries={mihomo:'mihomo',xray:'xray',adguard:'AdGuardHome',zapret:'nfqws2',frp:'frpc'};
const cache=new Map(),limit=128*1024*1024;
function validFile(path,expected,{executable=false,platform}={}){
 const info=statSync(path);if(!info.isFile() || !info.size || info.size>limit || executable && !(info.mode&0o111))return false;
 const signature=[info.dev,info.ino,info.size,info.mtimeMs,info.ctimeMs,info.mode,expected,platform,executable].join(':');
 if(cache.get(path)?.signature===signature)return cache.get(path).valid;
 let descriptor,valid=true;
 try{
  descriptor=openSync(path,'r');const buffer=Buffer.alloc(65536);
  if(executable && platform==='linux'){readSync(descriptor,buffer,0,4,0);valid=buffer.subarray(0,4).equals(Buffer.from([127,69,76,70]));}
  if(valid && expected){if(!/^[a-f0-9]{64}$/.test(expected))valid=false;else{const hash=createHash('sha256');let offset=0,count;while((count=readSync(descriptor,buffer,0,buffer.length,offset))>0){offset+=count;if(offset>limit){valid=false;break;}hash.update(buffer.subarray(0,count));}valid=valid && hash.digest('hex')===expected;}}
 }finally{if(descriptor!==undefined)closeSync(descriptor);}
 cache.set(path,{signature,valid});if(cache.size>128)cache.delete(cache.keys().next().value);return valid;
}
// File evidence is independent of network checks and never inferred from a pinned version.
export function moduleInstallation(id,{root,platform,legacyVersion,legacyVersions=[],bundledDirectory}={}){
 const binary=binaries[id];if(!binary)return {state:'unknown',version:null};
 let directory=join(root,id,'current');
 if(!existsSync(join(directory,binary))){
  const fallback=[legacyVersion,...legacyVersions].filter(version=>typeof version==='string' && /^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,79}$/.test(version)).map(version=>join(root,id,version)).concat(bundledDirectory).find(path=>path && existsSync(join(path,binary)));
  if(fallback)directory=fallback;
 }
 try{
  try{statSync(directory);}catch(error){if(error.code==='ENOENT')return {state:'missing',version:null};throw error;}
  const manifestPath=join(directory,'manifest.json');if(statSync(manifestPath).size>1048576)return {state:'damaged',version:null};
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));if(typeof manifest.version!=='string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(manifest.version))return {state:'damaged',version:null};
  const files=manifest.files || {};if(manifest.binarySha256!==undefined && (typeof manifest.binarySha256!=='string' || !/^[a-f0-9]{64}$/.test(manifest.binarySha256)))return {state:'damaged',version:null};if(typeof files!=='object' || Array.isArray(files) || Object.keys(files).length>64 || Object.values(files).some(hash=>typeof hash!=='string' || !/^[a-f0-9]{64}$/.test(hash)))return {state:'damaged',version:null};
  const names=new Set([binary,...Object.keys(files),...(id==='zapret'?['lua/zapret-lib.lua','lua/zapret-antidpi.lua','lua/zapret-auto.lua','lua/zapret-pcap.lua','lua/zapret-obfs.lua','lua/zapret-tests.lua']:[])]);
  for(const name of names){if(!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(name) || name.split('/').some(part=>part==='..' || part==='.') || !validFile(join(directory,name),files[name] || (name===binary?manifest.binarySha256:undefined),{executable:name===binary,platform}))return {state:'damaged',version:null};}
  return {state:'present',version:manifest.version,verification:manifest.binarySha256 || files[binary]?'checksum':'files'};
 }catch(error){return {state:['EACCES','EPERM'].includes(error.code)?'unknown':'damaged',version:null};}
}
