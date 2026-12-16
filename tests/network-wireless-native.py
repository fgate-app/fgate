#!/usr/bin/env python3
"""Root-only helper regression in private network/mount namespaces, never production Wi-Fi."""
import json,os,pathlib,subprocess,tempfile,time,uuid,shutil,socket,copy
ROOT=pathlib.Path(__file__).resolve().parents[1]
def run(*args,check=True):
 p=subprocess.run(list(map(str,args)),capture_output=True,text=True)
 if check and p.returncode:raise RuntimeError(' '.join(map(str,args))+': '+p.stderr+p.stdout)
 return p.stdout.strip()
def main():
 if os.geteuid()!=0:raise SystemExit('Root is required for the isolated helper fixture.')
 ns='fgwifi-'+uuid.uuid4().hex[:8];client_ns=ns+'-client';fixture=None;folder=pathlib.Path(tempfile.mkdtemp(prefix='fg-wireless-lab-'));child=None
 def ip(*args):return run('ip','-n',ns,*args)
 def command(*args):return run('ip','netns','exec',ns,*args)
 def rpc(action,config=None,**options):
  with socket.socket(socket.AF_UNIX) as s:
   s.settimeout(35);s.connect(str(folder/'run/network.sock'));s.sendall(json.dumps({'action':action,**({'config':config} if config is not None else {}),**options}).encode());s.shutdown(socket.SHUT_WR);data=b''
   while part:=s.recv(65536):data+=part
  return json.loads(data)
 def launch():
  nonlocal child
  script='''set -eu
mount -t sysfs sysfs /sys
mount --bind "$1/run" /run/freedomgate
mount --bind "$1/updates" /opt/freedomgate/module-updates
export FREEDOMGATE_RUN_DIR=/run/freedomgate
export FREEDOMGATE_STATE_DIR="$1/state"
export FREEDOMGATE_NETWORK_STATE_DIR="$1/network-state"
export PATH="$1/bin:$PATH"
exec /opt/freedomgate/runtime/node/bin/node "$2/scripts/freedomgate-network-helper.mjs"
'''
  log=(folder/'helper.log').open('a');child=subprocess.Popen(['ip','netns','exec',ns,'unshare','--mount','--propagation','private','sh','-c',script,'sh',str(folder),str(ROOT)],stdout=log,stderr=log);log.close()
  for _ in range(100):
   if child.poll() is not None:raise RuntimeError((folder/'helper.log').read_text())
   if (folder/'run/network.sock').exists():
    try:
     if rpc('status')['ok']:return
    except (OSError,ValueError):pass
   time.sleep(.1)
  raise RuntimeError('Isolated helper startup timed out')
 def stop():
  nonlocal child
  if child:child.terminate();child.wait(timeout=12);child=None
 try:
  for d in ['run','state','updates','network-state','bin']:(folder/d).mkdir()
  dnsmasq=shutil.which('dnsmasq');assert dnsmasq
  (folder/'bin/dnsmasq').write_text('#!/bin/sh\nif [ "$1" != --test ] && [ -f "'+str(folder/'fail-once')+'" ];then rm "'+str(folder/'fail-once')+'";exit 1;fi\nexec '+dnsmasq+' "$@"\n');(folder/'bin/dnsmasq').chmod(0o755)
  run('ip','netns','add',ns);ip('link','set','lo','up')
  ip('link','add','wan0','type','dummy');ip('link','set','wan0','up')
  run('ip','netns','add',client_ns);run('ip','-n',client_ns,'link','set','lo','up');ip('link','add','lan0','type','veth','peer','name','client0');ip('link','set','client0','netns',client_ns);ip('link','set','lan0','up');run('ip','-n',client_ns,'link','set','client0','up');run('ip','-n',client_ns,'route','add','255.255.255.255/32','dev','client0')
  ip('addr','add','192.0.2.2/24','dev','wan0');command('ip','tuntap','add','Meta','mode','tun');ip('addr','add','100.64.0.1/30','dev','Meta');ip('link','set','Meta','up')
  launch()
  config={'uplink':{'interface':'wan0'},'client':{'type':'ap','enabled':False,'interface':'absent-wifi','ssid':'Preserved SSID','password':'preserved password','subnet':'10.20.0.1/24'},'dhcp':{'start':'10.20.0.100','end':'10.20.0.200'},'wired':{'enabled':True,'interface':'lan0','subnet':'10.30.0.1/24','dhcp':{'start':'10.30.0.100','end':'10.30.0.200'}},'transit':{'enabled':True,'mode':'auto','interface':'wan0','returnGateway':'192.0.2.1','routeId':'builtin-auto'}}
  result=rpc('apply',config);assert result.get('ok'),result
  status=rpc('status');assert status['dnsmasq'] and not status['hostapd'];assert status['transit']['enabled'];assert status['applied']['clientType']=='ethernet';assert '10.30.0.1' in ip('-4','addr','show','dev','lan0')
  pid=(folder/'run/dnsmasq.pid').read_text();assert rpc('apply',config).get('unchanged');assert (folder/'run/dnsmasq.pid').read_text()==pid
  off=copy.deepcopy(config);off['wired']['enabled']=False
  assert rpc('apply',off)['ok'];status=rpc('status');assert not status['dnsmasq'] and not status['hostapd'];assert status['applied']['networks']==[];assert status['transit']['enabled'];assert '10.30.0.1' not in ip('-4','addr','show','dev','lan0');assert 'drop' in command('nft','list','chain','inet','freedomgate_transit','guard');assert rpc('apply',off).get('unchanged')
  (folder/'fail-once').touch();failed=rpc('apply',config);assert not failed.get('ok');status=rpc('status');assert status['applied']['networks']==[] and not status['dnsmasq'] and status['transit']['enabled']
  assert rpc('apply',config)['ok'];assert rpc('status')['dnsmasq']
  # A helper-only restart must restore the last applied LAN, without web apply.
  stop();launch()
  for _ in range(100):
   if rpc('status').get('dnsmasq'):break
   time.sleep(.1)
  assert rpc('status')['dnsmasq'];assert '10.30.0.1' in ip('-4','addr','show','dev','lan0')
  # A real client obtains an address after helper recovery, then uses TCP and DNS.
  fixture_code=r"""import socket,threading,struct,http.server
class H(http.server.BaseHTTPRequestHandler):
 def do_GET(self):self.send_response(200);self.end_headers();self.wfile.write(b'fixture')
 def log_message(self,*a):pass
def dns():
 s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.bind(('0.0.0.0',53053))
 while True:
  q,a=s.recvfrom(4096);end=12
  while q[end]:end+=q[end]+1
  end+=5;s.sendto(q[:2]+b'\x81\x80'+q[4:6]+b'\x00\x01\x00\x00\x00\x00'+q[12:end]+b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04'+socket.inet_aton('203.0.113.10'),a)
threading.Thread(target=dns,daemon=True).start();http.server.HTTPServer(('0.0.0.0',18080),H).serve_forever()
"""
  fixture=subprocess.Popen(['ip','netns','exec',ns,'python3','-c',fixture_code],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  dhcp_code=r"""import socket,struct,json,subprocess,random
mac=bytes.fromhex(json.loads(subprocess.check_output(['ip','-j','link','show','dev','client0']))[0]['address'].replace(':',''));xid=random.randrange(1,2**32)
s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.setsockopt(socket.SOL_SOCKET,socket.SO_BROADCAST,1);s.setsockopt(socket.SOL_SOCKET,socket.SO_BINDTODEVICE,b'client0\0');s.bind(('',68));s.settimeout(5)
base=struct.pack('!BBBBIHH4s4s4s4s16s64s128s',1,1,6,0,xid,0,32768,b'\0'*4,b'\0'*4,b'\0'*4,b'\0'*4,mac+b'\0'*10,b'\0'*64,b'\0'*128)+b'\x63\x82\x53\x63'
def exchange(options):
 s.sendto(base+options+b'\xff',('255.255.255.255',67))
 while True:
  answer=s.recv(4096)
  if answer[0]==2 and answer[4:8]==struct.pack('!I',xid):return answer
answer=exchange(b'\x35\x01\x01');address=answer[16:20];server=answer[20:24];assert socket.inet_ntoa(address).startswith('10.30.0.')
exchange(b'\x35\x01\x03\x32\x04'+address+b'\x36\x04'+server);print(socket.inet_ntoa(address))
"""
  run('ip','-n',client_ns,'addr','replace','10.30.0.24/24','dev','client0')
  address=run('ip','netns','exec',client_ns,'python3','-c',dhcp_code);run('ip','-n',client_ns,'addr','replace',address+'/24','dev','client0')
  assert run('ip','netns','exec',client_ns,'curl','--noproxy','*','--max-time','5','-sS','http://10.30.0.1:18080/')=='fixture'
  dns_code=r"import socket;s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.settimeout(3);s.sendto(b'\x12\x34\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x07fixture\x04test\x00\x00\x01\x00\x01',('10.30.0.1',53));assert s.recv(4096)[-4:]==socket.inet_aton('203.0.113.10')"
  run('ip','netns','exec',client_ns,'python3','-c',dns_code)

  assert rpc('stop')['ok'];assert rpc('status')['manuallyStopped'];stop();launch()
  assert rpc('apply',config,automatic=True)['manuallyStopped'];assert not rpc('status')['dnsmasq']
  assert rpc('apply',config)['ok'];assert not rpc('status')['manuallyStopped']
  assert rpc('apply',off)['ok'];stop();launch();assert rpc('apply',off)['ok'];assert not rpc('status')['dnsmasq']
  # A DHCP address may arrive after the helper socket is already available.
  stop();ip('addr','del','192.0.2.2/24','dev','wan0');launch()
  assert rpc('status')['ok'];assert rpc('status')['recovery']['state'] in ['idle','waiting','recovering']
  ip('addr','add','192.0.2.2/24','dev','wan0')
  for _ in range(150):
   status=rpc('status')
   if status['recovery']['state']=='ready':break
   time.sleep(.1)
  assert status['recovery']['state']=='ready';assert status['transit']['enabled']
  off['transit']['enabled']=False;assert rpc('apply',off)['ok'];assert not rpc('status')['transit']['enabled']
  assert rpc('stop',temporary=True,forget=True)['ok'];stop();launch()
  assert rpc('status')['applied'] is None;assert not rpc('status')['dnsmasq'];assert not rpc('status')['transit']['enabled']
  print(json.dumps({'isolatedHelper':True,'wirelessOffWithoutAdapter':True,'wiredDhcpPreserved':True,'repeatApplyPreservesPid':True,'allOwnNetworksOff':True,'noWildcardDnsmasq':True,'transitPreserved':True,'failedApplyRollback':True,'helperRestart':True,'clientDhcpTcpDnsAfterRestart':True,'manualStopPreserved':True,'lateAddressRecovered':True,'resetStateNotResurrected':True,'productionInterfacesUntouched':True}))
 finally:
  stop();
  if fixture:fixture.terminate();fixture.wait(timeout=5)
  run('ip','netns','del',client_ns,check=False);run('ip','netns','del',ns,check=False);shutil.rmtree(folder,ignore_errors=True)
if __name__=='__main__':main()
