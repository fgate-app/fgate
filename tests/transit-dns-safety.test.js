import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parse} from 'yaml';
import {buildMihomoConfig,MihomoSupervisor} from '../server/mihomo.js';
import {defaultDnsSettings,validateDnsSettings} from '../server/dns-resolvers.js';
import {transitNft} from '../server/transit-network.js';
import {validateTransitDns,TRANSIT_DNS_MESSAGE} from '../server/transit-dns-safety.js';
import {createApiClient} from '../web/src/lib/api.js';

const transit={enabled:true,mode:'auto',interface:'eth0',returnGateway:'192.168.1.1',onLinkSubnets:['192.168.1.0/24']};
const routes={profiles:[],configs:[],groups:[],devices:[],transit};
const settings={...defaultDnsSettings,fakeIpRange:'10.99.0.1/16'};
const build=(dns=settings,policy=routes,options={})=>parse(buildMihomoConfig(dns,options,policy));

test('private fake-IP reproduces the local-destination bypass conflict independently of the default',()=>{
 assert.match(transitNft(transit),/ip daddr \{ 10\.0\.0\.0\/8/);
 assert.throws(()=>build(),error=>error.code==='TRANSIT_FAKE_IP_CONFLICT' && error.parameters.range==='10.99.0.1/16' && error.parameters.conflict==='10.0.0.0/8');
 assert.equal(validateDnsSettings(settings).fakeIpRange,settings.fakeIpRange,'saved custom ranges are not silently migrated');
});
test('compatible default/custom pool, redir-host and own DHCP without transit remain usable',()=>{
 for(const pool of ['198.18.0.1/16','198.19.0.1/24'])assert.equal(build({...settings,fakeIpRange:pool}).dns['fake-ip-range'],pool);
 assert.equal(build({...settings,enhancedMode:'redir-host'}).dns['enhanced-mode'],'redir-host');
 assert.equal(build(settings,{...routes,transit:{enabled:false}},{lanSubnets:['10.20.0.0/24']}).dns['fake-ip-range'],settings.fakeIpRange);
});
test('gateway enablement leaves real-address DNS unchanged; explicit fake-IP remains validated',()=>{
 for(const engine of ['tor','lantern','geph']){
  const policy={...routes,profiles:[{id:'gateway-test',engine,enabled:true}]};
  assert.equal(build({...settings,enhancedMode:'redir-host'},policy).dns['enhanced-mode'],'redir-host');
  assert.throws(()=>build(settings,policy),{code:'TRANSIT_FAKE_IP_CONFLICT'});
  policy.profiles[0].enabled=false;
  assert.equal(build({...settings,enhancedMode:'redir-host'},policy).dns['enhanced-mode'],'redir-host');
 }
});
test('actual on-link networks, own DHCP ranges and manual source networks are checked',()=>{
 const dns={'enhanced-mode':'fake-ip','fake-ip-range':'198.18.0.1/16'};
 for(const options of [{transit:{...transit,onLinkSubnets:['198.18.2.0/24']}},{transit,lanSubnets:['198.18.3.0/24']},{transit:{...transit,mode:'manual',subnets:['198.18.4.0/24']}}])assert.throws(()=>validateTransitDns(dns,options),{code:'TRANSIT_FAKE_IP_CONFLICT'});
});
test('supervisor rejects before module preparation or writing candidates and keeps live DNS untouched',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-transit-dns-'));let prepared=0;
 const module={prepare:async()=>{prepared++;throw Error('must not prepare');},status:()=>({})};
 const supervisor=new MihomoSupervisor({stateDir:directory,binary:'/bin/true',tor:module,lantern:module,geph:module,xray:module,ssRelay:module});
 try{
  supervisor._routes=routes;supervisor.state='running';supervisor._lastSettings={...settings,fakeIpRange:'198.18.0.1/16'};
  mkdirSync(supervisor.dir,{recursive:true});writeFileSync(supervisor.configPath,'previous config');
  const result=await supervisor.apply(settings);
  assert.equal(result.code,'TRANSIT_FAKE_IP_CONFLICT');assert.equal(prepared,0);assert.equal(readFileSync(supervisor.configPath,'utf8'),'previous config');assert.equal(existsSync(supervisor.configPath+'.new'),false);assert.equal(supervisor.state,'running');assert.equal(supervisor._lastSettings.fakeIpRange,'198.18.0.1/16');
 }finally{rmSync(directory,{recursive:true,force:true});}
});
test('client renders parameterized safety errors in the selected language',async()=>{
 const parameters={range:'10.99.0.1/16',conflict:'10.0.0.0/8'};
 const api=createApiClient({getSession:()=>null,translate:(key,args)=>{assert.equal(key,TRANSIT_DNS_MESSAGE);assert.deepEqual(args,parameters);return 'localized conflict';},fetch:async()=>Response.json({code:'TRANSIT_FAKE_IP_CONFLICT',messageKey:TRANSIT_DNS_MESSAGE,parameters,error:'English fallback'},{status:400})});
 await assert.rejects(api('dns'),/localized conflict/);
});

