// Real Xray + controlled TLS/VLESS server; loopback only, no production profiles.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {createHash,X509Certificate} from 'node:crypto';
import http2 from 'node:http2';
import net from 'node:net';
import {XraySupervisor,unusedPort} from '../../server/xray.js';
import {probeTlsRecords,compareTlsRecords} from '../../server/tls-records.js';
import {probeTlsFingerprint,compareTlsFingerprints} from '../../server/tls-fingerprints.js';
const records=process.argv[2]==='records',security=records?'tls':process.argv[2]||'tls';assert.ok(['tls','reality'].includes(security));
const execute=promisify(execFile),folder=mkdtempSync(join(tmpdir(),'fg-fingerprint-native-')),binary=new XraySupervisor().binary;
const uuid='00000000-0000-4000-8000-000000000001',hellos=[],sockets=new Set();let server,origin,front,blockOriginal=false,blocked,frontConnections=0,hold=false,onHeld,mutateHello=false;const recordEvidence=[];
function helloSignature(data){
 // Strip random/session/key material and GREASE; compare actual stable wire fields.
 assert.equal(data[0],22);assert.equal(data[5],1);let i=9+2+32;i+=1+data[i];const ciphersLength=data.readUInt16BE(i);i+=2;
 const grease=n=>(n&0x0f0f)===0x0a0a,words=bytes=>Array.from({length:bytes.length/2},(_,j)=>bytes.readUInt16BE(j*2)).filter(n=>!grease(n));
 const ciphers=words(data.subarray(i,i+ciphersLength));i+=ciphersLength;i+=1+data[i];const end=i+2+data.readUInt16BE(i);i+=2;const extensions=[],groups=[];
 while(i+4<=end){const type=data.readUInt16BE(i),size=data.readUInt16BE(i+2);i+=4;if(!grease(type))extensions.push(type);if(type===10)groups.push(...words(data.subarray(i+2,i+size)));i+=size;}
 return {ciphers,extensions:extensions.sort((a,b)=>a-b),groups};
}
function collectedHello(bytes){
 let offset=0;const chunks=[],lengths=[];
 while(offset+5<=bytes.length){
  if(bytes[offset]!==22)throw Error('Expected a TLS handshake record.');
  const size=bytes.readUInt16BE(offset+3);if(bytes.length<offset+5+size)return null;
  chunks.push(bytes.subarray(offset+5,offset+5+size));lengths.push(size);offset+=5+size;
  const payload=Buffer.concat(chunks);if(payload.length<4)continue;const required=4+payload.readUIntBE(1,3);
  if(payload.length>=required){assert.equal(payload[0],1);assert.equal(payload.length,required);const header=Buffer.from(bytes.subarray(0,5));header.writeUInt16BE(payload.length,3);return {payload,lengths,canonical:Buffer.concat([header,payload]),consumed:offset};}
 }
 return null;
}
try{
 const cert=join(folder,'cert.pem'),key=join(folder,'key.pem');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1'],{stdio:'ignore'});
 const pin=createHash('sha256').update(new X509Certificate(readFileSync(cert)).raw).digest('hex');
 origin=http2.createSecureServer({allowHTTP1:true,key:readFileSync(key),cert:readFileSync(cert),minVersion:'TLSv1.3',ecdhCurve:'X25519'});origin.on('stream',stream=>{stream.on('error',()=>{});stream.respond({':status':204});stream.end();});origin.on('request',(req,res)=>{if(req.httpVersionMajor===1){res.writeHead(204);res.end();}});origin.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});origin.on('tlsClientError',()=>{});origin.on('sessionError',()=>{});origin.listen(0,'127.0.0.1');await once(origin,'listening');
 const material=Object.fromEntries(execFileSync(binary,['x25519'],{encoding:'utf8'}).trim().split('\n').map(line=>{const index=line.indexOf(': ');return [line.slice(0,index),line.slice(index+2).trim()];}));
 const secure=security==='tls'?{security,tlsSettings:{certificates:[{certificateFile:cert,keyFile:key}]}}:{security,realitySettings:{target:'127.0.0.1:'+origin.address().port,serverNames:['localhost'],privateKey:material.PrivateKey,shortIds:['00']}};
 const socksPort=await unusedPort(),port=await unusedPort(),config=join(folder,'server.json');writeFileSync(config,JSON.stringify({log:{loglevel:'error'},inbounds:[{listen:'127.0.0.1',port,protocol:'vless',settings:{clients:[{id:uuid}],decryption:'none'},streamSettings:{network:'tcp',...secure}},{listen:'127.0.0.1',port:socksPort,protocol:'socks',settings:{auth:'password',accounts:[{user:'fixture',pass:'loopback-only'}]}}],outbounds:[{protocol:'freedom',settings:{finalRules:[{action:'allow',ip:['127.0.0.1/32']}]}}]}),{mode:0o600});
 server=spawn(binary,['run','-config',config],{stdio:'ignore'});
 for(let n=0;n<80;n++){try{await new Promise((resolve,reject)=>{const s=net.connect(port,'127.0.0.1');s.once('connect',()=>{s.destroy();resolve();});s.once('error',reject);});break;}catch{assert.equal(server.exitCode,null);await new Promise(r=>setTimeout(r,50));}}
 front=net.createServer(socket=>{
  frontConnections++;sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));let bytes=Buffer.alloc(0);
  const data=chunk=>{bytes=Buffer.concat([bytes,chunk]);if(bytes.length>65536){socket.destroy();return;}let captured;
   try{captured=collectedHello(bytes);}catch{socket.destroy();return;}if(!captured)return;socket.removeListener('data',data);
   const signature=helloSignature(captured.canonical);hellos.push(signature);
   const again=collectedHello(captured.canonical);assert.deepEqual(again.payload,captured.payload);
   recordEvidence.push({recordLengths:captured.lengths,reassembledIdentical:again.payload.equals(captured.payload)});
   const identity=JSON.stringify(signature);if(blockOriginal && (records?captured.lengths.length===1:identity===blocked)){socket.destroy();return;}
   if(hold){onHeld?.();return;}
   const forwarded=records?Buffer.concat([captured.canonical,bytes.subarray(captured.consumed)]):bytes;
   if(mutateHello)forwarded[13]^=1;
   const upstream=net.connect(port,'127.0.0.1');sockets.add(upstream);upstream.on('error',()=>socket.destroy());upstream.once('close',()=>{sockets.delete(upstream);socket.destroy();});socket.once('close',()=>upstream.destroy());upstream.once('connect',()=>{upstream.write(forwarded);socket.pipe(upstream);upstream.pipe(socket);});
  };socket.on('data',data);
 });front.listen(0,'127.0.0.1');await once(front,'listening');
 const snapshot={profile:{id:'fixture'},config:{engine:'xray',config:JSON.stringify({outbounds:[{protocol:'vless',settings:{vnext:[{address:'127.0.0.1',port:front.address().port,users:[{id:uuid,encryption:'none'}]}]},streamSettings:{network:'tcp',security,...(security==='tls'?{tlsSettings:{serverName:'localhost',fingerprint:'safari',pinnedPeerCertSha256:pin}}:{realitySettings:{serverName:'localhost',fingerprint:'safari',publicKey:material['Password (PublicKey)'],shortId:'00'}})}}]})}};
 const request=async(localPort,_target,{signal})=>{
  try{const {stdout}=await execute('curl',['--disable','--silent','--noproxy','','--proxy','socks5h://127.0.0.1:'+localPort,'--cacert',cert,'--max-time','4','--output','/dev/null','--write-out','%{json}','https://127.0.0.1:'+origin.address().port+'/'],{timeout:6000,maxBuffer:65536,signal,killSignal:'SIGKILL'});const raw=JSON.parse(stdout);return {state:Number(raw.ssl_verify_result)===0 && Number(raw.time_appconnect)>0?'ok':'failed',httpStatus:Number(raw.response_code)};}
  catch{if(signal?.aborted)throw Error('Cancelled.');return {state:'failed',reason:'proxy-request-failed'};}
 };
 const work=join(folder,'clients');writeFileSync(join(folder,'unused'),'');await import('node:fs/promises').then(fs=>fs.mkdir(work));
 if(records){
  const evidence=[];
  for(const value of [undefined,'two-records']){
   const before=recordEvidence.length,result=await probeTlsRecords({snapshot,value,binary,workDir:work,request});assert.equal(result.state,'ok');const measured=recordEvidence[before];assert.equal(measured.recordLengths.length,value?2:1);assert.ok(measured.reassembledIdentical);if(value)assert.deepEqual(hellos[before],hellos[0],'Record splitting keeps the TLS fingerprint unchanged');evidence.push({variant:value || 'original',...measured});assert.deepEqual(readdirSync(work),[]);
  }
  blockOriginal=true;const report=await compareTlsRecords({snapshot,binary,probe:options=>probeTlsRecords({...options,workDir:work,request})});assert.deepEqual(report.recommendations,['two-records']);blockOriginal=false;
  const wrapEndpoint={port:socksPort,username:'fixture',password:'loopback-only'};const wrapped=await probeTlsRecords({snapshot,value:'two-records',binary,wrapEndpoint,workDir:work,request});assert.equal(wrapped.state,'ok');
  const count=frontConnections,offline={...wrapEndpoint,port:await unusedPort()};const denied=await probeTlsRecords({snapshot,value:'two-records',binary,wrapEndpoint:offline,workDir:work,request});assert.notEqual(denied.state,'ok');assert.equal(frontConnections,count,'Unavailable wrapper never falls back to the proxy directly');
  const invalid=structuredClone(snapshot),raw=JSON.parse(invalid.config.config);raw.outbounds[0].streamSettings.tlsSettings.pinnedPeerCertSha256='ff'.repeat(32);invalid.config.config=JSON.stringify(raw);assert.notEqual((await probeTlsRecords({snapshot:invalid,value:'two-records',binary,workDir:work,request})).state,'ok');
  raw.outbounds[0].streamSettings.tlsSettings.pinnedPeerCertSha256=pin;raw.outbounds[0].settings.vnext[0].users[0].id='00000000-0000-4000-8000-000000000002';invalid.config.config=JSON.stringify(raw);assert.notEqual((await probeTlsRecords({snapshot:invalid,value:'two-records',binary,workDir:work,request})).state,'ok');
  mutateHello=true;assert.notEqual((await probeTlsRecords({snapshot,value:'two-records',binary,workDir:work,request})).state,'ok');mutateHello=false;
  const abort=new AbortController();hold=true;let timer;const held=new Promise((resolve,reject)=>{onHeld=resolve;timer=setTimeout(()=>reject(Error('No ClientHello for cancellation')),7000);});
  const pending=probeTlsRecords({snapshot,value:'two-records',binary,workDir:work,request,signal:abort.signal});try{await held;}finally{clearTimeout(timer);abort.abort();await assert.rejects(pending,/cancelled/);}hold=false;assert.deepEqual(readdirSync(work),[]);
  console.log(JSON.stringify({passed:true,mode:'records',architecture:process.arch,engine:report.engine,evidence,recommendations:report.recommendations,preservedFingerprint:'safari',reassembledTlsHandshakeVerified:true,modifiedClientHelloRejected:true,strictCertificatePinNegative:true,wrongProxyCredentialsRejected:true,wrappedTransfer:true,offlineWrapperNoDirectFallback:true,cancellationCleanup:true,temporaryClientsRemoved:true,publicTraffic:false}));
 }else{
 const signatures={};
 for(const value of ['safari','chrome','firefox']){
  const before=hellos.length,result=await probeTlsFingerprint({snapshot,value,binary,workDir:work,request});assert.equal(result.state,'ok',value);assert.ok(hellos.length>before);signatures[value]=hellos[before];assert.deepEqual(readdirSync(work),[]);
 }
 assert.notDeepEqual(signatures.chrome,signatures.firefox);assert.notDeepEqual(signatures.safari,signatures.chrome);
 blocked=JSON.stringify(signatures.safari);blockOriginal=true;
 const report=await compareTlsFingerprints({snapshot,binary,probe:options=>probeTlsFingerprint({...options,workDir:work,request})});
 assert.deepEqual(report.recommendations,['chrome','firefox']);assert.equal(report.results[0].state,'failed');assert.equal(report.results.at(-1).state,'failed');assert.deepEqual(readdirSync(work),[]);
 const invalid=structuredClone(snapshot),raw=JSON.parse(invalid.config.config);if(security==='tls')raw.outbounds[0].streamSettings.tlsSettings.pinnedPeerCertSha256='ff'.repeat(32);else raw.outbounds[0].streamSettings.realitySettings.shortId='11';invalid.config.config=JSON.stringify(raw);blockOriginal=false;
 const failed=await probeTlsFingerprint({snapshot:invalid,value:'firefox',binary,workDir:work,request});assert.notEqual(failed.state,'ok');
 const wrong=structuredClone(snapshot),wrongConfig=JSON.parse(wrong.config.config);wrongConfig.outbounds[0].settings.vnext[0].users[0].id='00000000-0000-4000-8000-000000000002';wrong.config.config=JSON.stringify(wrongConfig);
 const unauthorized=await probeTlsFingerprint({snapshot:wrong,value:'firefox',binary,workDir:work,request});assert.notEqual(unauthorized.state,'ok');
 console.log(JSON.stringify({passed:true,security,architecture:process.arch,engine:report.engine,observedDistinctClientHellos:true,signatures,recommendations:report.recommendations,strictCertificatePinNegative:security==='tls',strictRealityNegative:security==='reality',wrongProxyCredentialsRejected:true,temporaryClientsRemoved:true,publicTraffic:false}));
 }

}finally{
 try{if(server?.exitCode===null){const exited=once(server,'exit');server.kill('SIGTERM');await exited;}}
 finally{try{for(const socket of sockets)socket.destroy();if(front)await new Promise(r=>front.close(r));if(origin)await new Promise(r=>origin.close(r));}finally{rmSync(folder,{recursive:true,force:true});}}
}
