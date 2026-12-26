import test from 'node:test';
import assert from 'node:assert/strict';
import {validateXhttpH2} from '../shared/xray-h2.js';
import {validateXhttp,patchXhttp} from '../shared/xray-xhttp.js';
import {Store} from '../server/store.js';
import {gatewayEditor} from '../server/gateway-editor.js';
import {manualConfig} from '../shared/manual-gateway.js';
import {xrayRuntimeConfig} from '../server/xray-config-format.js';

const params={MaxReceiveBufferPerConnection:1048576,maxReceiveBufferPerStream:262144,StrictMaxConcurrentRequests:true,SendPingTimeout:30e9,PingTimeout:15e9,WriteByteTimeout:10e9};
const invalid=e=>e.code==='XHTTP_SETTINGS_INVALID';
test('HTTP/2 tuning accepts actual Go fields without changing defaults, casing or values',()=>{
 const before=structuredClone(params);assert.equal(validateXhttpH2(params),params);assert.deepEqual(params,before);
 for(const value of [{},{MaxConcurrentStreams:0,MaxReceiveBufferPerConnection:0},{MaxConcurrentStreams:4294967295,MaxReadFrameSize:16777215,MaxReceiveBufferPerConnection:2147483647},{maxreceivebufferperstream:1},{PermitProhibitedCipherSuites:false}])assert.doesNotThrow(()=>validateXhttpH2(value));
 const baseline={mode:'auto'};assert.deepEqual(patchXhttp(baseline,{xhttpExtra:''},['xhttpExtra']),baseline);
});
test('HTTP/2 tuning rejects silently ignored names, types, overflow, ambiguity and unsafe cipher overrides',()=>{
 for(const value of [null,[],true,{initialWindowSize:65535},{CountError:'callback'},{constructor:1},{MaxConcurrentStreams:-1},{MaxConcurrentStreams:4294967296},{MaxReceiveBufferPerStream:'262144'},{MaxReceiveBufferPerStream:1.5},{MaxReceiveBufferPerConnection:65534},{MaxReceiveBufferPerStream:2147483648},{MaxReadFrameSize:16383},{MaxReadFrameSize:16777216},{SendPingTimeout:'30s'},{PingTimeout:Number.MAX_SAFE_INTEGER+1},{WriteByteTimeout:-1},{StrictMaxConcurrentRequests:1},{PermitProhibitedCipherSuites:true},{MaxReceiveBufferPerStream:65536,maxreceivebufferperstream:131072}])assert.throws(()=>validateXhttpH2(value),invalid);
});
test('explicit HTTP/2 edits validate separate downloads, including shadowed options',()=>{
 const download={address:'fixture.test',port:443,network:'xhttp',security:'tls',xhttpSettings:{h2Params:params}};
 for(const input of [{h2Params:params},{extra:{h2Params:params}},{downloadSettings:download},{extra:{downloadSettings:download}}])assert.doesNotThrow(()=>validateXhttp(input));
 for(const xhttpDownload of [{...download,xhttpSettings:{h2Params:{initialWindowSize:1},extra:{}}},{...download,xhttpSettings:{extra:{h2Params:{SendPingTimeout:'1s'}}}}])assert.throws(()=>patchXhttp({}, {xhttpDownload:JSON.stringify(xhttpDownload)},['xhttpDownload']),invalid);
 assert.deepEqual(patchXhttp({}, {xhttpDownload:JSON.stringify(download)},['xhttpDownload']).downloadSettings,download);
});
test('legacy and provider HTTP/2 fields remain unchanged until explicitly edited',()=>{
 const store=new Store(':memory:');
 try{
  const value={outbounds:[{protocol:'vless',settings:{address:'fixture.test',port:443,id:'00000000-0000-4000-8000-000000000001',encryption:'none'},streamSettings:{network:'xhttp',security:'tls',xhttpSettings:{extra:{h2Params:{initialWindowSize:65535,MaxReceiveBufferPerConnection:1024}}}}}]};
  const profile=store.importProfile({value:JSON.stringify(value)}),before=store.profileSnapshot(profile.id),editor=gatewayEditor(before);
  editor.fields.server='other.test';store.updateProfile(profile.id,{editor});
  const after=store.profileSnapshot(profile.id);assert.deepEqual(JSON.parse(after.config.config).outbounds[0].streamSettings,JSON.parse(before.config.config).outbounds[0].streamSettings);
  editor.fields.xhttpMode='stream-up';store.updateProfile(profile.id,{editor});assert.deepEqual(JSON.parse(store.profileSnapshot(profile.id).config.config).outbounds[0].streamSettings.xhttpSettings.extra.h2Params,{initialWindowSize:65535,MaxReceiveBufferPerConnection:1024});
  editor.fields.xhttpExtra='{"h2Params":{"MaxReceiveBufferPerConnection":1048576}}';store.updateProfile(profile.id,{editor});assert.deepEqual(JSON.parse(store.profileSnapshot(profile.id).config.config).outbounds[0].streamSettings.xhttpSettings.extra.h2Params,{MaxReceiveBufferPerConnection:1048576});
 }finally{store.close();}
});
test('HTTP/2 edits fail atomically and survive legacy/flat runtimes and ordinary edits',()=>{
 const store=new Store(':memory:');
 try{
  const value=manualConfig('vless',{server:'fixture.test',port:'443',uuid:'00000000-0000-4000-8000-000000000001',network:'xhttp',security:'tls',xhttpExtra:JSON.stringify({h2Params:params})});
  const profile=store.importProfile({value}),before=store.profileSnapshot(profile.id),editor=gatewayEditor(before);
  editor.fields.xhttpExtra='{"h2Params":{"initialWindowSize":65535}}';assert.throws(()=>store.updateProfile(profile.id,{editor}),invalid);assert.deepEqual(store.profileSnapshot(profile.id),before);
  const config=JSON.parse(before.config.config);
  for(const version of ['26.11.9','26.12.22'])assert.deepEqual(xrayRuntimeConfig(config,version).outbounds[0].streamSettings.xhttpSettings.extra.h2Params,params);
  editor.fields.xhttpExtra=JSON.stringify({h2Params:params});editor.fields.server='other.test';store.updateProfile(profile.id,{editor});assert.deepEqual(JSON.parse(store.profileSnapshot(profile.id).config.config).outbounds[0].streamSettings.xhttpSettings.extra.h2Params,params);
 }finally{store.close();}
});
