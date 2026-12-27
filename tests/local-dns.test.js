import test from 'node:test';
import assert from 'node:assert/strict';
import {localDnsRoutes,localDnsRules,SYSTEM_LOCAL_ID,SYSTEM_LOCAL_ERROR} from '../server/local-dns.js';
import {Store} from '../server/store.js';
import {FilterPolicy} from '../server/filter-policy.js';
import {createServer} from '../server/index.js';

const setup={uplink:{interface:'eth0'},transit:{enabled:true,interface:'eth0'},client:{enabled:false,interface:'wlan0',subnet:'10.20.0.1/24'}};
const interfaces={eth0:[{address:'192.168.77.2'}],wlan0:[{address:'10.20.0.1'}],Meta:[{address:'198.18.0.1'}]};
test('system name follows assigned transit address without modifying saved aliases',()=>{
 const saved=[{id:'old',alias:'fgate.home',target:'10.20.0.1',enabled:false},{id:'user',alias:'printer.home',target:'192.168.77.10',enabled:true}];
 const copy=structuredClone(saved),rows=localDnsRoutes(saved,setup,interfaces);
 assert.equal(rows.length,2);assert.deepEqual(rows[0],{id:SYSTEM_LOCAL_ID,alias:'fgate.home',target:'192.168.77.2',enabled:true,system:true});assert.deepEqual(rows[1],saved[1]);assert.deepEqual(saved,copy);
 assert.equal(localDnsRoutes(saved,setup,{eth0:[{address:'192.168.99.2'}]})[0].target,'192.168.99.2','restoring on another host never reuses the exported address');
});
test('own and transit networks coexist; inactive or absent addresses never become system answers',()=>{
 const own={...setup,client:{...setup.client,enabled:true},transit:{enabled:false}};
 assert.equal(localDnsRoutes([],own,interfaces)[0].target,'10.20.0.1');
 assert.equal(localDnsRoutes([],{...own,transit:setup.transit},interfaces)[0].target,'192.168.77.2');
 assert.equal(localDnsRoutes([],own,{eth0:interfaces.eth0})[0].target,'192.168.77.2');
 assert.equal(localDnsRoutes([],setup,{wlan0:interfaces.wlan0,Meta:interfaces.Meta,eth0:[{address:'127.0.0.1'},{address:'198.18.0.2'},{address:'169.254.1.1'},{address:'224.0.0.1'},{address:'2001:db8::1'}]})[0].target,'');
 const vlan={...own,client:{...own.client,interface:'eth1',vlanId:'20'}};
 assert.equal(localDnsRoutes([],vlan,{'eth1.20':interfaces.wlan0})[0].target,'10.20.0.1');
});
test('local alias chains use exact answers while cycles, disabled links and network targets fail closed',()=>{
 const rows=[{alias:'first.home',target:'second.home'},{alias:'second.home',target:'192.0.2.10'},{alias:'external.home',target:'example.org'},{alias:'cycle.home',target:'cycle2.home'},{alias:'cycle2.home',target:'cycle.home'},{alias:'off.home',target:'192.0.2.11',enabled:false},{alias:'off-link.home',target:'off.home'},{alias:'network.home',target:'192.0.2.0/24'},{alias:'network-link.home',target:'network.home'}];
 const rules=localDnsRules(rows);
 assert.ok(rules.includes('/^first\\.home$/$dnsrewrite=NOERROR;A;192.0.2.10'));
 assert.ok(rules.includes('/^external\\.home$/$dnsrewrite=NOERROR;CNAME;example.org'));
 for(const alias of ['cycle','cycle2','off-link','network-link'])assert.ok(rules.includes('/^'+alias+'\\.home$/$dnsrewrite=NOERROR;;'));
 assert.ok(!rules.some(rule=>rule.startsWith('/^off\\.') || rule.startsWith('/^network\\.')));
});
test('DNS policy replaces old system answer, preserves custom rewrites and fails closed without an address',async()=>{
 const store=new Store(':memory:');let rules=[],assigned=interfaces;
 const filter={userRules:async()=>rules,reconcileUserRules:async(_,desired)=>{rules=desired;}};
 const policy=new FilterPolicy(store,filter,{network:()=>setup,interfaces:()=>assigned});
 try{
  store.addLocalRoute({alias:'fgate.home',target:'10.20.0.1'});
  const custom=store.addLocalRoute({alias:'printer.home',target:'192.168.77.10'});
  store.addLocalRoute({alias:'network.home',target:'192.168.77.0/24'});
  await policy.change(()=>{});
  assert.ok(rules.includes('/^fgate\\.home$/$dnsrewrite=NOERROR;A;192.168.77.2'));
  assert.ok(rules.includes('/^printer\\.home$/$dnsrewrite=NOERROR;A;192.168.77.10'));
  assert.ok(!rules.some(rule=>rule.includes('10.20.0.1') || rule.includes('network')));
  assigned={};await policy.change(()=>{});assert.ok(rules.includes('/^fgate\\.home$/$dnsrewrite=NOERROR;;'));
  await policy.change(()=>store.updateLocalRoute(custom.id,{target:'2001:db8::1'}));assert.ok(rules.some(rule=>rule.endsWith(';AAAA;2001:db8::1')));
  await policy.change(()=>store.setRouteEnabled('locals',custom.id,false));assert.ok(!rules.some(rule=>rule.includes('printer')));
  assert.equal(store.localRoutes().find(row=>row.alias==='fgate.home').target,'10.20.0.1');
 }finally{store.close();}
});
test('API exposes one system record and rejects attempts to edit the reserved name or its legacy row',async()=>{
 const store=new Store(':memory:'),old=store.addLocalRoute({alias:'fgate.home',target:'10.20.0.1'}),custom=store.addLocalRoute({alias:'printer.home',target:'192.0.2.2'});
 const server=createServer(store);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{
  const setup=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'fixture password 12345'})});
  const session=await setup.json(),headers={'Content-Type':'application/json',Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
  const rows=(await(await fetch(base+'routes',{headers})).json()).locals;
  assert.equal(rows.filter(row=>row.alias==='fgate.home').length,1);assert.equal(rows[0].system,true);assert.ok(rows.some(row=>row.id===custom.id));
  for(const id of [SYSTEM_LOCAL_ID,old.id])for(const [suffix,method,body] of [['','PUT',{target:'192.0.2.3'}],['','DELETE',{}],...(id===old.id?[['/enabled','PUT',{enabled:false}]]:[])]){
   const result=await fetch(base+'routes/locals/'+id+suffix,{method,headers,body:JSON.stringify(body)});assert.equal(result.status,400);assert.equal((await result.json()).error,SYSTEM_LOCAL_ERROR);
  }
  for(const [path,method] of [['routes/locals','POST'],['routes/locals/'+custom.id,'PUT']]){const result=await fetch(base+path,{method,headers,body:JSON.stringify({alias:' FGATE.HOME ',target:'192.0.2.3'})});assert.equal(result.status,400);}
  const disabled=await fetch(base+'routes/locals/'+SYSTEM_LOCAL_ID+'/enabled',{method:'PUT',headers,body:JSON.stringify({enabled:false})});assert.equal(disabled.status,200);assert.equal(store.systemLocalNameEnabled(),false);assert.equal((await(await fetch(base+'routes',{headers})).json()).locals[0].enabled,false);
  const changed=await fetch(base+'routes/locals/'+custom.id,{method:'PUT',headers,body:JSON.stringify({target:'192.0.2.3'})});assert.equal(changed.status,200);assert.equal((await changed.json()).target,'192.0.2.3');
 }finally{await new Promise(resolve=>server.close(resolve));store.close();}
});
