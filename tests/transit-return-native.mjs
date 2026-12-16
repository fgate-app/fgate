// Root-only regression: real route loss, isolated from the host network.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TransitNetwork} from '../server/transit-network.js';
const exec=promisify(execFile),ns='fg-return-'+process.pid,peer=ns+'-r',dir=await mkdtemp(join(tmpdir(),'fg-return-'));
const host=async(...args)=>(await exec('ip',args)).stdout.trim();
const calls=[],run=async(command,args)=>{calls.push([command,args]);return (await exec('ip',['netns','exec',ns,command,...args])).stdout.trim();};
try{
 await host('netns','add',ns);await host('netns','add',peer);
 await host('-n',ns,'link','add','lan0','type','veth','peer','name','router0');await host('-n',ns,'link','set','router0','netns',peer);
 await host('-n',peer,'addr','add','192.0.2.1/24','dev','router0');await host('-n',peer,'link','set','router0','up');
 await host('-n',ns,'link','set','lan0','up');await host('-n',ns,'link','add','Meta','type','dummy');await host('-n',ns,'link','set','Meta','up');
 await host('-n',ns,'addr','add','192.0.2.2/24','dev','lan0');
 for(const mode of ['auto','manual']){
  let clock=0;const runtime=new TransitNetwork({run,stateDir:dir,now:()=>clock});
  runtime.config={enabled:true,mode,interface:'lan0',returnGateway:'192.0.2.1',subnets:['192.0.2.0/24','198.51.100.0/24']};
  await host('-n',ns,'route','replace','unreachable','default','metric','32760','protocol','242','table','16471');
  await host('-n',ns,'route','flush','table','16471','type','unicast');
  await runtime.reconcile();const identity=runtime.tunIdentity;
  await host('-n',ns,'link','set','lan0','down');await host('-n',ns,'route','flush','table','16471','type','unicast');await host('-n',ns,'link','set','lan0','up');
  await runtime.reconcile();assert.equal(runtime.tunIdentity,identity);
  const routes=JSON.parse(await host('-n',ns,'-N','-j','route','show','table','16471'));
  assert.equal(routes.filter(r=>r.gateway==='192.0.2.1').length,mode==='auto'?1:2);assert.ok(routes.some(r=>['unreachable','7'].includes(r.type)));
  await run('ping',['-n','-m',String(0x46470101),'-c','1','-W','2','192.0.2.1']);
  await host('-n',ns,'rule','del','priority','8971');
  await run('nft',['flush','chain','inet','freedomgate_transit','guard']);await run('sysctl',['-qw','net.ipv4.ip_forward=0']);
  clock+=30000;await runtime.reconcile();assert.ok((await run('nft',['list','chain','inet','freedomgate_transit','guard'])).includes('drop'));
  assert.equal(await run('sysctl',['-n','net.ipv4.ip_forward']),'1');assert.ok((await host('-n',ns,'rule','show')).includes('8971'));
  await run('nft',['delete','table','inet','freedomgate_transit']);clock+=30000;await runtime.reconcile();assert.ok((await run('nft',['list','table','inet','freedomgate_transit'])).includes('chain guard'));
  await host('-n',ns,'route','flush','table','16470');await host('-n',ns,'route','flush','table','16471');await runtime.reconcile();
  await run('ping',['-n','-m',String(0x46470101),'-c','1','-W','2','192.0.2.1']);
  const start=calls.length;await runtime.reconcile();assert.ok(!calls.slice(start).some(([,a])=>a.includes('replace')));
  console.log(mode+': lost routes recovered with unchanged TUN; healthy routes untouched; closed fallback retained; marked packets delivered');
 }
}finally{await host('netns','del',ns).catch(()=>{});await host('netns','del',peer).catch(()=>{});await rm(dir,{recursive:true,force:true});}
