// Real source acquisition + offline retention proof, in an ephemeral directory only.
import assert from 'node:assert/strict';import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {CdnRangesResearch} from './cdn-ranges.mjs';
const directory=mkdtempSync(join(tmpdir(),'fg-cdn-live-'));
try{
 const cache=new CdnRangesResearch({directory}),seed=process.argv[2]==='--seed-cache'?process.argv[3]:null;
 if(seed){writeFileSync(join(directory,'current.json'),readFileSync(seed),{mode:0o600});assert.equal(cache.snapshot().metadata.loaded,true);}
 const seeded=seed?readFileSync(join(directory,'current.json')):null;let sourceUpdate;
 try{await cache.update();sourceUpdate={ok:true,retainedSeedCache:false};}catch(error){if(!seed)throw error;assert.deepEqual(readFileSync(join(directory,'current.json')),seeded);sourceUpdate={ok:false,retainedSeedCache:true};}
 const snapshot=cache.snapshot();assert.equal(snapshot.metadata.loaded,true);
 const inputs=[['104.16.0.0',true],['104.23.255.255',true],['104.15.255.255',false],['2606:4700::1',true],['2606:4700:0000:0000:0000:0000:0000:0001',true],['2606:4701::',false],['1.1.1.1',false],['127.0.0.1',false],['::ffff:104.16.0.1',true]];
 const lookups=inputs.map(([ip,expected])=>{const result=snapshot.lookup(ip);assert.equal(result.state,expected?'in-source':'not-in-source');return {ip,state:result.state,matchedCidr:result.matchedCidr};});
 const before=readFileSync(join(directory,'current.json'));cache.fetchImpl=async()=>{throw Error('Simulated unavailable source');};await assert.rejects(cache.update());assert.deepEqual(readFileSync(join(directory,'current.json')),before);assert.equal(cache.snapshot().metadata.sha256,snapshot.metadata.sha256);
 console.log(JSON.stringify({task:'FG-17.2',runtime:process.version,platform:process.platform,architecture:process.arch,sourceUpdate,metadata:snapshot.metadata,lookups,failedUpdateRetainedByteIdenticalCache:true,productionStateRead:false,productionStateChanged:false,cacheRemovedInFinally:true},null,2));
}finally{rmSync(directory,{recursive:true,force:true});}