test('API gateway toggle preserves real-address DNS while unsafe explicit fake-IP saves are rejected',async()=>{
 const {Store}=await import('../server/store.js');const {createServer}=await import('../server/index.js');
 const directory=mkdtempSync(join(tmpdir(),'fg-transit-dns-api-')),store=new Store(':memory:');
 const module={status:()=>({}),available:()=>true};
 const supervisor=new MihomoSupervisor({stateDir:directory,binary:'/bin/true',tor:module,lantern:module,geph:module,xray:module,ssRelay:module});
 supervisor._routes=routes;supervisor.state='running';supervisor._lastSettings={...settings,enhancedMode:'redir-host'};
 store.updateDnsSettings(supervisor._lastSettings);
 const server=createServer(store,{supervisor});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port+'/api/';
 try{
  const login=await fetch(url+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'transit fixture 12345'})}),session=await login.json();
  const headers={'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':session.csrf};
  const tor=store.profiles().find(profile=>profile.engine==='tor');
  const toggled=await fetch(url+'profiles/'+tor.id,{method:'PUT',headers,body:JSON.stringify({enabled:true})});
  assert.equal(toggled.status,200);assert.equal(store.profiles().find(profile=>profile.id===tor.id).enabled,true);assert.equal(store.dnsSettings().enhancedMode,'redir-host');
  const pending=await(await fetch(url+'changes/status',{headers})).json();assert.equal(pending.state,'pending');
  const disabled=await fetch(url+'profiles/'+tor.id,{method:'PUT',headers,body:JSON.stringify({enabled:false})});assert.equal(disabled.status,200);assert.equal(store.profiles().find(profile=>profile.id===tor.id).enabled,false);
  const saved=await fetch(url+'dns',{method:'PUT',headers,body:JSON.stringify(settings)});
  const detail=await saved.json();assert.equal(saved.status,502,JSON.stringify(detail));assert.equal(detail.parameters.range,'10.99.0.1/16');assert.equal(store.dnsSettings().enhancedMode,'redir-host');const event=store.db.prepare("SELECT detail FROM events WHERE status=502 ORDER BY id DESC LIMIT 1").get();assert.equal(JSON.parse(event.detail).code,'TRANSIT_FAKE_IP_CONFLICT');
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(directory,{recursive:true,force:true});}
});

test('network apply preflight rejects before backup, suspension, persistence or helper changes',async()=>{
 const {applyNetworkSettings}=await import('../server/network-apply.js');let touched=0;
 const supervisor={_routes:routes,lanSubnets:[],validateDns:MihomoSupervisor.prototype.validateDns};
 const store={networkSettings:()=>({transit:{enabled:false}}),networkSettingsRecord:()=>null,dnsSettings:()=>settings,updateNetworkSettings:()=>{touched++;}};
 await assert.rejects(applyNetworkSettings(store,{client:{enabled:false},transit},{interfaces:[],supervisor,backup:()=>{touched++;},pauseTransit:()=>{touched++;},networkApply:()=>{touched++;}}),{code:'TRANSIT_FAKE_IP_CONFLICT'});
 assert.equal(touched,0);
});
