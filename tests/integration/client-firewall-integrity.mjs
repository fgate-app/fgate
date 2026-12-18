// Run only inside an unshared Linux user+network namespace. Never the host netns.
import assert from 'node:assert/strict';
import {readlink,mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {NetworkFirewall} from '../../server/network-firewall.js';
import {nftConfig} from '../../server/network-config.js';
import {multiNftConfig} from '../../server/network-runtime.js';
const execute=promisify(execFile),table='freedomgate_nat';
assert.equal(process.platform,'linux');assert.equal(process.getuid(),0);
assert.ok(process.env.FREEDOMGATE_TEST_HOST_NETNS,'The parent network namespace is required.');
assert.notEqual(await readlink('/proc/self/ns/net'),process.env.FREEDOMGATE_TEST_HOST_NETNS,'Refuse to run in the host network namespace.');
const run=async(command,args,options={})=>(await execute(command==='nft'?'/usr/sbin/nft':command,args,{timeout:10000,maxBuffer:1<<20,...options})).stdout;
const links=JSON.parse(await run('/usr/sbin/ip',['-j','link','show']));assert.deepEqual(links.map(row=>row.ifname),['lo'],'Only loopback may exist.');
await run('/usr/sbin/ip',['link','set','lo','up']);
const dir=await mkdtemp(join(tmpdir(),'fg-native-firewall-')),firewall=new NetworkFirewall({run,file:join(dir,'nft.conf')}),results=[];
const nft=(...args)=>run('nft',args),snapshot=async()=>JSON.parse(await nft('-j','-a','list','table','inet',table));
try{
 await nft('add','table','inet','fg_fixture_foreign');await nft('add','chain','inet','fg_fixture_foreign','untouched');const foreign=await nft('-j','-s','-t','list','table','inet','fg_fixture_foreign');
 const policies={single:nftConfig('lan0','wan0','10.20.0.0/24','192.0.2.0/24'),multiple:multiNftConfig([{interface:'wlan0',subnet:'10.20.0.0/24'},{interface:'eth0.20',subnet:'10.30.0.0/24'}],'wan0','192.0.2.0/24')};
 for(const [kind,rules] of Object.entries(policies)){
  let state=await firewall.ensure({rules});assert.equal(state.changed,true);const expected=state.signature;
  assert.equal((await firewall.ensure({rules,signature:expected})).changed,false);
  const originalRules=(await snapshot()).nftables.filter(row=>row.rule).map(row=>({chain:row.rule.chain,ordinal:(row.rule.handle)}));
  // Remove each generated rule independently; fresh handles are located by ordinal position.
  for(let index=0;index<originalRules.length;index++){
   const rule=(await snapshot()).nftables.filter(row=>row.rule)[index].rule;
   await nft('delete','rule','inet',table,rule.chain,'handle',String(rule.handle));
   state=await firewall.ensure({rules,signature:expected});assert.equal(state.changed,true);assert.equal(state.signature,expected);
  }
  await nft('flush','table','inet',table);assert.equal((await firewall.ensure({rules,signature:expected})).signature,expected);
  await nft('delete','table','inet',table);assert.equal((await firewall.ensure({rules,signature:expected})).signature,expected);
  await nft('insert','rule','inet',table,'forward','accept');assert.equal((await firewall.ensure({rules,signature:expected})).signature,expected);
  const before=await firewall.readSignature();await assert.rejects(firewall.ensure({rules:rules+'invalid syntax\n',signature:expected}));assert.equal(await firewall.readSignature(),before);assert.equal(await readFile(firewall.file,'utf8'),rules);
  assert.equal((await firewall.ensure({rules})).changed,true,'legacy state must establish its own trusted baseline');
  assert.equal((await firewall.ensure({rules,signature:expected})).changed,false);
  results.push({policy:kind,individualRulesRepaired:originalRules.length,emptyAndMissingTable:true,unexpectedAcceptRemoved:true,invalidTransactionPreservedPolicy:true,legacyBaseline:true,idempotent:true});
 }
 const rules=policies.single+'add chain inet freedomgate_nat fixture_output { type filter hook output priority 0; policy accept; }\nadd rule inet freedomgate_nat fixture_output counter\n';
 const state=await firewall.ensure({rules});await run('/usr/bin/ping',['-c','1','-W','1','127.0.0.1']);
 const packets=(await snapshot()).nftables.flatMap(row=>row.rule?.expr || []).find(expr=>expr.counter?.packets>0);assert.ok(packets,'A real counter must have changed.');assert.equal((await firewall.ensure({rules,signature:state.signature})).changed,false);
 assert.equal(await nft('-j','-s','-t','list','table','inet','fg_fixture_foreign'),foreign);assert.deepEqual(await readdir(dir),['nft.conf']);
 console.log(JSON.stringify({platform:process.platform,arch:process.arch,kernel:(await run('/usr/bin/uname',['-r'])).trim(),nftVersion:(await nft('--version')).trim(),isolatedNamespace:true,hostNetworkChanged:false,results,counterChangeIgnored:true,foreignTablePreserved:true,temporaryBatchesRemoved:true}));
}finally{await rm(dir,{recursive:true,force:true});}
