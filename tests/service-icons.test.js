import {AccessPointService} from '../server/access-points/service.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {ServiceIconCache,validServiceIcon} from '../server/service-icon-cache.js';
import {ruleIconServices,serviceIconUrl} from '../shared/rule-icons.js';
import {Store} from '../server/store.js';import {createServer} from '../server/index.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const record={size:png.length,sha:createHash('sha1').update('blob '+png.length+'\0').update(png).digest('hex')};
const manifest={repository:'homarr-labs/dashboard-icons',revision:'a'.repeat(40),icons:Object.fromEntries(['one','two','three','four'].map(id=>[id,record]))};
const keys=rule=>ruleIconServices(rule).map(x=>x.icon);
test('Tuya preset and name use the existing pinned Tuya Smart icon',()=>{
 assert.deepEqual(keys({name:'Tuya',presetIds:['tuya']}),['tuya-smart-inc']);
 assert.deepEqual(keys({presets:[{id:'tuya',entries:['unmapped.invalid']}],manualEntries:[]}),['tuya-smart-inc']);
 assert.deepEqual(keys({name:'Tuya'}),['tuya-smart-inc']);
 assert.deepEqual(keys({name:'Custom IoT',entries:['tuya.com','domain:iot.tuyaeu.com','tuyacn.com']}),['tuya-smart-inc']);
 assert.deepEqual(keys({entries:['tuya.com','ec2.fixture.amazonaws.com','192.0.2.1']}),['tuya-smart-inc','amazon-web-services',null]);
 assert.ok(serviceIconUrl(keys({presetIds:['tuya']})[0]).endsWith('/tuya-smart-inc.svg'));
});
test('rules prefer stable preset IDs, deduplicate domains, handle old data and never guess IP ownership',()=>{
 assert.deepEqual(keys({presetIds:['youtube','youtube'],entries:['telegram.org']}),['youtube','telegram']);
 assert.deepEqual(keys({presets:[{id:'youtube',entries:['google.com'] }],manualEntries:[]}),['youtube']);
 assert.deepEqual(keys({entries:['domain:cdn.youtube.com','*.youtube.com','evil-youtube.com','exclude:telegram.org','192.0.2.1']}),['youtube',null]);
 assert.deepEqual(keys({entries:['192.0.2.1','2001:db8::1','192.0.2.0/24']}),[null]);
 assert.deepEqual(keys({name:'Телеграм'}),['telegram']);
 assert.deepEqual(keys({name:'constructor',presetIds:['constructor']}),[null]);
 assert.deepEqual(keys({presetIds:['github']}),['simple-icons--github']);
 assert.deepEqual(keys({presetIds:['vk','wikipedia']}),['simple-icons--vk','simple-icons--wikipedia']);
 assert.deepEqual(keys({entries:['vk.com','ru.wikipedia.org']}),['simple-icons--vk','simple-icons--wikipedia']);
 assert.deepEqual(keys({name:'Википедия'}),['simple-icons--wikipedia']);
 assert.deepEqual(keys({name:'Wikipedia',presetIds:['wikimedia'],presets:[{id:'wikimedia',label:'wikimedia',entries:['mediawiki.org','w.wiki','wikimedia.org','wikipedia.org']}],manualEntries:[]}),['simple-icons--wikipedia']);
 assert.deepEqual(keys({name:'ВКонтакте'}),['simple-icons--vk']);
 assert.equal(keys({presetIds:['youtube','telegram','netflix','spotify','steam']}).length,4);
 assert.doesNotThrow(()=>keys({presetIds:'legacy',entries:null}));
});
test('cache singleflight, persistent offline hit, corrupt repair, negative TTL and bounded storage',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-icons-'));let calls=0,time=1000,fail=false;
 const options={stateDir:dir,manifest,now:()=>time,maxFiles:2,fetchImpl:async()=>{calls++;if(fail)throw Error('offline');return new Response(png);}};
 const cache=new ServiceIconCache(options);
 try{
  const values=await Promise.all(Array.from({length:10},()=>cache.get('one')));assert.equal(calls,1);assert.ok(values.every(x=>x.equals(png)));
  const offline=new ServiceIconCache({...options,fetchImpl:async()=>{throw Error('offline');}});assert.deepEqual(await offline.get('one'),png);offline.close();
  await writeFile(join(cache.root,manifest.revision,'one.png'),Buffer.alloc(png.length));assert.deepEqual(await cache.get('one'),png);assert.equal(calls,2);
  fail=true;assert.equal(await cache.get('two'),null);assert.equal(await cache.get('two'),null);assert.equal(calls,3);time+=60001;fail=false;assert.deepEqual(await cache.get('two'),png);await cache.get('three');assert.equal((await readdir(join(cache.root,manifest.revision))).length,2);
  const before=calls;assert.equal(await cache.get('../one'),null);assert.equal(await cache.get('constructor'),null);assert.equal(calls,before);
 }finally{cache.close();await rm(dir,{recursive:true,force:true});}
});
test('cache rejects wrong hashes and limits concurrent fetches to three',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-icons-'));let active=0,peak=0;
 const cache=new ServiceIconCache({stateDir:dir,manifest,fetchImpl:async()=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,15));active--;return new Response(Buffer.alloc(png.length));}});
 try{assert.deepEqual(await Promise.all(Object.keys(manifest.icons).map(id=>cache.get(id))),[null,null,null,null]);assert.equal(peak,3);}finally{cache.close();await rm(dir,{recursive:true,force:true});}
});
test('icon API requires auth, whitelists immutable paths, serves PNG and conditional responses',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-icons-api-')),store=new Store(':memory:');let calls=0;
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>'),vector={format:'svg',repository:'simple-icons/simple-icons',revision:'c'.repeat(40),path:'icons/vector.svg',size:svg.length,sha:createHash('sha1').update('blob '+svg.length+'\0').update(svg).digest('hex')};
 const apiManifest={...manifest,icons:{...manifest.icons,vector}};
 const server=createServer(store,{accessPoints:new AccessPointService(store,{stateDir:dir}),domainListUpdate:async()=>({ok:true}),telegramOptions:{stateDir:dir},iconOptions:{stateDir:dir,manifest:apiManifest,fetchImpl:async url=>{calls++;return new Response(url.endsWith('.svg')?svg:png);}}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,path='/api/service-icons/'+manifest.revision+'/one.png';
 try{
  assert.equal((await fetch(base+path)).status,401);
  const login=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'test icons password'})}),cookie=login.headers.get('set-cookie').split(';')[0];await login.arrayBuffer();
  assert.equal((await fetch(base+path.replace('one.png','unknown.png'),{headers:{cookie}})).status,404);assert.equal(calls,0);
  const response=await fetch(base+path,{headers:{cookie}});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);
  assert.equal((await fetch(base+path,{headers:{cookie,'if-none-match':response.headers.get('etag')}})).status,304);assert.equal(calls,1);
  const image=await fetch(base+path.replace(manifest.revision,vector.revision).replace('one.png','vector.svg'),{headers:{cookie}});assert.equal((await fetch(base+path.replace('one.png','vector.svg'),{headers:{cookie}})).status,404);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/svg+xml');assert.ok(image.headers.get('content-security-policy').includes('sandbox'));assert.deepEqual(Buffer.from(await image.arrayBuffer()),svg);assert.equal((await fetch(base+path.replace('one.png','vector.png'),{headers:{cookie}})).status,404);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();await rm(dir,{recursive:true,force:true});}
});

