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
import {probeTlsFingerprint,compareTlsFingerprints} from '../../server/tls-fingerprints.js';
const security=process.argv[2]||'tls';assert.ok(['tls','reality'].includes(security));
const execute=promisify(execFile),folder=mkdtempSync(join(tmpdir(),'fg-fingerprint-native-')),binary=new XraySupervisor().binary;
const uuid='00000000-0000-4000-8000-000000000001',hellos=[],sockets=new Set();let server,origin,front,blockOriginal=false,blocked;
function helloSignature(data){
 // Strip random/session/key material and GREASE; compare actual stable wire fields.
 assert.equal(data[0],22);assert.equal(data[5],1);let i=9+2+32;i+=1+data[i];const ciphersLength=data.readUInt16BE(i);i+=2;
 const grease=n=>(n&0x0f0f)===0x0a0a,words=bytes=>Array.from({length:bytes.length/2},(_,j)=>bytes.readUInt16BE(j*2)).filter(n=>!grease(n));
 const ciphers=words(data.subarray(i,i+ciphersLength));i+=ciphersLength;i+=1+data[i];const end=i+2+data.readUInt16BE(i);i+=2;const extensions=[],groups=[];
 while(i+4<=end){const type=data.readUInt16BE(i),size=data.readUInt16BE(i+2);i+=4;if(!grease(type))extensions.push(type);if(type===10)groups.push(...words(data.subarray(i+2,i+size)));i+=size;}
 return {ciphers,extensions:extensions.sort((a,b)=>a-b),groups};
}
try{
 const cert=join(folder,'cert.pem'),key=join(folder,'key.pem');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1'],{stdio:'ignore'});
 const pin=createHash('sha256').update(new X509Certificate(readFileSync(cert)).raw).digest('hex');
 origin=http2.createSecureServer({allowHTTP1:true,key:readFileSync(key),cert:readFileSync(cert),minVersion:'TLSv1.3',ecdhCurve:'X25519'});origin.on('stream',stream=>{stream.on('error',()=>{});stream.respond({':status':204});stream.end();});origin.on('request',(req,res)=>{if(req.httpVersionMajor===1){res.writeHead(204);res.end();}});origin.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});origin.on('tlsClientError',()=>{});origin.on('sessionError',()=>{});origin.listen(0,'127.0.0.1');await once(origin,'listening');
 const material=Object.fromEntries(execFileSync(binary,['x25519'],{encoding:'utf8'}).trim().split('\n').map(line=>{const index=line.indexOf(': ');return [line.slice(0,index),line.slice(index+2).trim()];}));
 const secure=security==='tls'?{security,tlsSettings:{certificates:[{certificateFile:cert,keyFile:key}]}}:{security,realitySettings:{target:'127.0.0.1:'+origin.address().port,serverNames:['localhost'],privateKey:material.PrivateKey,shortIds:['00']}};
 const port=await unusedPort(),config=join(folder,'server.json');writeFileSync(config,JSON.stringify({log:{loglevel:'error'},inbounds:[{listen:'127.0.0.1',port,protocol:'vless',settings:{clients:[{id:uuid}],decryption:'none'},streamSettings:{network:'tcp',...secure}}],outbounds:[{protocol:'freedom',settings:{finalRules:[{action:'allow',ip:['127.0.0.1/32']}]}}]}),{mode:0o600});
 server=spawn(binary,['run','-config',config],{stdio:'ignore'});
 for(let n=0;n<80;n++){try{await new Promise((resolve,reject)=>{const s=net.connect(port,'127.0.0.1');s.once('connect',()=>{s.destroy();resolve();});s.once('error',reject);});break;}catch{assert.equal(server.exitCode,null);await new Promise(r=>setTimeout(r,50));}}
 front=net.createServer(socket=>{
  sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));let bytes=Buffer.alloc(0);
  const data=chunk=>{bytes=Buffer.concat([bytes,chunk]);if(bytes.length<5 || bytes.length<5+bytes.readUInt16BE(3))return;socket.removeListener('data',data);
   const signature=helloSignature(bytes);hellos.push(signature);const identity=JSON.stringify(signature);if(blockOriginal && identity===blocked){socket.destroy();return;}
   const upstream=net.connect(port,'127.0.0.1');sockets.add(upstream);upstream.on('error',()=>socket.destroy());upstream.once('close',()=>{sockets.delete(upstream);socket.destroy();});socket.once('close',()=>upstream.destroy());upstream.once('connect',()=>{upstream.write(bytes);socket.pipe(upstream);upstream.pipe(socket);});
  };socket.on('data',data);
 });front.listen(0,'127.0.0.1');await once(front,'listening');
 const snapshot={profile:{id:'fixture'},config:{engine:'xray',config:JSON.stringify({outbounds:[{protocol:'vless',settings:{vnext:[{address:'127.0.0.1',port:front.address().port,users:[{id:uuid,encryption:'none'}]}]},streamSettings:{network:'tcp',security,...(security==='tls'?{tlsSettings:{serverName:'localhost',fingerprint:'safari',pinnedPeerCertSha256:pin}}:{realitySettings:{serverName:'localhost',fingerprint:'safari',publicKey:material['Password (PublicKey)'],shortId:'00'}})}}]})}};
 const request=async(localPort,_target,{signal})=>{
  try{const {stdout}=await execute('curl',['--disable','--silent','--noproxy','','--proxy','socks5h://127.0.0.1:'+localPort,'--cacert',cert,'--max-time','4','--output','/dev/null','--write-out','%{json}','https://127.0.0.1:'+origin.address().port+'/'],{timeout:6000,maxBuffer:65536,signal,killSignal:'SIGKILL'});const raw=JSON.parse(stdout);return {state:Number(raw.ssl_verify_result)===0 && Number(raw.time_appconnect)>0?'ok':'failed',httpStatus:Number(raw.response_code)};}
  catch{if(signal?.aborted)throw Error('Cancelled.');return {state:'failed',reason:'proxy-request-failed'};}
 };
 const work=join(folder,'clients');writeFileSync(join(folder,'unused'),'');await import('node:fs/promises').then(fs=>fs.mkdir(work));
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
}finally{
 try{if(server?.exitCode===null){const exited=once(server,'exit');server.kill('SIGTERM');await exited;}}
 finally{try{for(const socket of sockets)socket.destroy();if(front)await new Promise(r=>front.close(r));if(origin)await new Promise(r=>origin.close(r));}finally{rmSync(folder,{recursive:true,force:true});}}
}
