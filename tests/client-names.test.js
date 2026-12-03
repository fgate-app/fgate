import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const folder=mkdtempSync(join(tmpdir(),'fg-client-names-')),file=join(folder,'dnsmasq.leases');
const previous=process.env.FREEDOMGATE_LEASE_FILE;process.env.FREEDOMGATE_LEASE_FILE=file;
const {clientsView}=await import('../server/clients.js');
if(previous===undefined)delete process.env.FREEDOMGATE_LEASE_FILE;else process.env.FREEDOMGATE_LEASE_FILE=previous;
test.after(()=>rmSync(folder,{recursive:true,force:true}));
function setLeases(rows){writeFileSync(file,rows.map(row=>[Math.floor(row.expiresAt/1000),row.mac,row.ip,row.hostname,row.clientId].join(' ')).join('\n'));}
const mac='aa:bb:cc:dd:ee:ff';
const leases=[{mac,ip:'10.20.0.115',hostname:'android-dhcp',expiresAt:9999999999999,clientId:'fixture'}];
test('saved client names override live DHCP hostnames without modifying lease data',()=>{
 const store=new Store(':memory:');
 try{
  setLeases(leases);store.pinStaticLease({mac,ip:leases[0].ip,hostname:'Телефон Ильи'});
  assert.equal(clientsView(store)[0].hostname,'Телефон Ильи');
  store.pinStaticLease({mac,ip:leases[0].ip,hostname:'Living room phone'});
  assert.equal(clientsView(store)[0].hostname,'Living room phone');
  assert.equal(leases[0].hostname,'android-dhcp');
  store.pinStaticLease({mac,ip:leases[0].ip,hostname:''});
  assert.equal(clientsView(store)[0].hostname,'android-dhcp');
 }finally{store.close();}
});
test('saved names work offline and MAC casing does not duplicate a live device',()=>{
 const store=new Store(':memory:');
 try{
  store.pinStaticLease({mac,ip:leases[0].ip,hostname:'TV'});
  assert.equal((setLeases([]),clientsView(store))[0].hostname,'TV');
  setLeases([{...leases[0],mac:mac.toUpperCase()}]);const clients=clientsView(store);
  assert.equal(clients.length,1);assert.equal(clients[0].hostname,'TV');assert.equal(clients[0].staticIp,leases[0].ip);
 }finally{store.close();}
});

test('device routing preserves an existing reserved address and user name',async()=>{
 const {pinDeviceRoute}=await import('../server/route-runtime.js');
 const store=new Store(':memory:');
 try{
  setLeases(leases);
  store.pinStaticLease({mac,ip:'10.20.0.150',hostname:'Телефон Ильи'});
  for(const identifier of [mac,leases[0].ip])pinDeviceRoute(store,{identifier});
  assert.equal(store.staticLease(mac).hostname,'Телефон Ильи');
  assert.equal(store.staticLease(mac).ip,'10.20.0.150');
 }finally{store.close();}
});
test('device routing still reserves an address for a new client',async()=>{
 const {pinDeviceRoute}=await import('../server/route-runtime.js');
 const store=new Store(':memory:');
 try{setLeases(leases);pinDeviceRoute(store,{identifier:mac});assert.equal(store.staticLease(mac).hostname,'android-dhcp');assert.equal(store.staticLease(mac).ip,leases[0].ip);}finally{store.close();}
});
