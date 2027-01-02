import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {faviconDomain,firstRuleDomain,ruleFaviconUrl} from '../shared/rule-favicon.js';
import {RuleFaviconCache,faviconType} from '../server/rule-favicon-cache.js';
import {ruleIconServices} from '../shared/rule-icons.js';
import {Store} from '../server/store.js';import {createServer} from '../server/index.js';import {requestSections} from '../server/section-access.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
function ico(){const header=Buffer.alloc(22);header.writeUInt16LE(1,2);header.writeUInt16LE(1,4);header[6]=1;header[7]=1;header.writeUInt16LE(1,10);header.writeUInt16LE(32,12);header.writeUInt32LE(png.length,14);header.writeUInt32LE(22,18);return Buffer.concat([header,png]);}
test('missing service brands use the first concrete public rule domain without flattening whole presets',()=>{
 for(const [name,domain] of [['Weather underground','wunderground.com'],['Myheritage','myheritage.com'],['Netcraze','netcraze.ru']]){assert.ok(!ruleIconServices({name,entries:[domain]}).some(row=>row.icon));assert.equal(firstRuleDomain({name,entries:[domain,'example.com']}),domain);}
 assert.equal(firstRuleDomain({entries:['exclude:example.org','192.0.2.1','keyword:example','regexp:^a','full:WWW.Example.com.','second.example.com']}),'www.example.com');
 assert.equal(firstRuleDomain({manualEntries:[],presets:[{entries:['*.сайт.рф']}]}),'xn--80aswg.xn--p1ai');
 assert.equal(firstRuleDomain({entries:['example.org'],manualEntries:['example.com']}),'example.org');
 assert.equal(faviconDomain('0x7f000001'),null);assert.equal(faviconDomain('1.2.3.4'),null);
 for(const value of ['http://example.com','example.com:443','fgate.home','router.lan','example.local','test.invalid','x.onion','foo.arpa','example.com/a','x.com@127.0.0.1','foo%2f.com','::1','bad..com',null])assert.equal(faviconDomain(value),null,String(value));
 assert.equal(firstRuleDomain({entries:Array(5000).fill('192.0.2.0/24').concat('example.com')}),'example.com');
});
test('favicon validation accepts raster/ICO and rejects HTML, SVG, invalid offsets, oversized images and nested ICO',()=>{
 assert.equal(faviconType(png),'image/png');assert.equal(faviconType(ico()),'image/x-icon');
 const bad=ico();bad.writeUInt32LE(0xffffffff,18);
 const nested=ico();nested.set(ico().subarray(0,22),22);
 for(const bytes of [Buffer.from('<html>error</html>'),Buffer.from('<svg><script/></svg>'),bad,nested,Buffer.alloc(262145),Buffer.alloc(3)])assert.equal(faviconType(bytes),null);
});
test('favicon cache reuses bounded icon queue, singleflight, offline storage and negative TTL',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-favicon-'));let now=1000,calls=0,fail=false;const urls=[];
 const options={stateDir:dir,now:()=>now,maxFiles:2,fetchImpl:async(url,options)=>{calls++;urls.push(url);assert.equal(options.redirect,'error');assert.equal(options.maxBytes,262144);if(fail)throw Error('offline');return new Response(png);}};
 const cache=new RuleFaviconCache(options);
 try{
  assert.ok((await Promise.all(Array.from({length:10},()=>cache.get('myheritage.com')))).every(bytes=>bytes.equals(png)));assert.equal(calls,1);assert.deepEqual(urls,['https://icons.duckduckgo.com/ip3/myheritage.com.ico']);
  const offline=new RuleFaviconCache({...options,fetchImpl:async()=>{throw Error('offline');}});assert.deepEqual(await offline.get('myheritage.com'),png);offline.close();
  fail=true;assert.equal(await cache.get('netcraze.ru'),null);assert.equal(await cache.get('netcraze.ru'),null);assert.equal(calls,2);now+=60001;fail=false;assert.deepEqual(await cache.get('netcraze.ru'),png);
  await cache.get('wunderground.com');const revision=(await readdir(cache.root))[0];assert.equal((await readdir(join(cache.root,revision))).length,2);
  assert.equal(await cache.get('fgate.home'),null);assert.equal(await cache.get(null),null);
  const path=join(cache.root,revision,cache.cacheId('wunderground.com')+'.ico');await writeFile(path,'not an image');assert.deepEqual(await cache.get('wunderground.com'),png);
 }finally{cache.close();await rm(dir,{recursive:true,force:true});}
});
test('favicon API requires rule access, validates domains and returns safe image headers without fetching arbitrary URLs',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-favicon-api-')),store=new Store(':memory:');let calls=0;
 const server=createServer(store,{telegramOptions:{stateDir:dir},faviconOptions:{stateDir:dir,fetchImpl:async(url)=>{calls++;assert.equal(url,'https://icons.duckduckgo.com/ip3/myheritage.com.ico');return new Response(ico());}}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,path=ruleFaviconUrl('myheritage.com');
 try{
  assert.equal((await fetch(base+path)).status,401);assert.equal(calls,0);
  const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password:'Synthetic favicon fixture password'})});const cookie=setup.headers.get('set-cookie').split(';')[0];await setup.arrayBuffer();
  for(const invalid of ['127.0.0.1','fgate.home','evil.com%2Fpath','a.com%40localhost'])assert.equal((await fetch(base+'/api/rule-favicons/v1/'+invalid,{headers:{cookie}})).status,404);assert.equal(calls,0);
  const result=await fetch(base+path,{headers:{cookie}});assert.equal(result.status,200);assert.equal(result.headers.get('content-type'),'image/x-icon');assert.equal(result.headers.get('x-content-type-options'),'nosniff');assert.match(result.headers.get('content-security-policy'),/sandbox/);assert.deepEqual(Buffer.from(await result.arrayBuffer()),ico());assert.deepEqual(requestSections(path,'GET'),['rules']);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();await rm(dir,{recursive:true,force:true});}
});

test('favicon failure cache is bounded and close cancels queued downloads',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-favicon-bounds-'));let active=0,peak=0;
 const cache=new RuleFaviconCache({stateDir:dir,fetchImpl:async()=>{active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,1));active--;throw Error('offline');}});
 try{for(let i=0;i<270;i++)await cache.get('s'+i+'.example.com');assert.equal(cache.failed.size,256);await Promise.all(Array.from({length:20},(_,i)=>cache.get('c'+i+'.example.com')));assert.ok(peak<=3);}finally{cache.close();}
 const pending=new RuleFaviconCache({stateDir:dir,fetchImpl:(_url,{signal})=>new Promise((_resolve,reject)=>{if(signal.aborted)reject(Error('cancelled'));else signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});})});
 try{const values=Array.from({length:10},(_,i)=>pending.get('q'+i+'.example.com'));await new Promise(resolve=>setTimeout(resolve,30));pending.close();assert.deepEqual(await Promise.all(values),Array(10).fill(null));assert.equal(await pending.get('example.com'),null);}finally{pending.close();await rm(dir,{recursive:true,force:true});}
});
