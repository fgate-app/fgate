import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {verifiedRelease,verifyReleaseArchive,releasePlatform,releaseAssetUrl} from '../server/ready-release.js';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const bytes=Buffer.from('prepared archive'),sha256=createHash('sha256').update(bytes).digest('hex');
const inventory={schema:1,version:'0.2.0',commit:'a'.repeat(40),assets:Object.fromEntries(['linux-arm64','linux-amd64'].map(platform=>[platform,{name:`freedomgate-0.2.0-${platform}.tar.gz`,size:bytes.length,sha256}]))};
function signed(row=inventory){const index=Buffer.from(JSON.stringify(row));return [index,sign(null,index,privateKey).toString('base64')];}
test('signed release selects the native platform and rejects unknown architectures',()=>{
 for(const [arch,platform] of [['arm64','linux-arm64'],['x64','linux-amd64']]){assert.equal(releasePlatform(arch),platform);const row=verifiedRelease(...signed(),{key:publicKey,platform});assert.equal(row.asset.name,`freedomgate-0.2.0-${platform}.tar.gz`);assert.equal(releaseAssetUrl(row.version,row.asset.name),`https://github.com/fgate-app/fgate/releases/download/v0.2.0/${row.asset.name}`);}
 assert.throws(()=>verifiedRelease(...signed(),{key:publicKey,platform:'linux-ia32'}),/Unsupported/);
});
test('modified inventory, an unrelated signing key, corrupt or truncated archives are rejected',()=>{
 const [index,signature]=signed();assert.throws(()=>verifiedRelease(Buffer.concat([index,Buffer.from(' ')]),signature,{key:publicKey}),/signature/);
 assert.throws(()=>verifiedRelease(index,signature,{key:generateKeyPairSync('ed25519').publicKey}),/signature/);
 const row=verifiedRelease(index,signature,{key:publicKey,platform:'linux-arm64'});verifyReleaseArchive(bytes,row.asset);
 for(const value of [Buffer.from('broken archive!!'),bytes.subarray(1)])assert.throws(()=>verifyReleaseArchive(value,row.asset),/checksum/);
});
test('even signed metadata cannot redirect installation to another repository or unsafe asset',()=>{
 for(const name of ['../../install.sh','https://evil.invalid/archive','freedomgate-0.2.0-linux-amd64.tar.gz']){
  const row=structuredClone(inventory);row.assets['linux-arm64'].name=name;
  assert.throws(()=>verifiedRelease(...signed(row),{key:publicKey,platform:'linux-arm64'}),/Unsupported/);
 }
});
test('prepared extractor rejects traversal, duplicate files, symlinks and removes partial output',async()=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 await promisify(execFile)('python3',['-B','-c',`
import io,pathlib,subprocess,tarfile,tempfile,sys
with tempfile.TemporaryDirectory() as tmp:
 root=pathlib.Path(tmp)
 for i,(name,link,duplicate) in enumerate([('../escape',False,False),('/escape',False,False),('safe',True,False),('safe',False,True)]):
  archive=root/(str(i)+'.tgz');dest=root/('out'+str(i))
  with tarfile.open(archive,'w:gz') as out:
   m=tarfile.TarInfo(name)
   if link:m.type=tarfile.SYMTYPE;m.linkname='/etc'
   out.addfile(m,io.BytesIO())
   if duplicate:out.addfile(m,io.BytesIO())
  result=subprocess.run([sys.executable,'-B','scripts/ready-release.py','extract','--archive',str(archive),'--root',str(dest),'--platform','linux-arm64','--commit','${inventory.commit}'],capture_output=True)
  assert result.returncode!=0 and not dest.exists(),result.stderr
`]);
});
test('large release downloads stream to disk and retry a failed direct path through a gateway',async()=>{
 const {createServer}=await import('node:http'),{mkdtemp,readFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {createResourceFetch,curlRequest}=await import('../server/resource-fetch.js');
 let attempts=0;const payload=Buffer.alloc(4*1024*1024,7),server=createServer((_req,res)=>{attempts++;res.end(attempts===1?'corrupt':payload);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const folder=await mkdtemp(join(tmpdir(),'fg-file-download-'));
 try{
  const paths=[],progress=[],destination=join(folder,'release.tgz');
  const download=createResourceFetch({gateways:()=>[{id:'test',port:28001,secret:'a'.repeat(20)}],request:(_url,options)=>{paths.push(options.gateway?.id||'direct');return curlRequest('http://127.0.0.1:'+server.address().port,{...options,gateway:null});}});
  const response=await download('https://github.com/example/release',{destination,maxBytes:payload.length,onProgress:value=>progress.push(value),validateFile:async path=>{const value=await readFile(path);if(value.length!==payload.length || !value.equals(payload))throw Error('Checksum mismatch');}});
  assert.deepEqual(paths,['direct','test']);assert.equal(response.downloadedFile,destination);assert.deepEqual(await readFile(destination),payload);assert.equal(await response.text(),'');assert.ok(progress.some(p=>p.downloadPath==='gateway' && p.receivedBytes===payload.length));
 }finally{await rm(folder,{recursive:true,force:true});await new Promise(resolve=>server.close(resolve));}
});
test('the Releases channel authenticates metadata before preparing its platform archive and never silently builds sources',async()=>{
 const {SystemUpdates}=await import('../server/system-updates.js'),{mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const state=await mkdtemp(join(tmpdir(),'fg-release-manager-')),calls=[],urls=[];const [index,signature]=signed();
 const manager=new SystemUpdates({state,release:join(state,'installed'),minimumFreeBytes:0,supported:true,verifyRelease:(i,s)=>verifiedRelease(i,s,{key:publicKey,platform:releasePlatform()}),fetchImpl:async(url,options)=>{
  urls.push(url);const content=url.endsWith('/latest')?Buffer.from(JSON.stringify({tag_name:'v0.2.0',draft:false,prerelease:false})):url.endsWith('release-index.json')?index:url.endsWith('release-index.sig')?Buffer.from(signature):bytes;
  await options.validate?.(content);return new Response(content);
 },prepareRuntime:async()=>({node:'/node',worker:'/worker',cleanup:'/cleanup'}),execute:async(command,args)=>{calls.push({command,args});return {stdout:''};}});
 try{
  manager.start('check');await manager.task;assert.equal(manager.snapshot().state,'available');assert.equal(manager.snapshot().candidate.version,'0.2.0');
  manager.start('update','0.2.0');await manager.task;assert.equal(manager.snapshot().state,'installing');assert.equal(calls[0].args[1],'extract');assert.ok(calls[0].args.includes('--platform'));assert.equal(calls[1].command,'systemd-run');assert.ok(urls.every(url=>!url.includes('codeload')));
  await manager.set({state:'current'});manager.fetchImpl=async()=>new Response('blocked',{status:403});await manager.check();assert.equal(manager.snapshot().state,'error');assert.equal(calls.length,2);
  assert.throws(()=>manager.start('check',undefined,'unknown'),/channel/);
 }finally{await rm(state,{recursive:true,force:true});}
});
