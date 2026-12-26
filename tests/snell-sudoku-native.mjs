// Synthetic loopback servers only; no production config, DNS, TUN or routes.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,generateKeyPairSync,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createNativeLab,listen,unusedPort,ready,curlViaSocks,stopChild} from './fixtures/native-engine.mjs';
const binary=process.env.FREEDOMGATE_MIHOMO;
if(!binary)throw Error('Set FREEDOMGATE_MIHOMO to the test binary.');
const lab=createNativeLab(binary,'fg-versions-native-'),payload=Buffer.alloc(256*1024,71),results=[];
const hash=data=>createHash('sha256').update(data).digest('hex');
const pair=()=>{const p=generateKeyPairSync('x25519');return {private:p.privateKey.export({format:'der',type:'pkcs8'}).subarray(-32),public:p.publicKey.export({format:'der',type:'spki'}).subarray(-32)};};
const serverKeys=pair(),userKeys=pair(),otherKeys=pair();
const credential=Buffer.concat([createHash('sha256').update(userKeys.private).digest().subarray(0,8),userKeys.public]).toString('base64url');
const psk=randomBytes(24).toString('hex');let received=0;
const origin=createServer(async(req,res)=>{received++;const chunks=[];for await(const chunk of req)chunks.push(chunk);res.end(req.method==='POST'?hash(Buffer.concat(chunks)):payload);});
try{
 const target=await listen(origin);
 for(const entry of [
  {name:'snell-v3',type:'snell',version:3},
  {name:'snell-v4',type:'snell',version:4},
  {name:'snell-v6',type:'snell',version:6,userkey:'fixture-user'},
  {name:'snell-v6-unshaped',type:'snell',version:6,mode:'unshaped'},
  {name:'snell-v6-bad-key',type:'snell',version:6,bad:'psk'},
  {name:'sudoku-v1',type:'sudoku',version:1},
  {name:'sudoku-v2-tcp',type:'sudoku',version:2,'udp-mode':'off'},
  {name:'sudoku-v2-force',type:'sudoku',version:2,'udp-mode':'force'},
  {name:'sudoku-v2-http',type:'sudoku',version:2,httpmask:{disable:false}},
  {name:'sudoku-v2-bad-user',type:'sudoku',version:2,'udp-mode':'off',bad:'user'},
  {name:'sudoku-v2-bad-server',type:'sudoku',version:2,'udp-mode':'off',bad:'server'}
 ]){
  const port=await unusedPort(),inbound={name:'fixture',type:entry.type,listen:'127.0.0.1',port},outbound={type:entry.type,server:'127.0.0.1',port};
  if(entry.type==='snell'){
   Object.assign(inbound,{psk,version:entry.version,...(entry.mode?{mode:entry.mode}:{})});Object.assign(outbound,{psk:entry.bad?'different-fixture-secret':psk,version:entry.version,...(entry.userkey?{userkey:entry.userkey}:{}),...(entry.mode?{mode:entry.mode}:{})});
  }else if(entry.version===1){Object.assign(inbound,{key:'legacy-fixture','disable-http-mask':true});Object.assign(outbound,{key:'legacy-fixture','http-mask':false,'padding-rate':0.2});}
  else{
   Object.assign(inbound,{key:serverKeys.private.toString('base64url'),users:[{key:credential}],'udp-mode':'on',...(entry.httpmask?{httpmask:{disable:false}}:{})});
   Object.assign(outbound,{key:(entry.bad==='user'?otherKeys.private:userKeys.private).toString('base64url'),'server-key':(entry.bad==='server'?otherKeys.public:serverKeys.public).toString('base64url'),'padding-rate':0.1,conns:2,...(entry['udp-mode']?{'udp-mode':entry['udp-mode']}:{}),...(entry.httpmask?{httpmask:entry.httpmask}:{})});
  }
  const server=lab.launch(entry.name+'-server',{'log-level':'warning','mixed-port':0,'find-process-mode':'off',dns:{enable:false},tun:{enable:false},hosts:{'origin.protocols.test':'127.0.0.1'},listeners:[inbound],rules:['AND,((DOMAIN,origin.protocols.test),(DST-PORT,'+target+')),DIRECT','MATCH,REJECT']});await ready(port,server);
  const client=await lab.client(entry.name+'-client',outbound),before=received,url='http://origin.protocols.test:'+target+'/fixture',download=await curlViaSocks(client.port,url);
  if(entry.bad){assert.notEqual(download.code,0,entry.name);assert.equal(received,before,'Invalid credentials must not reach the origin.');}
  else{assert.equal(download.code,0,entry.name);assert.equal(hash(download.data),hash(payload));const upload=await curlViaSocks(client.port,url,payload);assert.equal(upload.code,0,entry.name);assert.equal(upload.data.toString(),hash(payload));}
  results.push({case:entry.name,passed:true});await stopChild(client.child);await stopChild(server);
 }
 console.log(JSON.stringify({platform:process.platform+'-'+process.arch,kernel:execFileSync(binary,['-v'],{encoding:'utf8'}).split('\n')[0],bytesPerDirection:payload.length,results,isolated:true,productionChanged:false}));
}finally{await lab.close();origin.closeAllConnections();await new Promise(r=>origin.close(r));}
