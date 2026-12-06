import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {Store} from '../server/store.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
test('overlapping Google/YouTube lists follow visible order and keep the winning owner after reorder and disable',()=>{
 const store=new Store(':memory:');
 try{
  const proxy=store.importProfile({value:'socks5://192.0.2.1:1080'}),eu=store.saveConnectionGroup(null,{name:'Europe',members:[proxy.id]}),us=store.saveConnectionGroup(null,{name:'USA',members:[proxy.id]});
  const google=store.addRouteGroup({name:'Gemini',entries:['placeholder.example'],routeId:eu.id}),youtube=store.addRouteGroup({name:'YouTube',entries:['placeholder.example'],routeId:us.id});
  for(const [group,id,entries] of [[google,'google',['google.com','youtube.com','googlevideo.com']],[youtube,'youtube',['youtube.com','googlevideo.com']]])store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=?').run(JSON.stringify([{id,label:id,entries,combined:false,exclusions:[]}]),group.id);
  function check(winner,target){
   let owners;const groups=store.routeGroups();assert.equal(groups.filter(g=>g.enabled)[0].id,winner.id);
   const config=parse(buildMihomoConfig(defaultDnsSettings,{onRuleOwners:value=>{owners=value;}},{profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all(),groups,devices:[],connectionGroups:store.connectionGroups()}));
   for(const domain of ['youtube.com','googlevideo.com']){const index=config.rules.findIndex(rule=>rule.startsWith('DOMAIN-SUFFIX,'+domain+','));assert.ok(index>=0);assert.equal(config.rules[index],'DOMAIN-SUFFIX,'+domain+',cg-'+target.id);assert.deepEqual(owners[index],{kind:'groups',id:winner.id});}
  }
  store.placeRouteGroup(google.id,youtube.id,'before');check(google,eu);
  store.placeRouteGroup(youtube.id,google.id,'before');check(youtube,us);
  store.setRouteEnabled('groups',youtube.id,false);check(google,eu);
 }finally{store.close();}
});
