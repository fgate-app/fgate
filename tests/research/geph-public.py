#!/usr/bin/env python3
"""Bounded public Geph probe; secret/config/logs stay in the private test folder."""
import argparse,json,pathlib,socket,subprocess,time,os,threading,struct
p=argparse.ArgumentParser();p.add_argument('--directory',required=True);p.add_argument('--interrupt-helper');p.add_argument('--tor-bundle');p.add_argument('--speed-bytes',type=int,default=1048576);args=p.parse_args();root=pathlib.Path(args.directory);root.chmod(0o700)
secret=(root/'account-secret').read_text().strip();assert secret;assert 0<args.speed_bytes<=8388608
base=json.loads((root/'fg-geph-base.json').read_text());binary=root/'fg-geph-musl-arm64-latest';binary.chmod(0o700)
def port():
 with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
socks,control=port(),port();config={**base,'credentials':{'secret':secret},'cache':str(root/'cache.sqlite'),'dry_run':False,'allow_lan':False,'allow_direct':False,'passthrough_china':False,'spoof_dns':False,'socks5_listen':f'127.0.0.1:{socks}','http_proxy_listen':None,'pac_listen':None,'control_listen':f'127.0.0.1:{control}'}
config_path=root/'client.json';config_path.write_text(json.dumps(config));config_path.chmod(0o600)
report={'architecture':os.uname().machine,'public_tunnel':False,'tests':[],'no_system_routes_changed':True};proc=None;log=None;monitor_stop=threading.Event();samples=[]
def rpc(method,params=[]):
 with socket.create_connection(('127.0.0.1',control),timeout=2) as s:
  s.settimeout(4);s.sendall((json.dumps({'jsonrpc':'2.0','id':'public-research','method':method,'params':params})+'\n').encode());return json.loads(s.makefile('rb').readline(2000000)).get('result')
def start():
 global proc,log
 log=open(root/'client.log','ab');proc=subprocess.Popen([str(binary),'--config',str(config_path)],stdout=log,stderr=log)
def stop():
 global proc,log
 if proc is not None:
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
  proc=None
 if log:log.close();log=None
def monitor():
 while not monitor_stop.wait(.5):
  if proc is None:continue
  try:
   stat=pathlib.Path(f'/proc/{proc.pid}/stat').read_text().rsplit(')',1)[1].split();cpu=(int(stat[11])+int(stat[12]))/os.sysconf('SC_CLK_TCK')
   status=pathlib.Path(f'/proc/{proc.pid}/status').read_text();rss=int(next(line for line in status.splitlines() if line.startswith('VmRSS:')).split()[1]);samples.append((proc.pid,time.monotonic(),cpu,rss))
  except (OSError,StopIteration):pass
thread=threading.Thread(target=monitor,daemon=True);thread.start()
def wait_ready(budget,label):
 started=time.monotonic();next_update=0
 while time.monotonic()-started<budget:
  if proc.poll() is not None:return {'ready':False,'outcome':'process_exited','seconds':round(time.monotonic()-started,2)}
  try:
   info=rpc('conn_info')
   if isinstance(info,dict) and info.get('state')=='Connected':return {'ready':True,'seconds':round(time.monotonic()-started,2),'sessions':len(info.get('sessions',[])),'protocols':sorted(set(s.get('protocol','unknown') for s in info.get('sessions',[])))}
  except (OSError,ValueError):pass
  if time.monotonic()-started>=next_update:print(json.dumps({'event':label,'elapsed':round(time.monotonic()-started)}),flush=True);next_update+=15
  time.sleep(1)
 return {'ready':False,'outcome':'timeout','seconds':round(time.monotonic()-started,2)}
def curl(url,name,max_time=30,direct=False):
 body=root/(name+'.body');cmd=['curl','--silent','--show-error','--connect-timeout','12','--max-time',str(max_time),'--output',str(body),'--write-out','%{json}']
 cmd+=['--noproxy','*'] if direct else ['--socks5-hostname',f'127.0.0.1:{socks}'];cmd.append(url)
 result=subprocess.run(cmd,capture_output=True,timeout=max_time+5)
 try:stats=json.loads(result.stdout)
 except ValueError:stats={}
 outcome={'test':name,'ok':result.returncode==0 and 200<=stats.get('http_code',0)<400,'curl_code':result.returncode,**{k:stats.get(k) for k in ['http_code','time_total','size_download','speed_download']}}
 if result.returncode:outcome['outcome']='timeout' if result.returncode==28 else 'request_failed'
 return outcome,body
