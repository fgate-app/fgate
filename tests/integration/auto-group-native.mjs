// Isolated installed-core check. All health traffic stays on loopback.
import assert from 'node:assert/strict';
import http from 'node:http';import net from 'node:net';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomBytes} from 'node:crypto';
import {parse,stringify} from 'yaml';
import {buildMihomoConfig} from '../../server/mihomo.js';import {defaultDnsSettings} from '../../server/dns-resolvers.js';import {stopManagedProcess} from '../../server/managed-process.js';
const dir=mkdtempSync(join(tmpdir(),'fg-auto-native-'));let core,requests=0;const server=http.createServer((_req,res)=>{requests++;setTimeout(()=>{res.writeHead(204);res.end();},20);});
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(s.address().port)));const unused=async()=>{const s=net.createServer(),p=await listen(s);await new Promise(r=>s.close(r));return p;};
try{const target=await listen(server),control=await unused(),dead=await unused(),secret=randomBytes(24).toString('hex'),url='http://127.0.0.1:'+target+'/';
 const profiles=[{id:'good-gateway',engine:'mihomo',enabled:true},{id:'bad-gateway',engine:'mihomo',enabled:true},{id:'direct',engine:'direct',enabled:true},{id:'disabled',engine:'mihomo',enabled:false}],auto={id:'builtin-auto',name:'Auto',builtin:true,enabled:true,members:[],resolvedMembers:profiles.slice(0,2).map(p=>p.id)};
 const cfg=parse(buildMihomoConfig(defaultDnsSettings,{controllerPort:control,controllerSecret:secret,mixedPort:0},{profiles,configs:[{profile_id:profiles[0].id,engine:'mihomo',config:JSON.stringify({type:'direct'})},{profile_id:profiles[1].id,engine:'mihomo',config:JSON.stringify({type:'socks5',server:'127.0.0.1',port:dead})}],connectionGroups:[auto],groups:[],devices:[]}));
 assert.deepEqual(cfg['proxy-groups'].find(g=>g.name==='cg-builtin-auto').proxies,['p-good-gat-grp','p-bad-gate-grp']);
 cfg.tun={enable:false};cfg.dns={enable:false};delete cfg.listeners;delete cfg['routing-mark'];cfg['proxy-groups'].forEach(g=>{if(g.url)g.url=url;g.timeout=1000;});cfg.rules=['MATCH,REJECT'];const file=join(dir,'config.yaml');writeFileSync(file,stringify(cfg),{mode:0o600});const binary=process.env.FREEDOMGATE_MIHOMO || '/opt/freedomgate/modules/mihomo/current/mihomo';execFileSync(binary,['-t','-d',dir,'-f',file],{stdio:'pipe',timeout:15000});core=spawn(binary,['-d',dir,'-f',file],{stdio:'ignore'});
 const api=async path=>{const r=await fetch('http://127.0.0.1:'+control+path,{headers:{Authorization:'Bearer '+secret},signal:AbortSignal.timeout(2000)});assert.equal(r.status,200);return r.json();};let selected;for(let i=0;i<80;i++){try{const data=await api('/proxies');selected=data.proxies['cg-builtin-auto'].now;if(selected==='p-good-gat-grp' && requests>0)break;}catch{}await new Promise(r=>setTimeout(r,100));}assert.equal(selected,'p-good-gat-grp');assert.ok(requests>0);console.log(JSON.stringify({nativeAutoUrlTest:true,unreachableMemberSkipped:true,implicitDirectExcluded:true,loopbackOnly:true,requests}));
}finally{await stopManagedProcess(core);server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});}
