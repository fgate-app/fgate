import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {RuleTrafficHistory,validateTrafficBounds,readRuleTraffic} from '../server/rule-traffic-history.js';import {ruleTrafficBounds} from '../web/src/lib/rule-traffic-periods.js';import {Auth} from '../server/auth.js';import {Store} from '../server/store.js';import {ConfigurationBackups} from '../server/configuration-backup.js';
const base=Date.UTC(2026,11,15),grain=900000;
const snapshot=(bytes,extra={})=>({available:true,startedAt:'engine-a',groups:{alpha:{upload:bytes,download:bytes*2}},devices:{},...extra});
test('rule history observes deltas once, skips lifetime baseline, new processes and reset counters, and survives restart',()=>{
 const db=new DatabaseSync(':memory:');let time=base;const options={now:()=>time};
 try{let history=new RuleTrafficHistory(db,options);history.observe(snapshot(100000));assert.deepEqual(history.read([base,base+3600000]).buckets[0].values,{});time+=10000;history.observe(snapshot(100100));history.observe(snapshot(100100));assert.equal(history.read([base,base+3600000]).buckets[0].values['groups:alpha'],300);history.flush();history=new RuleTrafficHistory(db,options);history.observe(snapshot(200000));time+=10000;history.observe(snapshot(200010));assert.equal(history.read([base,base+3600000]).buckets[0].values['groups:alpha'],330);history.observe(snapshot(0));history.observe(snapshot(10));assert.equal(history.read([base,base+3600000]).buckets[0].values['groups:alpha'],360);history.observe(snapshot(500000,{startedAt:'engine-b'}));assert.equal(history.read([base,base+3600000]).buckets[0].values['groups:alpha'],360);history.flush();assert.equal(db.prepare('SELECT count(*) n FROM rule_traffic_history').get().n,1);}finally{db.close();}
});
test('history separates devices, new rules and calendar buckets; unavailable collection does not fabricate zero samples',()=>{
 const db=new DatabaseSync(':memory:');let time=base;try{const history=new RuleTrafficHistory(db,{now:()=>time});history.observe(snapshot(100));time+=grain;history.observe(snapshot(110,{devices:{phone:{upload:5,download:10}}}));let data=history.read([base,base+grain,base+grain*2]);assert.equal(data.buckets[1].values['devices:phone'],15);assert.equal(data.buckets[1].values['groups:alpha'],30);history.observe({available:false});assert.equal(history.read([base,base+3600000]).available,false);time+=grain;history.observe(snapshot(120));data=history.read([base,base+3600000]);assert.equal(data.buckets[0].values['groups:alpha'],60);assert.ok(!JSON.stringify(data).includes('phoneSource'));}finally{db.close();}
});
test('retention and row cap prune old aggregates and restoration clears pending samples and cached history',()=>{
 const db=new DatabaseSync(':memory:');let time=base;try{const history=new RuleTrafficHistory(db,{now:()=>time,maxRows:3,retentionMs:grain*4});history.observe(snapshot(0));for(let i=1;i<=5;i++){time=base+i*grain;history.observe(snapshot(i));history.flush();}assert.equal(db.prepare('SELECT count(*) n FROM rule_traffic_history').get().n,3);assert.equal(db.prepare('SELECT min(time) n FROM rule_traffic_history').get().n,base+3*grain);time+=grain*10;history.observe({available:false});assert.equal(db.prepare('SELECT count(*) n FROM rule_traffic_history').get().n,0,'retention still runs during collection outages');time+=grain;history.observe(snapshot(8));db.exec('DELETE FROM rule_traffic_history;DELETE FROM rule_traffic_history_meta');assert.deepEqual(history.read([base,base+grain*8]).buckets[0].values,{});history.flush();assert.equal(db.prepare('SELECT count(*) n FROM rule_traffic_history').get().n,0);time+=grain*10;history.observe(snapshot(9));history.flush();assert.equal(db.prepare('SELECT count(*) n FROM rule_traffic_history').get().n,0);}finally{db.close();}
});
test('calendar boundaries support DST and quarter-hour zones; malformed and excessive ranges are rejected',()=>{
 const previous=process.env.TZ;try{process.env.TZ='America/New_York';const spring=ruleTrafficBounds('day',Date.UTC(2026,2,8,18)),autumn=ruleTrafficBounds('day',Date.UTC(2026,10,1,18));assert.equal(spring.length,24);assert.equal(autumn.length,26);assert.equal(ruleTrafficBounds('week',base).length,8);assert.equal(ruleTrafficBounds('month',base).length,31);assert.deepEqual(validateTrafficBounds(JSON.stringify(spring),Date.UTC(2026,2,8,18)),spring);process.env.TZ='Asia/Kathmandu';const nepal=ruleTrafficBounds('day',base);assert.deepEqual(validateTrafficBounds(JSON.stringify(nepal),base),nepal);for(const value of ['null','{}','[1,1]','[]',JSON.stringify([base-40*86400000,base]),JSON.stringify([base,base+9999999999])])assert.throws(()=>validateTrafficBounds(value,base),/Invalid traffic history range/);}finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
test('per-user card preferences normalize old data and survive portable backups while runtime history stays excluded and is cleared',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-traffic-backup-')),store=new Store(':memory:');try{const auth=new Auth(store.db),admin=await auth.create({username:'admin',password:'Synthetic dashboard password'},true),viewer=await auth.create({username:'viewer',password:'Synthetic dashboard password',role:'viewer'}),backups=new ConfigurationBackups(store,{stateDir:directory}),history=new RuleTrafficHistory(store.db,{now:()=>base});assert.deepEqual(auth.dashboardPreferences(admin.id),{period:'day',hiddenRuleIds:[]});auth.saveDashboardPreferences(admin.id,{period:'week',hiddenRuleIds:['groups:alpha']});assert.equal(auth.dashboardPreferences(viewer.id).period,'day');history.observe(snapshot(10));history.observe(snapshot(20));history.flush();const saved=backups.validate(backups.capture());assert.ok(!('rule_traffic_history' in saved.tables));auth.saveDashboardPreferences(admin.id,{period:'month',hiddenRuleIds:[]});backups.apply(saved);assert.equal(auth.dashboardPreferences(admin.id).period,'week');assert.deepEqual(history.read([base,base+3600000]).buckets[0].values,{});const old=structuredClone(saved);for(const row of old.tables.users)delete row.dashboard_preferences;backups.apply(backups.validate(old));assert.deepEqual(auth.dashboardPreferences(admin.id),{period:'day',hiddenRuleIds:[]});assert.throws(()=>auth.saveDashboardPreferences(admin.id,{period:'all',hiddenRuleIds:[]}),/Invalid traffic card settings/);backups.apply(backups.factory());assert.equal(auth.users().length,0);assert.equal(store.db.prepare('SELECT count(*) n FROM rule_traffic_history').get().n,0);}finally{store.close();rmSync(directory,{recursive:true,force:true});}
});


test('a failed disk flush retains pending bytes without replaying them on the next sample',()=>{
 const db=new DatabaseSync(':memory:');try{const history=new RuleTrafficHistory(db,{now:()=>base,flushMs:0});history.observe(snapshot(0));db.exec("CREATE TRIGGER history_failure BEFORE INSERT ON rule_traffic_history BEGIN SELECT RAISE(ABORT,'fixture'); END");assert.throws(()=>history.observe(snapshot(10)),/fixture/);db.exec('DROP TRIGGER history_failure');history.observe(snapshot(20));assert.equal(history.read([base,base+3600000]).buckets[0].values['groups:alpha'],60);history.flush();assert.equal(history.read([base,base+3600000]).buckets[0].values['groups:alpha'],60);}finally{db.close();}
});

test('traffic presentation excludes blocking rules and their cached or pending bytes, including route changes',()=>{
 const store=new Store(':memory:'),history=new RuleTrafficHistory(store.db,{now:()=>base});
 try{
  const insert=store.db.prepare('INSERT INTO route_groups(id,name,entries,route_id,created_at,devices,enabled) VALUES(?,?,?,?,?,?,?)');
  insert.run('forward','Allowed','[]',null,'2026-12-15','[]',1);
  insert.run('block','Global block','[]','block','2026-12-15','[]',1);
  insert.run('scoped','Device block','[]','block','2026-12-15','["192.0.2.1"]',1);
  insert.run('disabled','Disabled block','[]','block','2026-12-15','[]',0);
  store.db.prepare('INSERT INTO device_routes(id,name,identifier,route_id,created_at) VALUES(?,?,?,?,?)').run('device','Device','192.0.2.2',null,'2026-12-15');
  const values={forward:{upload:100,download:200},block:{upload:5000,download:5000},scoped:{upload:6000,download:6000},disabled:{upload:7000,download:7000}};
  history.observe({available:true,groups:{},devices:{}});history.observe({available:true,groups:values,devices:{device:{upload:20,download:30}}});
  const bounds=[base,base+3600000],check=()=>{const data=readRuleTraffic(store.db,history,bounds);assert.deepEqual(data.rules.map(row=>row.id),['groups:forward','devices:device']);assert.deepEqual(data.buckets[0].values,{'groups:forward':300,'devices:device':50});};
  check();history.flush();check();
  store.db.prepare("UPDATE route_groups SET route_id='block' WHERE id='forward'").run();
  let data=readRuleTraffic(store.db,history,bounds);assert.deepEqual(data.rules.map(row=>row.id),['devices:device']);assert.deepEqual(data.buckets[0].values,{'devices:device':50});
  store.db.prepare("UPDATE device_routes SET route_id='block' WHERE id='device'").run();data=readRuleTraffic(store.db,history,bounds);assert.deepEqual(data.rules,[]);assert.deepEqual(data.buckets[0].values,{});
  assert.equal(history.read(bounds).buckets[0].values['groups:forward'],300,'presentation does not mutate historical or cached data');
 }finally{store.close();}
});

test('Other history preserves unmatched and retired rule bytes, survives flush and restart, and keeps blocks out',()=>{
 const store=new Store(':memory:');let time=base;
 try{
  let history=new RuleTrafficHistory(store.db,{now:()=>time});
  const insert=store.db.prepare('INSERT INTO route_groups(id,name,entries,route_id,created_at) VALUES(?,?,?,?,?)');
  insert.run('shown','Shown','[]',null,'2026-12-15');insert.run('hidden','Hidden','[]',null,'2026-12-15');insert.run('retired','Retired','[]',null,'2026-12-15');insert.run('blocked','Blocked','[]','block','2026-12-15');
  history.observe({available:true,groups:{},unmatched:{upload:1000,download:2000}});time+=10000;
  history.observe({available:true,groups:{shown:{upload:10,download:20},hidden:{upload:30,download:40},retired:{upload:5,download:5},blocked:{upload:999,download:999}},unmatched:{upload:1100,download:2200}});
  store.db.prepare("DELETE FROM route_groups WHERE id='retired'").run();
  const check=()=>{const data=readRuleTraffic(store.db,history,[base,base+3600000]);assert.deepEqual(data.rules.map(row=>row.id),['groups:shown','groups:hidden']);assert.deepEqual(data.buckets[0].values,{'__unmatched__':300,'groups:shown':30,'groups:hidden':70,'groups:retired':10});};
  check();history.flush();history=new RuleTrafficHistory(store.db,{now:()=>time});check();
  history.observe({available:true,groups:{},unmatched:{upload:5000,download:5000}});check();time+=10000;history.observe({available:true,groups:{},unmatched:{upload:5010,download:5020}});
  assert.equal(readRuleTraffic(store.db,history,[base,base+3600000]).buckets[0].values.__unmatched__,330);
 }finally{store.close();}
});