try:
 start();cold=wait_ready(100,'cold_start');report['cold_start']=cold;print(json.dumps({'event':'cold_start_complete',**cold}),flush=True)
 if cold['ready']:
  report['public_tunnel']=True
  for url,name in [('https://example.com/','https_example'),('https://www.gstatic.com/generate_204','https_gstatic'),(f'https://speed.cloudflare.com/__down?bytes={args.speed_bytes}','download_1mib' if args.speed_bytes==1048576 else 'download_4mib')]:
   result,_=curl(url,name);report['tests'].append(result);print(json.dumps(result),flush=True)
  a,proxy_body=curl('https://api.ipify.org?format=json','proxy_exit');b,direct_body=curl('https://api.ipify.org?format=json','baseline_exit',direct=True)
  report['tests']+=[a,b]
  if a['ok'] and b['ok']:
   try:report['exit_differs_from_host_baseline']=json.loads(proxy_body.read_bytes())['ip']!=json.loads(direct_body.read_bytes())['ip']
   except (ValueError,KeyError):pass
  # A small DNS exchange establishes UDP forwarding, not QUIC/large-datagram support.
  udp_result={'test':'udp_dns','ok':False}
  try:
   with socket.create_connection(('127.0.0.1',socks),timeout=3) as c:
    c.settimeout(5);c.sendall(b'\x05\x01\x00');assert c.recv(2)==b'\x05\x00';c.sendall(b'\x05\x03\x00\x01'+b'\0'*6);reply=c.recv(100);assert reply[:4]==b'\x05\x00\x00\x01';relay=(socket.inet_ntoa(reply[4:8]),int.from_bytes(reply[8:10],'big'))
    query=struct.pack('!HHHHHH',0x7241,0x0100,1,0,0,0)+b'\x07example\x03com\x00'+struct.pack('!HH',1,1)
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as u:
     u.settimeout(12);u.sendto(b'\x00\x00\x00\x01\x01\x01\x01\x01\x00\x35'+query,relay);data,_=u.recvfrom(65535)
     offset=10 if data[3]==1 else 22 if data[3]==4 else 7+data[4];payload=data[offset:];header=struct.unpack('!HHHHHH',payload[:12]);udp_result['ok']=header[0]==0x7241 and header[1]&0x8000!=0 and header[3]>0
   time.sleep(3)
   with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as check:
    try:check.bind(relay);udp_result['relay_closed_with_control']=True
    except OSError:udp_result['relay_closed_with_control']=False
  except Exception as e:udp_result['outcome']=type(e).__name__
  report['tests'].append(udp_result);print(json.dumps(udp_result),flush=True)
  if args.interrupt_helper:
   interrupted=subprocess.run(['sudo','-n','python3',args.interrupt_helper,'--pid',str(proc.pid),'--binary',str(binary)],capture_output=True,timeout=20)
   (root/'interrupt.log').write_bytes(interrupted.stdout+interrupted.stderr)
   if interrupted.returncode==0:
    details=json.loads(interrupted.stdout);time.sleep(.5);recovered=wait_ready(60,'socket_interruption');result,_=curl('https://example.com/','https_after_socket_interruption');report['socket_interruption']={**details,**recovered};report['tests'].append(result)
   else:report['socket_interruption']={'ok':False,'outcome':'helper_failed'}
  if args.tor_bundle:
   bundle=pathlib.Path(args.tor_bundle);torport=port();tor_dir=root/'tor-data';tor_dir.mkdir(exist_ok=True);torlog=open(root/'tor.log','ab')
   torconfig=root/'torrc';torconfig.write_text('\n'.join(['ClientOnly 1','RunAsDaemon 0','AvoidDiskWrites 1','SafeLogging 1',f'DataDirectory {tor_dir}',f'SocksPort 127.0.0.1:{torport}',f'Socks5Proxy 127.0.0.1:{socks}','UseBridges 0','ClientUseIPv6 0','DormantCanceledByStartup 1',f'GeoIPFile {bundle}/data/geoip',f'GeoIPv6File {bundle}/data/geoip6'])+'\n');torconfig.chmod(0o600)
   tor=subprocess.Popen([str(bundle/'tor/tor'),'-f',str(torconfig)],env={**os.environ,'LD_LIBRARY_PATH':str(bundle/'tor')},stdout=torlog,stderr=torlog)
   tor_started=time.monotonic();tor_ready=False;next_notice=0
   try:
    while time.monotonic()-tor_started<120 and tor.poll() is None:
     if 'Bootstrapped 100%' in (root/'tor.log').read_text(errors='replace'):tor_ready=True;break
     elapsed=time.monotonic()-tor_started
     if elapsed>=next_notice:print(json.dumps({'event':'tor_inside_geph','elapsed':round(elapsed)}),flush=True);next_notice+=15
     time.sleep(1)
    report['tor_inside_geph']={'ready':tor_ready,'bootstrap_seconds':round(time.monotonic()-tor_started,2),'public_tor_https':False}
    if tor_ready:
     old_socks=socks;socks=torport
     try:result,_=curl('https://example.com/','https_tor_inside_geph',max_time=40);report['tests'].append(result);report['tor_inside_geph']['public_tor_https']=result['ok']
     finally:socks=old_socks
   finally:
    tor.terminate()
    try:tor.wait(timeout=5)
    except subprocess.TimeoutExpired:tor.kill();tor.wait(timeout=5)
    torlog.close()
  stop();start();warm=wait_ready(75,'restart');report['restart']=warm
  if warm['ready']:result,_=curl('https://example.com/','https_after_restart');report['tests'].append(result)
 else:
  # Authentication errors are categorized without exporting credentials or logs.
  text=(root/'client.log').read_text(errors='replace').lower()
  report['failure_evidence']={'authentication_error':any(x in text for x in ['invalidcredential','invalid credential','invalidsecret','invalid secret','authentication failed']),'log_retained_privately':True}
finally:
 stop();monitor_stop.set();thread.join(timeout=2)
 if samples:
  report['peak_sampled_rss_kib']=max(s[3] for s in samples);cpu=0;elapsed=0
  for pid in {s[0] for s in samples}:
   group=[s for s in samples if s[0]==pid];cpu+=group[-1][2]-group[0][2];elapsed+=group[-1][1]-group[0][1]
  report['sampled_cpu_seconds']=round(cpu,3);report['sampled_elapsed_seconds']=round(elapsed,3)
 out=root/'public-results.json';out.write_text(json.dumps(report,indent=2)+'\n');out.chmod(0o600)
 print(json.dumps(report,indent=2),flush=True)
