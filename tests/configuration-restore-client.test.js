import test from 'node:test';
import assert from 'node:assert/strict';
import {configurationFileLimit,validateConfigurationPreview,previewConfiguration,restoreConfiguration} from '../web/src/lib/configuration-restore.js';
const preview=()=>({gateways:4,rules:6,users:1,network:true,missingInterfaces:[]});
const file=text=>({size:64,text:async()=>text});
const source=()=>({file:file('{"format":"freedomgate-configuration"}'),secret:'Synthetic restore secret'});
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};

test('configuration preview sends one file request and detaches mutable preview metadata',async()=>{
 const response={...preview(),missingInterfaces:['eth9','eth9'],cloudAccess:{state:'occupied',reset:true}},calls=[];
 const result=await previewConfiguration(async(path,options)=>{calls.push({path,...JSON.parse(options.body)});return response;},source());
 assert.deepEqual(calls,[{path:'configuration/preview',file:{format:'freedomgate-configuration'},secret:'Synthetic restore secret'}]);
 assert.deepEqual(result.missingInterfaces,['eth9']);response.missingInterfaces.push('other');response.cloudAccess.reset=false;
 assert.deepEqual(result.missingInterfaces,['eth9']);assert.equal(result.cloudAccess.reset,true);
});

test('configuration preview refuses malformed compatibility data instead of allowing network restoration',()=>{
 for(const value of [null,{},[],{...preview(),network:undefined},{...preview(),missingInterfaces:undefined},{...preview(),missingInterfaces:[null]},{...preview(),users:-1},{...preview(),gateways:'4'},{...preview(),cloudAccess:{reset:'false'}}])assert.throws(()=>validateConfigurationPreview(value),/Invalid configuration preview/);
 assert.deepEqual(validateConfigurationPreview(preview()),preview());
});

test('invalid and oversized files are rejected before any API request',async()=>{
 let requests=0,reads=0;const api=async()=>{requests++;return preview();};
 for(const text of ['null','[]','42','"text"','{bad'])await assert.rejects(previewConfiguration(api,{...source(),file:file(text)}),/Invalid configuration file/);
 await assert.rejects(previewConfiguration(api,{...source(),file:{size:configurationFileLimit+1,text:async()=>{reads++;return '{}';}}}),/too large/);
 await assert.rejects(previewConfiguration(api,{}),/Choose a configuration file/);
 assert.equal(requests,0);assert.equal(reads,0);
});

test('closing during file reading prevents preview and destructive restore requests',async()=>{
 for(const restoring of [false,true]){
  const text=deferred();let current=true,requests=0;
  const input={...source(),file:{size:64,text:()=>text.promise}},api=async()=>{requests++;return {ok:true};},options={isCurrent:()=>current};
  const operation=restoring?restoreConfiguration(api,input,preview(),options):previewConfiguration(api,input,options);
  current=false;text.resolve('{"format":"freedomgate-configuration"}');assert.equal(await operation,restoring?false:null);assert.equal(requests,0);
 }
});

test('an already closed dialog never reads files or contacts the server',async()=>{
 let reads=0,calls=0;const input={...source(),file:{size:64,text:async()=>{reads++;return '{}';}}},api=async()=>{calls++;};
 assert.equal(await previewConfiguration(api,input,{isCurrent:()=>false}),null);
 assert.equal(await restoreConfiguration(api,input,preview(),{isCurrent:()=>false}),false);
 assert.equal(reads,0);assert.equal(calls,0);
});

test('late preview responses do not become a newer dialog preview',async()=>{
 const reply=deferred(),started=deferred();let current=true;
 const result=previewConfiguration(async()=>{started.resolve();return reply.promise;},source(),{isCurrent:()=>current});
 await started.promise;current=false;reply.resolve({invalid:true});assert.equal(await result,null);
});

test('restore snapshots cloud/network choices before reading the file and requires explicit server success',async()=>{
 const text=deferred(),input={...source(),file:{size:64,text:()=>text.promise}},summary={...preview(),missingInterfaces:['eth9'],cloudAccess:{state:'unavailable',reset:true}},calls=[];
 const result=restoreConfiguration(async(path,options)=>{calls.push({path,...JSON.parse(options.body)});return {ok:true};},input,summary,{restoreNetwork:true});
 input.secret='changed';input.backupId='different';summary.cloudAccess.reset=false;summary.missingInterfaces=[];
 text.resolve('{"format":"freedomgate-configuration"}');assert.equal(await result,true);
 assert.deepEqual(calls,[{path:'configuration/restore',file:{format:'freedomgate-configuration'},secret:'Synthetic restore secret',confirm:true,restoreNetwork:false,acknowledgeCloudReset:true}]);
 for(const value of [undefined,null,{ok:false},{}])await assert.rejects(restoreConfiguration(async()=>value,source(),preview()),/Invalid configuration restore response/);
});

test('saved backups keep their own restore path and do not read an unrelated file',async()=>{
 const calls=[];assert.equal(await restoreConfiguration(async(path,options)=>{calls.push({path,...JSON.parse(options.body)});return {ok:true};},{backupId:'backup/id',file:{text(){throw Error('must not read');}}},preview(),{restoreNetwork:false}),true);
 assert.deepEqual(calls,[{path:'configuration/backups/backup%2Fid/restore',backupId:'backup/id',confirm:true,restoreNetwork:false,acknowledgeCloudReset:false}]);
 await assert.rejects(previewConfiguration(async()=>preview(),{backupId:''}),/Backup not found/);
 await assert.rejects(previewConfiguration(undefined,source()),/restore is unavailable/);
});

test('late restore success does not finish a newer wizard session',async()=>{
 const reply=deferred(),started=deferred();let current=true;
 const result=restoreConfiguration(async()=>{started.resolve();return reply.promise;},source(),preview(),{isCurrent:()=>current});
 await started.promise;current=false;reply.resolve({ok:true});assert.equal(await result,false);
});
