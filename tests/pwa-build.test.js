import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pwaBuildId,offlinePublicFiles} from '../scripts/pwa-build.mjs';
const worker=readFileSync(new URL('../web/pwa/sw.js',import.meta.url),'utf8');
const publicFiles=Object.fromEntries(offlinePublicFiles.map(path=>[path,readFileSync(new URL('../web/public'+path,import.meta.url))]));
const bundle={'assets/app.js':{type:'chunk',code:'export const version=1;',facadeModuleId:'/build/mac/web/main.js'},'assets/style.css':{type:'asset',source:'body{color:red}'},'assets/font.woff2':{type:'asset',source:new Uint8Array([0,255,1,128])}};
const id=(files=bundle,source=worker,publicInputs=publicFiles)=>pwaBuildId(files,source,publicInputs);
test('PWA build ID ignores bundle/public insertion order and non-output metadata',()=>{
 const reversed=Object.fromEntries(Object.entries(bundle).reverse()),publicReversed=Object.fromEntries(Object.entries(publicFiles).reverse());
 reversed['assets/app.js']={...reversed['assets/app.js'],facadeModuleId:'C:\\build\\windows\\main.js',moduleIds:['platform-specific'],map:{timestamp:123}};
 reversed['assets/app.js.map']={type:'asset',source:'debug metadata'};
 reversed['sw.js']={type:'asset',source:'previous generated worker'};
 assert.equal(id(reversed,worker,publicReversed),id());assert.match(id(),/^[a-f0-9]{16}$/);
});
test('worker logic and every cached public file including icons invalidate the ID',()=>{
 assert.notEqual(id(bundle,worker+'\nself.skipWaiting();'),id());
 for(const path of offlinePublicFiles){const changed={...publicFiles,[path]:Buffer.concat([publicFiles[path],Buffer.from([1])])};assert.notEqual(id(bundle,worker,changed),id(),path);}
});
test('runtime file names and raw binary bytes participate in the hash',()=>{
 const changed={...bundle,'assets/font.woff2':{type:'asset',source:new Uint8Array([0,255,1,129])}};
 assert.notEqual(id(changed),id());
 const renamed={...bundle,'assets/renamed.js':bundle['assets/app.js']};delete renamed['assets/app.js'];assert.notEqual(id(renamed),id());
 assert.notEqual(id({...bundle,'assets/app.js':{type:'chunk',code:'export const version=2;'}}),id());
});
test('hash frames files so adjacent payloads cannot masquerade as identical input',()=>{
 const first={a:{type:'asset',source:'ab'},b:{type:'asset',source:'c'}},second={a:{type:'asset',source:'a'},b:{type:'asset',source:'bc'}};
 assert.notEqual(id(first),id(second));
});
test('the worker cache allowlist contains only the existing public offline resources',()=>{
 assert.deepEqual([...offlinePublicFiles].sort(),['/offline.html','/typography.css','/colors.css','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-maskable-512.png','/icons/apple-touch-icon.png'].sort());
 assert.ok(worker.includes("url.pathname.startsWith('/api/')"));assert.ok(worker.includes('fetch(request).catch('));
});

test('Docker frontend stage copies local Vite config dependencies to their expected paths',async()=>{
 const {posix}=await import('node:path'),{statSync}=await import('node:fs');
 const config=readFileSync(new URL('../web/vite.config.js',import.meta.url),'utf8');
 const docker=readFileSync(new URL('../Dockerfile',import.meta.url),'utf8').split(/^FROM /m)[1];
 const moves=[];
 for(const line of docker.split('\n').filter(line=>line.startsWith('COPY ') && !line.includes('--from='))){
  const parts=line.split(/\s+/).slice(1),destination=parts.pop();
  for(const source of parts){const directory=statSync(new URL('../'+source,import.meta.url)).isDirectory();moves.push({source,directory,destination:posix.normalize(destination.endsWith('/') && !directory?posix.join(destination,posix.basename(source)):destination)});}
 }
 for(const match of config.matchAll(/from ['"]([^'"]+)['"]/g)){
  if(!match[1].startsWith('.'))continue;
  const required=posix.normalize(posix.join('web',match[1]));
  assert.ok(moves.some(move=>move.directory?required.startsWith(move.source+'/') && posix.join(move.destination,required.slice(move.source.length+1))===required:move.source===required && move.destination===required),'Missing build dependency: '+required);
 }
});
