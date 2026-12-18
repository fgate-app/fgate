import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {NetworkFirewall} from '../server/network-firewall.js';
import {nftablesSignature} from '../server/nftables-integrity.js';
import {nftConfig} from '../server/network-config.js';
import {canReuseNetwork} from '../server/network-reuse.js';
const rules=nftConfig('lan0','wan0','10.20.0.0/24','192.0.2.0/24');
const policy=rules=>({nftables:[{table:{family:'inet',name:'freedomgate_nat',handle:1}},{chain:{family:'inet',table:'freedomgate_nat',name:'forward'}},{rule:{family:'inet',table:'freedomgate_nat',chain:'forward',expr:[{fixture:rules}],handle:2}}]});
const missing=()=>Object.assign(Error('No such file or directory'),{stderr:'No such file or directory'});
async function fixture(work){
 const dir=await mkdtemp(join(tmpdir(),'fg-firewall-')),file=join(dir,'nft.conf'),kernel={state:null,calls:[]};
 const run=async(command,args,options)=>{
  assert.equal(command,'nft');kernel.calls.push(args);
  if(args.includes('-f')){
   const path=args.at(-1),text=await readFile(path,'utf8');assert.equal((await stat(path)).mode&0o777,0o600);
   if(args.includes('--check')){if(kernel.failCheck)throw Error('Invalid generated policy.');return '';}
   if(kernel.failApply)throw Error('Kernel rejected the transaction.');
   assert.equal(text,(kernel.state?'delete table inet freedomgate_nat\n':'')+kernel.expected);kernel.state=policy(kernel.expected);return '';
  }
  assert.deepEqual(args,['-j','-s','-t','list','table','inet','freedomgate_nat']);assert.equal(options.env.LC_ALL,'C','missing-table diagnostics must not depend on host locale');
  if(kernel.failRead)throw kernel.failRead;if(!kernel.state)throw missing();return JSON.stringify(kernel.state);
 };
 kernel.expected=rules;const firewall=new NetworkFirewall({run,file});
 try{await work({kernel,firewall,file,dir});}finally{await rm(dir,{recursive:true,force:true});}
}

test('unchanged owned policy performs one stateless read without rewriting runtime files',()=>fixture(async({kernel,firewall,file,dir})=>{
 const first=await firewall.ensure({rules});assert.equal(first.changed,true);const before=(await stat(file)).mtimeMs;kernel.calls=[];
 kernel.state.nftables.unshift({metainfo:{version:'different'}});kernel.state.nftables[1].table.handle=900;
 const result=await firewall.ensure({rules,signature:first.signature});assert.deepEqual(result,{changed:false,signature:first.signature});assert.equal(kernel.calls.length,1);assert.equal((await stat(file)).mtimeMs,before);assert.deepEqual(await readdir(dir),['nft.conf']);
}));

for(const damage of ['empty','missing','changed-rule','changed-order','missing-baseline','changed-generator','changed-saved-file'])test('repairs '+damage+' without touching interface or daemon commands',()=>fixture(async({kernel,firewall,file,dir})=>{
 const first=await firewall.ensure({rules});let signature=first.signature,next=rules;
 if(damage==='empty')kernel.state.nftables=kernel.state.nftables.slice(0,1);
 if(damage==='missing')kernel.state=null;
 if(damage==='changed-rule')kernel.state.nftables.at(-1).rule.expr=[];
 if(damage==='changed-order')kernel.state.nftables.reverse();
 if(damage==='missing-baseline')signature=undefined;
 if(damage==='changed-generator'){next=rules.replace(':53053',':53054');kernel.expected=next;}
 if(damage==='changed-saved-file')await writeFile(file,'old generator');
 kernel.calls=[];const result=await firewall.ensure({rules:next,signature});assert.equal(result.changed,true);assert.equal(result.signature,nftablesSignature(JSON.stringify(policy(next))));assert.equal(await readFile(file,'utf8'),next);assert.equal(kernel.calls.filter(args=>args.includes('-f')).length,2);assert.deepEqual(await readdir(dir),['nft.conf']);
 kernel.calls=[];assert.equal((await firewall.ensure({rules:next,signature:result.signature})).changed,false);assert.equal(kernel.calls.length,1);
}));

for(const failure of ['read','check','apply'])test('failed '+failure+' preserves saved policy and never publishes a new baseline',()=>fixture(async({kernel,firewall,file,dir})=>{
 const first=await firewall.ensure({rules}),before=structuredClone(kernel.state),next=rules+'\n# next';kernel.expected=next;
 if(failure==='read')kernel.failRead=Error('Permission denied.');
 if(failure==='check')kernel.failCheck=true;
 if(failure==='apply')kernel.failApply=true;
 await assert.rejects(firewall.ensure({rules:next,signature:first.signature}));assert.deepEqual(kernel.state,before);assert.equal(await readFile(file,'utf8'),rules);assert.deepEqual(await readdir(dir),['nft.conf']);
 kernel.failRead=null;kernel.failCheck=false;kernel.failApply=false;assert.equal((await firewall.ensure({rules:next,signature:first.signature})).changed,true);
}));

test('invalid kernel JSON never becomes a trusted empty policy',()=>fixture(async({kernel,firewall,file})=>{
 await firewall.ensure({rules});for(const state of [{},{nftables:[]},{nftables:[{table:{family:'inet',name:'foreign'}}]}]){kernel.state=state;kernel.calls=[];await assert.rejects(firewall.ensure({rules}));assert.equal(kernel.calls.length,1);assert.equal(await readFile(file,'utf8'),rules);}
}));

test('physical network reuse does not force a restart when only the firewall is missing',async()=>{
 const parsed={uplink:'wan0',client:'lan0',clientType:'ethernet',address:'10.20.0.1',prefix:24};
 const current={...parsed,uplinkSubnet:'192.0.2.2/24'};
 assert.equal(await canReuseNetwork({parsed,current,daemonRunning:async()=>true,run:async(command,args)=>{
  assert.notEqual(command,'nft','the firewall has an independent repair path');return command==='sysctl'?'1':args.at(-1)==='wan0'?'inet 192.0.2.2/24 scope global':'inet 10.20.0.1/24 scope global';
 }}),true);
});
