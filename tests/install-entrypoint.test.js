import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile);
test('source workers reach the source installer while fresh installations keep the release default',async()=>{
 const root=await mkdtemp(join(tmpdir(),'fg-entrypoint-'));
 try{
  await mkdir(join(root,'scripts'));await writeFile(join(root,'install.sh'),await readFile(new URL('../install.sh',import.meta.url)));
  await writeFile(join(root,'scripts/install.sh'),'#!/bin/sh\nprintf "source:%s" "$*"\n');
  await writeFile(join(root,'scripts/get-release.py'),'print("release-download")\n');
  for(const [variables,expected] of [[{},'source:--checkrelease-download'],[{FREEDOMGATE_RESOURCE_NODE:'/old/node'},'source:'],[{FREEDOMGATE_RESOURCE_NODE:'/old/node',FREEDOMGATE_INSTALL_CHANNEL:'release'},'source:--checkrelease-download'],[{FREEDOMGATE_INSTALL_CHANNEL:'alpha'},'source:']]){
   const env={...process.env};delete env.FREEDOMGATE_RESOURCE_NODE;delete env.FREEDOMGATE_INSTALL_CHANNEL;
   const result=await execute('sh',[join(root,'install.sh')],{env:{...env,...variables}});assert.equal(result.stdout.trim(),expected);
  }
  for(const flag of ['--nightly','--alpha']){const env={...process.env};delete env.FREEDOMGATE_RESOURCE_NODE;delete env.FREEDOMGATE_INSTALL_CHANNEL;const result=await execute('sh',[join(root,'install.sh'),flag],{env});assert.equal(result.stdout.trim(),'source:'+flag);}
 }finally{await rm(root,{recursive:true,force:true});}
});
