import {createHash} from 'node:crypto';

// One allowlist for build inputs and the worker's public-only cache policy.
export const offlinePublicFiles=Object.freeze(['/offline.html','/typography.css','/colors.css','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-maskable-512.png','/icons/apple-touch-icon.png']);

export function pwaBuildId(bundle,worker,publicFiles){
 const entries=[['worker/source',Buffer.from(worker)]];
 for(const [name,file] of Object.entries(bundle)){
  if(name==='sw.js' || name.endsWith('.map'))continue;
  entries.push(['bundle/'+name,Buffer.from(file.type==='chunk'?file.code:file.source)]);
 }
 for(const [name,data] of Object.entries(publicFiles))entries.push(['public/'+name,Buffer.from(data)]);
 // Do not hash Rollup insertion order, absolute source paths or chunk metadata.
 // Names and byte lengths frame binary payloads without concatenation ambiguity.
 entries.sort(([a],[b])=>a<b?-1:a>b?1:0);
 const hash=createHash('sha256');
 for(const [name,data] of entries){hash.update(JSON.stringify([name,data.length]));hash.update('\0');hash.update(data);hash.update('\0');}
 return hash.digest('hex').slice(0,16);
}