test('catalog selects SVG, PNG and WebP URLs and validates exact pinned bytes in every format',async()=>{
 const {default:catalog}=await import('../packaging/service-icons.json',{with:{type:'json'}});
 for(const format of ['svg','png','webp']){const id=Object.keys(catalog.icons).find(id=>catalog.icons[id].format===format);assert.ok(id);assert.ok(serviceIconUrl(id).endsWith('/'+id+'.'+format));}
 assert.ok(serviceIconUrl('youtube').endsWith('.svg'));
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
 const webp=Buffer.alloc(24);webp.write('RIFF');webp.writeUInt32LE(16,4);webp.write('WEBPVP8 ',8);
 const row=(bytes,format)=>({format,size:bytes.length,sha:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')});
 for(const [format,bytes] of [['svg',svg],['png',png],['webp',webp]]){assert.equal(validServiceIcon(bytes,row(bytes,format)),true);assert.equal(validServiceIcon(Buffer.alloc(bytes.length),row(bytes,format)),false);}
 const unsafe=Buffer.from('<svg><script>alert(1)</script></svg>');assert.equal(validServiceIcon(unsafe,row(unsafe,'svg')),false);
 const dir=await mkdtemp(join(tmpdir(),'fg-vector-')),manifest={repository:'homarr-labs/dashboard-icons',revision:'b'.repeat(40),icons:{vector:row(svg,'svg'),raster:row(webp,'webp')}};const paths=[];
 const cache=new ServiceIconCache({stateDir:dir,manifest,fetchImpl:async url=>{paths.push(url);return new Response(url.endsWith('.svg')?svg:webp);}});
 try{assert.deepEqual(await cache.get('vector'),svg);assert.deepEqual(await cache.get('raster'),webp);assert.ok(paths[0].endsWith('/svg/vector.svg'));assert.ok(paths[1].endsWith('/webp/raster.webp'));assert.deepEqual((await readdir(join(cache.root,manifest.revision))).sort(),['raster.webp','vector.svg']);}finally{cache.close();await rm(dir,{recursive:true,force:true});}
});

test('Simple Icons uses its pinned source path and revision, deduplicates and serves offline',async()=>{
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24z"/></svg>'),revision='d'.repeat(40),id='simple-icons--vk';
 const record={repository:'simple-icons/simple-icons',revision,path:'icons/vk.svg',format:'svg',size:svg.length,sha:createHash('sha1').update('blob '+svg.length+'\0').update(svg).digest('hex')};
 const dir=await mkdtemp(join(tmpdir(),'fg-si-')),urls=[],manifest={repository:'homarr-labs/dashboard-icons',revision:'e'.repeat(40),icons:{[id]:record}};
 const cache=new ServiceIconCache({stateDir:dir,manifest,fetchImpl:async url=>{urls.push(url);return new Response(svg);}});
 try{await Promise.all([cache.get(id),cache.get(id)]);assert.deepEqual(urls,[`https://raw.githubusercontent.com/simple-icons/simple-icons/${revision}/icons/vk.svg`]);assert.deepEqual(await readdir(join(cache.root,revision)),[id+'.svg']);const offline=new ServiceIconCache({stateDir:dir,manifest,fetchImpl:async()=>{throw Error('offline');}});assert.deepEqual(await offline.get(id),svg);offline.close();}finally{cache.close();await rm(dir,{recursive:true,force:true});}
});

test('folders share one missing icon slot and retain known logos after many unknown presets',()=>{
 assert.deepEqual(keys({entries:['youtube.com','unknown.invalid','192.0.2.1']}),['youtube',null]);
 assert.deepEqual(keys({presetIds:['missing-a','missing-b','missing-c','missing-d','missing-e']}),[null]);
 assert.deepEqual(keys({presetIds:['missing-a','missing-b','missing-c','missing-d','youtube']}),['youtube',null]);
 assert.deepEqual(keys({presetIds:['youtube','telegram','netflix','spotify','missing-a','missing-b']}),['youtube','telegram','netflix',null]);
});
