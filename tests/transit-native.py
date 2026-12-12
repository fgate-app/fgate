#!/usr/bin/env python3
"""Root-only isolated network test; all interfaces/routes/firewalls stay in netns."""
import json,os,pathlib,subprocess,tempfile,time,uuid,shutil
ROOT=pathlib.Path(__file__).resolve().parents[1]
def run(*args,check=True):
 result=subprocess.run(list(map(str,args)),capture_output=True,text=True)
 if check and result.returncode:raise RuntimeError(' '.join(map(str,args))+': '+result.stderr+result.stdout)
 return result.stdout.strip()
def main():
 if os.geteuid()!=0:raise SystemExit('Root is required for the isolated namespace fixture.')
 dns_mode=os.environ.get('FG_TRANSIT_DNS_MODE','fake-ip');expected_dns='203.0.113.10' if dns_mode=='redir-host' else None
 single=os.environ.get('FG_TRANSIT_SINGLE_INTERFACE')=='1';tag=uuid.uuid4().hex[:6];ns={key:'fgtr-'+tag+'-'+key for key in ['fg','r','a','b','own','srv']};jobs=[];folder=pathlib.Path(tempfile.mkdtemp(prefix='fg-transit-lab-'))
 def ip(key,*args):return run('ip','-n',ns[key],*args)
 def command(key,*args,check=True):return run('ip','netns','exec',ns[key],*args,check=check)
 def spawn(key,*args):
  log=open(folder/(key+'-'+str(len(jobs))+'.log'),'w');p=subprocess.Popen(['ip','netns','exec',ns[key],*map(str,args)],stdout=log,stderr=log);jobs.append(p);return p
 def link(a,ai,addr,b,bi,baddr):
  x='ft'+uuid.uuid4().hex[:8];y=x+'p';run('ip','link','add',x,'type','veth','peer','name',y);run('ip','link','set',x,'netns',ns[a]);run('ip','link','set',y,'netns',ns[b]);ip(a,'link','set',x,'name',ai);ip(b,'link','set',y,'name',bi)
  for key,iface,address in [(a,ai,addr),(b,bi,baddr)]:
   ip(key,'link','set',iface,'up')
   if address:ip(key,'addr','add',address,'dev',iface)
 try:
  for name in ns.values():run('ip','netns','add',name);run('ip','-n',name,'link','set','lo','up')
  ip('r','link','add','br0','type','bridge');ip('r','link','set','br0','up');ip('r','addr','add','192.168.77.1/24','dev','br0')
  ip('r','addr','add','192.168.88.1/24','dev','br0')
  for key,addr in [('fg','.2'),('a','.24'),('b','.25')]:
   link('r','to-'+key,None,key,'lan0',('192.168.88' if key=='b' else '192.168.77')+addr+'/24');ip('r','link','set','to-'+key,'master','br0')
  link('r' if single else 'fg','out0','10.99.0.1/24','srv','in0','10.99.0.2/24');ip('srv','addr','add','203.0.113.10/32','dev','lo')
  link('fg','ap0','10.20.0.1/24','own','lan0','10.20.0.24/24')
  for key in ['a','b']:ip(key,'route','add','default','via','192.168.88.1' if key=='b' else '192.168.77.1')
  if single:
   ip('r','route','add','default','via','10.99.0.2');ip('r','route','add','default','via','192.168.77.2','table','100')
   for source in ['192.168.77.24','192.168.88.25']:ip('r','rule','add','priority','100','from',source,'lookup','100')
   ip('srv','route','add','192.168.77.0/24','via','10.99.0.1')
  else:ip('r','route','add','default','via','192.168.77.2')
  command('r','sysctl','-qw','net.ipv4.ip_forward=1')
  ip('fg','route','add','default','via','192.168.77.1' if single else '10.99.0.2');ip('own','route','add','default','via','10.20.0.1')
  ip('fg','rule','add','priority','8970','lookup','100')
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime',check=False)
  assert any(row.get('priority')==8970 and str(row.get('table'))=='100' for row in json.loads(ip('fg','-j','rule','show')))
  assert 'freedomgate_transit' not in command('fg','nft','list','tables')
  ip('fg','rule','del','priority','8970','lookup','100')
  # Return packets must use the explicit router even though clients share the LAN.
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime')
  fixture=json.loads(pathlib.Path(os.environ['FG_TRANSIT_FIXTURE']).read_text());config=folder/'mihomo.yaml';config.write_text(fixture['yaml']);(folder/'own.nft').write_text(fixture['nft']);command('fg','nft','-f',folder/'own.nft')
  spawn('srv','python3',ROOT/'tests/transit-native-server.py')
  binary=os.environ.get('FG_TRANSIT_MIHOMO','/opt/freedomgate/modules/mihomo/current/mihomo')
  command('fg',binary,'-t','-f',config)
  engine=spawn('fg',binary,'-d',folder/'mihomo','-f',config)
  for attempt in range(50):
   if 'Meta' in ip('fg','-j','link','show'):break
   if engine.poll() is not None:raise AssertionError('Mihomo exited: '+''.join(p.read_text() for p in folder.glob('fg-*.log')))
   time.sleep(.1)
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime')
  assert command('a','curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/')=='fixture'
  denied=command('b','curl','--noproxy','*','--max-time','2','-sS','http://203.0.113.10:8000/',check=False);assert denied!='fixture','Device reject fell through to Direct'
  udp="import socket;s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.settimeout(4);s.sendto(b'udp-fixture',('203.0.113.10',9999));assert s.recv(64)==b'udp-fixture';print('UDP passed')"
  command('a','python3','-c',udp)
  # The resolver's real DNS transport stays inside the isolated network.
  dns="import socket,struct;s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.settimeout(4);q=b'\\x12\\x34\\x01\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00'+b'\\x07fixture\\x04test\\x00\\x00\\x01\\x00\\x01';s.sendto(q,('8.8.8.8',53));a=s.recv(4096);print(socket.inet_ntoa(a[-4:]))"
  fake=command('a','python3','-c',dns);assert fake==expected_dns if expected_dns else fake.startswith('198.18.'),fake
  assert command('a','curl','--noproxy','*','--max-time','5','-sS','--resolve','fixture.test:8000:'+fake,'http://fixture.test:8000/')=='fixture'
  # Change the rejected device rule via the engine API, then observe both source IPs.
  next_yaml=fixture['yaml'].replace('SRC-IP-CIDR,192.168.88.25/32,REJECT','SRC-IP-CIDR,192.168.88.25/32,DIRECT');config.write_text(next_yaml)
  reload_result=command('fg','curl','--fail','-sS','-X','PUT','-H','Authorization: Bearer isolated-test','-H','Content-Type: application/json','-d',json.dumps({'payload':next_yaml}),'http://127.0.0.1:19090/configs?force=true')
  assert reload_result in ['', '{}'],reload_result
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime')
  clients=[spawn(key,'curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/') for key in ['a','b']];time.sleep(.15)
  connections=json.loads(command('fg','curl','-sS','-H','Authorization: Bearer isolated-test','http://127.0.0.1:19090/connections'));sources={row['metadata']['sourceIP'] for row in connections['connections']};assert {'192.168.77.24','192.168.88.25'}<=sources,sources
  for job in clients:assert job.wait(timeout=6)==0
  command('b','python3','-c',udp)
  assert (lambda address:address==expected_dns if expected_dns else address.startswith('198.18.'))(command('b','python3','-c',dns))
  assert command('b','curl','--noproxy','*','--max-time','5','-sS','--resolve','fixture.test:8000:'+fake,'http://fixture.test:8000/')=='fixture'
  reply=json.loads(ip('fg','-j','route','get','192.168.77.24','mark',str(0x46470101)))[0];assert reply['gateway']=='192.168.77.1',reply
  spawn('fg','python3','-m','http.server','8081','--bind','192.168.77.2','--directory',folder);time.sleep(.2)
  command('fg','nft','flush','set','inet','freedomgate_transit','clients')
  for client in ['a','b']:assert command(client,'curl','-sS','--max-time','3','-o','/dev/null','-w','%{http_code}','http://192.168.77.2:8081/')=='200'
  # Separate dnsmasq owns only ap0; no DHCP socket is created for transit LAN.
  dhcp=fixture['dnsmasq'].replace('/run/freedomgate/',str(folder)+'/');(folder/'dnsmasq.conf').write_text(dhcp);daemon=spawn('fg','dnsmasq','--no-daemon','-C',folder/'dnsmasq.conf');time.sleep(.2);assert daemon.poll() is None
  dhcp_probe="import socket,struct;mac=b'\\x02\\x11\\x22\\x33\\x44\\x55';q=struct.pack('!BBBBIHH4s4s4s4s16s64s128s',1,1,6,0,123456,0,32768,b'\\0'*4,b'\\0'*4,b'\\0'*4,b'\\0'*4,mac+b'\\0'*10,b'\\0'*64,b'\\0'*128)+b'\\x63\\x82\\x53\\x63\\x35\\x01\\x01\\xff';s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.setsockopt(socket.SOL_SOCKET,socket.SO_BROADCAST,1);s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('0.0.0.0',68));s.settimeout(4);s.sendto(q,('255.255.255.255',67));a=s.recv(2048);assert a[0]==2 and a[4:8]==struct.pack('!I',123456);print(socket.inet_ntoa(a[16:20]))"
  offered=command('own','python3','-c',dhcp_probe);assert offered.startswith('10.20.0.'),offered
  own_dns=dns.replace("('8.8.8.8',53)","('10.20.0.1',53)");assert (lambda address:address==expected_dns if expected_dns else address.startswith('198.18.'))(command('own','python3','-c',own_dns))
  # Address/DHCP ownership survives a repeated transit apply unchanged.
  def learned():
   value=json.loads(command('fg','nft','-j','list','set','inet','freedomgate_transit','clients'));rows=next(row['set'] for row in value['nftables'] if 'set' in row)['elem'];return {row if isinstance(row,str) else row['elem']['val'] for row in rows}
  known=learned();assert {'192.168.77.24','192.168.88.25'}<=known,known;assert not {'203.0.113.10','10.99.0.2'}&known,known
  before=ip('fg','-j','addr','show','dev','ap0');command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime');assert ip('fg','-j','addr','show','dev','ap0')==before;assert daemon.poll() is None;assert known<=learned()
  assert command('fg','curl','--noproxy','*','--max-time','2','-sS','http://203.0.113.10:8000/',check=False)!='fixture','Host flow was incorrectly treated as transit'
  assert command('fg','curl','--socks5-hostname','127.0.0.1:7890','--max-time','2','-sS','http://203.0.113.10:8000/',check=False)!='fixture','SOCKS flow was incorrectly treated as transit'
  command('own','python3','-c',udp)
  assert command('own','curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/')=='fixture'
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime','rollback')
  assert command('a','curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/')=='fixture'
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime','persistent-suspend')
  assert command('a','curl','--noproxy','*','--max-time','2','-sS','http://203.0.113.10:8000/',check=False)!='fixture'
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime','recover-only')
  assert command('a','curl','--noproxy','*','--max-time','2','-sS','http://203.0.113.10:8000/',check=False)!='fixture'
  assert command('own','curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/')=='fixture'
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime')
  assert command('a','curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/')=='fixture'
  # Suspension and TUN loss must not leak via the otherwise working out0 path.
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime','suspend')
  assert command('a','curl','--noproxy','*','--max-time','2','-sS','http://203.0.113.10:8000/',check=False)!='fixture'
  assert command('fg','curl','--interface','lan0' if single else 'out0','--noproxy','*','--max-time','3','-sS','http://203.0.113.10:8000/')=='fixture'
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime');engine.terminate();engine.wait(timeout=5)
  assert command('a','curl','--noproxy','*','--max-time','2','-sS','http://203.0.113.10:8000/',check=False)!='fixture'
  assert daemon.poll() is None
  engine=spawn('fg',binary,'-d',folder/'mihomo','-f',config);time.sleep(.6)
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime')
  assert command('a','curl','--noproxy','*','--max-time','5','-sS','http://203.0.113.10:8000/')=='fixture'
  command('fg','node',ROOT/'tests/transit-native-manager.mjs',folder/'runtime','disable')
  assert 'freedomgate_transit' not in command('fg','nft','list','tables');assert 'freedomgate_nat' in command('fg','nft','list','tables')
  print(json.dumps({'mode':os.environ.get('FG_TRANSIT_MODE','manual'),'single_interface':single,'client_subnets':2,'learned_clients_retained':'passed','host_and_socks_excluded':'passed','tcp':'passed','udp':'passed','dns_mode':dns_mode,'active_unused_gateway':os.environ.get('FG_TRANSIT_ACTIVE_GATEWAY'),'dns':'passed','device_rules':'passed','source_ips':'passed','return_next_hop':'passed','dhcp_coexistence':'passed','own_network_tcp':'passed','rollback_and_restart':'passed','foreign_route_conflict':'preserved','suspend_and_tun_loss':'closed','persistent_pause_and_recovery':'passed','host_network_changes':False}),flush=True)
 except Exception:
  for log in folder.glob('*.log'):print(log.name,log.read_text()[-5000:],flush=True)
  raise
 finally:
  for p in jobs:p.terminate()
  for p in jobs:
   try:p.wait(timeout=5)
   except subprocess.TimeoutExpired:p.kill();p.wait()
  for name in reversed(list(ns.values())):run('ip','netns','del',name,check=False)
  shutil.rmtree(folder,ignore_errors=True)
if __name__=='__main__':main()
