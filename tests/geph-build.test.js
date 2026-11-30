import test from 'node:test';
import assert from 'node:assert/strict';
import {startInstallerNetwork} from '../server/installer-network.js';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

test('Cargo resources use the shared private download adapter and preserve upstream status',async()=>{
 const calls=[],network=await startInstallerNetwork({fetchImpl:async url=>{calls.push(url);return new Response('fixture',{status:url.endsWith('/missing')?404:200});}});
 try{
  const base=network.environment.FREEDOMGATE_BUILD_PROXY;
  assert.deepEqual(await(await fetch(base+'cargo-index/config.json')).json(),{dl:base+'cargo-download/{crate}/{version}/download'});
  assert.equal(await(await fetch(base+'cargo-index/to/ki/tokio')).text(),'fixture');
  assert.equal(await(await fetch(base+'cargo-download/tokio/1.51.0/download')).text(),'fixture');
  assert.equal((await fetch(base+'cargo-index/mi/ss/missing')).status,404);
  assert.equal((await fetch(base+'cargo-download/bad%2fname/1/download')).status,404);
  assert.deepEqual(calls,['https://index.crates.io/to/ki/tokio','https://static.crates.io/crates/tokio/tokio-1.51.0.crate','https://index.crates.io/mi/ss/missing']);
 }finally{await network.close();}
});

test('Cargo works with a legacy resource-only gateway adapter and restores its previous configuration',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-geph-cargo-')),prefix='/'+ 'a'.repeat(48)+'/resource/',calls=[];
 const server=createServer((req,res)=>{if(!req.url.startsWith(prefix)){res.writeHead(404).end();return;}calls.push(Buffer.from(req.url.slice(prefix.length),'base64url').toString());res.end('legacy-gateway-content');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/'+ 'a'.repeat(48)+'/';
 try{
  mkdirSync(join(dir,'.cargo'));writeFileSync(join(dir,'.cargo/config.toml'),'# existing project configuration\n');
  writeFileSync(join(dir,'cargo'),'#!/usr/bin/env node\nconst fs=require("fs");(async()=>{const response=await fetch(process.env.FREEDOMGATE_BUILD_PROXY+"cargo-index/to/ki/tokio");console.log(JSON.stringify({config:fs.readFileSync(".cargo/config.toml","utf8"),base:process.env.FREEDOMGATE_BUILD_PROXY,args:process.argv.slice(2),data:await response.text()}));})().catch(()=>process.exit(1));',{mode:0o755});
  const {stdout}=await promisify(execFile)(process.execPath,[resolve('scripts/build-with-progress.mjs'),'geph','cargo','build','--locked'],{cwd:dir,env:{...process.env,PATH:dir+':'+process.env.PATH,FREEDOMGATE_BUILD_PROXY:base},encoding:'utf8'});
  const observed=JSON.parse(stdout);assert.notEqual(observed.base,base);assert.ok(observed.config.includes('sparse+'+observed.base+'cargo-index/'));assert.deepEqual(observed.args,['build','--locked']);assert.equal(observed.data,'legacy-gateway-content');assert.deepEqual(calls,['https://index.crates.io/to/ki/tokio']);assert.equal(readFileSync(join(dir,'.cargo/config.toml'),'utf8'),'# existing project configuration\n');
 }finally{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});

test('Geph source archive and strict egress patch match the pinned source',()=>{
 const result=execFileSync('python3',['-c',`
import hashlib,importlib.util,json,pathlib,tarfile,tempfile,sys
root=pathlib.Path.cwd()
lock=json.loads((root/'packaging/geph.lock.json').read_text())
source=root/lock['source']['path']
assert hashlib.sha256(source.read_bytes()).hexdigest()==lock['source']['sha256']
spec=importlib.util.spec_from_file_location('geph_patch',root/'scripts/patch-geph.py')
patch=importlib.util.module_from_spec(spec);spec.loader.exec_module(patch)
with tempfile.TemporaryDirectory() as work:
 target=pathlib.Path(work)
 with tarfile.open(source) as archive:archive.extractall(target,filter='data')
 patch.patch(target)
 client=target/'binaries/geph5-client/src'
 assert (client/'fg_egress.rs').read_bytes()==(root/'server/geph/egress.rs').read_bytes()
 assert 'fg_egress::connect' in (client/'bound_dialer.rs').read_text()
 assert 'Direct UDP egress is disabled' in (client/'bound_dialer.rs').read_text()
 assert 'fg_egress::http_forward_fixed(url,fixed)' in (client/'broker/http_client.rs').read_text()
 assert 'fg_egress::http_forward' in (client/'device_metadata.rs').read_text()
 try:patch.patch(target)
 except ValueError:pass
 else:raise AssertionError('Patch drift must fail')
print('verified')
`],{encoding:'utf8'});
 assert.equal(result.trim(),'verified');
});

test('Geph builder verifies source and publishes complete compatible bundles atomically',()=>{
 execFileSync('python3',['tests/test_geph_build.py'],{stdio:'pipe'});
});

test('native DNS fixture preserves the production adapter and release panic profile',()=>{
 execFileSync('python3',['-c',`
import importlib.util,json,pathlib,tarfile,tempfile
root=pathlib.Path.cwd();spec=importlib.util.spec_from_file_location('fixture',root/'tests/fixtures/geph-dns-override/build.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
lock=json.loads((root/'packaging/geph.lock.json').read_text())
with tempfile.TemporaryDirectory() as work:
 source=pathlib.Path(work)/'source'
 with tarfile.open(root/lock['source']['path']) as archive:archive.extractall(source,filter='data')
 output=module.prepare(source,root/'server/geph/egress.rs',pathlib.Path(work)/'fixture')
 original=(root/'server/geph/egress.rs').read_text().split('#[cfg(test)]')[0]
 assert (output/'adapter.rs').read_text().startswith(original)
 text=(output/'Cargo.toml').read_text();assert 'panic="abort"' in text and 'overflow-checks=true' in text
 assert 'fixed_ipv4_ipv6_tls' in (output/'main.rs').read_text()
`],{stdio:'pipe'});
});
