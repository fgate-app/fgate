// Controlled loopback traffic only. No system DNS, TUN, routes or production DB.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createNativeLab,listen,unusedPort,ready,curlViaSocks,stopChild} from './fixtures/native-engine.mjs';
const binary=process.env.FREEDOMGATE_MIHOMO;
if(!binary)throw Error('Set FREEDOMGATE_MIHOMO to the test binary.');
const lab=createNativeLab(binary,'fg-naive-native-'),{root,launch}=lab;
const hash=data=>createHash('sha256').update(data).digest('hex'),payload=Buffer.alloc(1024*1024,73),password=randomBytes(24).toString('hex');
let received=0;
const origin=createServer(async(req,res)=>{received++;const chunks=[];for await(const chunk of req)chunks.push(chunk);res.end(req.method==='POST'?hash(Buffer.concat(chunks)):payload);});
try{
 const originPort=await listen(origin),serverPort=await unusedPort();
 const openssl=(...args)=>execFileSync('openssl',args,{cwd:root,stdio:'pipe'});
 openssl('req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout','ca.key','-out','ca.crt','-days','2','-subj','/CN=FG test CA','-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign');
 openssl('req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout','leaf.key','-out','leaf.csr','-subj','/CN=naive.test');
 writeFileSync(join(root,'leaf.ext'),'subjectAltName=DNS:naive.test\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n');
 openssl('x509','-req','-in','leaf.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-days','2','-extfile','leaf.ext','-out','leaf.crt');
 const ca=readFileSync(join(root,'ca.crt'),'utf8');
 const server=launch('server',{'log-level':'warning','mixed-port':0,'find-process-mode':'off',dns:{enable:false},tun:{enable:false},hosts:{'origin.naive.test':'127.0.0.1'},listeners:[{name:'test-naive',type:'naive',listen:'127.0.0.1',port:serverPort,users:[{username:'fixture',password}],certificate:readFileSync(join(root,'leaf.crt'),'utf8'),'private-key':readFileSync(join(root,'leaf.key'),'utf8'),network:['tcp','udp']}],rules:['AND,((DOMAIN,origin.naive.test),(DST-PORT,'+originPort+')),DIRECT','MATCH,REJECT']});
 await ready(serverPort,server);
 const results=[];
 for(const test of [{name:'https',protocol:'https'},{name:'quic',protocol:'quic'},{name:'bad-password',protocol:'https',password:'incorrect'},{name:'bad-ca',protocol:'https',ca:''},{name:'bad-sni',protocol:'https',sni:'wrong.test'}]){
  const value={type:'naive',server:'127.0.0.1',port:serverPort,username:'fixture',password:test.password ?? password,protocol:test.protocol,sni:test.sni || 'naive.test',ca:test.ca ?? ca};
  const {child,port}=await lab.client('client-'+test.name,value);const before=received,url='http://origin.naive.test:'+originPort+'/fixture';
  const download=await curlViaSocks(port,url);
  if(test.name.startsWith('bad-')){assert.notEqual(download.code,0,test.name);assert.equal(received,before,'Rejected connections must not reach the origin.');}
  else{assert.equal(download.code,0,test.name);assert.equal(hash(download.data),hash(payload));const upload=await curlViaSocks(port,url,payload);assert.equal(upload.code,0);assert.equal(upload.data.toString(),hash(payload));}
  results.push({case:test.name,passed:true});await stopChild(child);
 }
 console.log(JSON.stringify({platform:process.platform+'-'+process.arch,kernel:execFileSync(binary,['-v'],{encoding:'utf8'}).split('\n')[0],bytesPerDirection:payload.length,results,isolated:true,productionChanged:false}));
}finally{
 await lab.close();
 origin.closeAllConnections();await new Promise(r=>origin.close(r));
}
