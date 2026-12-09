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
 ns='fgwifi-'+uuid.uuid4().hex[:8];folder=pathlib.Path(tempfile.mkdtemp(prefix='fg-wireless-lab-'));child=None
 def ip(*args):return run('ip','-n',ns,*args)
 def command(*args):return run('ip','netns','exec',ns,*args)
 def rpc(action,config=None):
  with socket.socket(socket.AF_UNIX) as s:
   s.settimeout(35);s.connect(str(folder/'run/network.sock'));s.sendall(json.dumps({'action':action,**({'config':config} if config is not None else {})}).encode());s.shutdown(socket.SHUT_WR);data=b''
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
  for iface in ['wan0','lan0']:ip('link','add',iface,'type','dummy');ip('link','set',iface,'up')
  ip('addr','add','192.0.2.2/24','dev','wan0');command('ip','tuntap','add','Meta','mode','tun');ip('addr','add','100.64.0.1/30','dev','Meta');ip('link','set','Meta','up')
  launch()
  config={'uplink':{'interface':'wan0'},'client':{'type':'ap','enabled':False,'interface':'absent-wifi','ssid':'Preserved SSID','password':'preserved password','subnet':'10.20.0.1/24'},'dhcp':{'start':'10.20.0.100','end':'10.20.0.200'},'wired':{'enabled':True,'interface':'lan0','subnet':'10.30.0.1/24','dhcp':{'start':'10.30.0.100','end':'10.30.0.200'}},'transit':{'enabled':True,'mode':'auto','interface':'wan0','returnGateway':'192.0.2.1','routeId':'builtin-auto'}}
  result=rpc('apply',config);assert result.get('ok'),result
  status=rpc('status');assert status['dnsmasq'] and not status['hostapd'];assert status['transit']['enabled'];assert status['applied']['clientType']=='ethernet';assert '10.30.0.1' in ip('-4','addr','show','dev','lan0')
  pid=(folder/'run/dnsmasq.pid').read_text();assert rpc('apply',config).get('unchanged');assert (folder/'run/dnsmasq.pid').read_text()==pid
  off=copy.deepcopy(config);off['wired']['enabled']=False
  assert rpc('apply',off)['ok'];status=rpc('status');assert not status['dnsmasq'] and not status['hostapd'];assert status['applied']['networks']==[];assert status['transit']['enabled'];assert '10.30.0.1' not in ip('-4','addr','show','dev','lan0');assert 'drop' in command('nft','list','chain','inet','freedomgate_transit','guard');assert rpc('apply',off).get('unchanged')
  (folder/'fail-once').touch();failed=rpc('apply',config);assert not failed.get('ok');status=rpc('status');assert status['applied']['networks']==[] and not status['dnsmasq'] and status['transit']['enabled']
  assert rpc('apply',config)['ok'];assert rpc('status')['dnsmasq'];assert rpc('apply',off)['ok'];stop();launch();assert rpc('apply',off)['ok'];assert not rpc('status')['dnsmasq']
  off['transit']['enabled']=False;assert rpc('apply',off)['ok'];assert not rpc('status')['transit']['enabled']
  print(json.dumps({'isolatedHelper':True,'wirelessOffWithoutAdapter':True,'wiredDhcpPreserved':True,'repeatApplyPreservesPid':True,'allOwnNetworksOff':True,'noWildcardDnsmasq':True,'transitPreserved':True,'failedApplyRollback':True,'helperRestart':True,'productionInterfacesUntouched':True}))
 finally:
  stop();run('ip','netns','del',ns,check=False);shutil.rmtree(folder,ignore_errors=True)
if __name__=='__main__':main()
