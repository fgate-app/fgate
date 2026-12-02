"""FG-50.1 owned Psiphon server only: NOT proof of public Psiphon infrastructure.
Linux private namespace, no public route, opaque credentials never exported.
"""
import argparse,base64,hashlib,http.server,json,os,pathlib,pwd,secrets,signal,socket,ssl,struct,subprocess,tempfile,threading,time
from native_proxy_fixture import run,exact
from research_connect_proxy import ResearchConnectProxy
p=argparse.ArgumentParser();p.add_argument('--client',required=True);p.add_argument('--server',required=True);p.add_argument('--mihomo',required=True);p.add_argument('--node',default='node');p.add_argument('--user',default='freedomgate');p.add_argument('--soak-seconds',type=int,default=180);a=p.parse_args()
host_namespace=os.environ.get('FG_RESEARCH_HOST_NETNS',str(pathlib.Path('/proc/1/ns/net').readlink()))
assert str(pathlib.Path('/proc/self/ns/net').readlink())!=host_namespace,'Use a private network namespace'
assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
run('ip','address','add','203.0.113.10/32','dev','lo');uid=pwd.getpwnam(a.user)
host_mount_namespace=os.environ.get('FG_RESEARCH_HOST_MNTNS')
assert host_mount_namespace and str(pathlib.Path('/proc/self/ns/mnt').readlink())!=host_mount_namespace,'A separate mount namespace is required'
run('mount','--make-rprivate','/')
# Bind a fixture resolver only inside the explicitly verified private mount namespace.
resolver_fd,resolver_path=tempfile.mkstemp(prefix='fg-owned-resolv-')
os.write(resolver_fd,b'nameserver 203.0.113.10\noptions timeout:1 attempts:1\n');os.fchmod(resolver_fd,0o644);os.close(resolver_fd)
run('mount','--bind',resolver_path,'/etc/resolv.conf')
# Only trusted setup is privileged; downloaded binaries run after the UID drop.
prebound_dns=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);prebound_dns.bind(('203.0.113.10',53))
assert __import__('ctypes').CDLL(None).prctl(38,1,0,0,0)==0,'Cannot set no-new-privileges'
os.setgroups([]);os.setgid(uid.pw_gid);os.setuid(uid.pw_uid)
assert 'nameserver 203.0.113.10' in pathlib.Path('/etc/resolv.conf').read_text(),'Fixture resolver mount missing'
assert os.getuid()==uid.pw_uid and os.getuid()!=0,'Research binaries must never run as root'
children=[];rows=[];notices={};client_events=[];hits=0;udp_hits=0;dns_hits=0;failure=None;server=client=policy=None
class Cancelled(Exception):pass
def cancel(sig,frame):raise Cancelled()
signal.signal(signal.SIGTERM,cancel)
def group_members(pid):
 values=[]
 for path in pathlib.Path('/proc').glob('[0-9]*/stat'):
  try:
   parts=path.read_text().split()
   if int(parts[4])==pid and parts[2]!='Z':values.append((int(parts[0]),parts))
  except (OSError,ValueError):pass
 return values
def group_resource(child):
 members=group_members(child.pid);cpu=sum((int(s[13])+int(s[14]))/os.sysconf('SC_CLK_TCK') for _,s in members);rss=0
 for pid,_ in members:
  try:rss+=int(next(x for x in pathlib.Path('/proc/'+str(pid)+'/status').read_text().splitlines() if x.startswith('VmRSS:')).split()[1])
  except (OSError,StopIteration):pass
 return {'cpuSeconds':cpu,'rssKiB':rss,'processes':len(members)}
def stop(child):
 if not child:return
 try:os.killpg(child.pid,signal.SIGTERM)
 except ProcessLookupError:pass
 try:child.wait(4)
 except subprocess.TimeoutExpired:
  try:os.killpg(child.pid,signal.SIGKILL)
  except ProcessLookupError:pass
  child.wait()
 if group_members(child.pid):
  try:os.killpg(child.pid,signal.SIGKILL)
  except ProcessLookupError:pass
with tempfile.TemporaryDirectory(prefix='fg-psiphon-owned-') as directory:
 root=pathlib.Path(directory);os.chown(root,uid.pw_uid,uid.pw_gid);os.umask(0o077)
 run(a.server,'-ipaddress','127.0.0.1','-protocol','OSSH:18443','generate',cwd=root)
 config=json.loads((root/'psiphond.config').read_text());config.update({'AllowBogons':True,'DNSResolverIPAddress':'203.0.113.10','LogFilename':str(root/'server.log'),'LogFileCreateMode':384,'LoadMonitorPeriodSeconds':30,'LogLevel':'info'});(root/'psiphond.config').write_text(json.dumps(config))
 rules=json.loads((root/'psiphond-traffic-rules.config').read_text());rules['DefaultRules']['AllowTCPPorts']=[18481,18555,15353];rules['DefaultRules']['AllowUDPPorts']=[];(root/'psiphond-traffic-rules.config').write_text(json.dumps(rules))
 entry=(root/'server-entry.dat').read_text().strip();password=secrets.token_urlsafe(24)
 run('openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout',str(root/'tls.key'),'-out',str(root/'tls.crt'),'-days','1','-subj','/CN=owned.fixture.test','-addext','subjectAltName=DNS:owned.fixture.test')
 def private_files():
  for path in root.rglob('*'):
   os.chown(path,uid.pw_uid,uid.pw_gid)
   if path.is_file():path.chmod(0o600)
 def make_config(mode='direct',bad_bootstrap=False):
  data_root=root/('bad-state' if bad_bootstrap else 'state');data_root.mkdir(exist_ok=True);os.chown(data_root,uid.pw_uid,uid.pw_gid)
  value={'directory':str(data_root),'serverEntry':entry,**({'upstreamProxyUrl':'http://127.0.0.1:18089'} if mode=='upstream' else {})};cfg=json.loads(run(a.node,'tests/psiphon-native-config.mjs',input=json.dumps(value).encode()))
  if bad_bootstrap:
   cfg.pop('TargetServerEntry');cfg.update({'DisableRemoteServerListFetcher':False,'RemoteServerListUrl':'http://127.0.0.1:18582/list','RemoteServerListSignaturePublicKey':bootstrap_key,'FetchRemoteServerListRetryPeriodMilliseconds':250})
  (root/'client.json').write_text(json.dumps(cfg));private_files()
 def make_policy(inner=False):
  (root/'policy.yaml').write_bytes(run(a.node,'tests/psiphon-native-config.mjs',input=json.dumps({'kind':'policy','inner':inner,'password':password}).encode()));private_files()
 def notice_reader(pipe,event):
  for line in pipe:
   try:
    value=json.loads(line);kind=value.get('noticeType');
    if kind:notices[kind]=notices.get(kind,0)+1
    if kind=='Tunnels' and value.get('data',{}).get('count')==1 and 'tunnelReadySeconds' not in event:event['tunnelReadySeconds']=round(time.monotonic()-event['startedAt'],6)
   except (ValueError,AttributeError):pass
 def launch(name,args,notice=False):
  launched_at=time.monotonic();child=subprocess.Popen(args,cwd=root,start_new_session=True,stdout=log,stderr=subprocess.PIPE if notice else log);children.append(child)
  if notice:
   current=json.loads((root/'client.json').read_text());event={'attempt':len(client_events)+1,'startedAt':launched_at,'emptyStateAtLaunch':not any(p.is_file() for p in pathlib.Path(current['DataRootDirectory']).rglob('*')),'upstreamConfigured':bool(current.get('UpstreamProxyURL')),'targetEntryProvided':bool(current.get('TargetServerEntry'))};client_events.append(event);threading.Thread(target=notice_reader,args=(child.stderr,event),daemon=True).start()
  time.sleep(.15);assert child.poll() is None,name+' exited';return child
 def start_server():return launch('server',[a.server,'run'])
 def start_client():return launch('client',[a.client,'-config',str(root/'client.json')],True)
 def start_policy():return launch('policy',[a.mihomo,'-d',str(root),'-f',str(root/'policy.yaml')])
 def connect(port=18080,host='203.0.113.10',target=18481):
  s=socket.create_connection(('127.0.0.1',port),timeout=3);s.sendall(b'\x05\x01\x00');assert exact(s,2)==b'\x05\x00';addr=b'\x01'+socket.inet_aton(host) if host[0].isdigit() else b'\x03'+bytes([len(host)])+host.encode();s.sendall(b'\x05\x01\x00'+addr+struct.pack('!H',target));head=exact(s,4);assert head[1]==0;exact(s,{1:4,4:16}.get(head[3],0));exact(s,2);return s
 def https(port=18080,host='203.0.113.10'):
  s=connect(port,host)
  with ssl.create_default_context(cafile=str(root/'tls.crt')).wrap_socket(s,server_hostname='owned.fixture.test') as secured:
   secured.sendall(b'GET / HTTP/1.1\r\nHost: owned.fixture.test\r\nConnection: close\r\n\r\n');data=b''
   while True:
    b=secured.recv(65535)
    if not b:break
    data+=b
   assert b'200 OK' in data and b'FreedomGate owned Psiphon fixture' in data
 def check(name,fn,expected=True):
  before=hits;began=time.monotonic();error=None
  try:fn();ok=True
  except (OSError,AssertionError) as e:ok=False;error=type(e).__name__
  row={'phase':name,'ok':ok,'expected':expected,'expectedOutcome':ok==expected,'seconds':round(time.monotonic()-began,6),'originRequests':hits-before,'errorType':error};rows.append(row);print(json.dumps(row),file=__import__('sys').stderr,flush=True)
  if not expected:assert not ok and hits==before,name+' bypassed its selected path'
  return ok
 def recover(name,port=18080):
  started=time.monotonic();attempt=0;ok=False
  while time.monotonic()-started<30:
   attempt+=1
   if check(name+' attempt '+str(attempt),lambda:https(port)):ok=True;break
   time.sleep(.2)
  if ok and client_events and 'verifiedHttpsSeconds' not in client_events[-1]:client_events[-1]['verifiedHttpsSeconds']=round(time.monotonic()-client_events[-1]['startedAt'],6)
  rows.append({'phase':name,'ok':ok,'tries':attempt,'seconds':round(time.monotonic()-started,6)});assert ok,name+' failed'
 class Site(http.server.BaseHTTPRequestHandler):
  def do_GET(self):
   global hits
   hits+=1;body=b'FreedomGate owned Psiphon fixture\n';self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
  def log_message(self,*args):pass
 class BadList(http.server.BaseHTTPRequestHandler):
  count=0
  def do_GET(self):
   BadList.count+=1;body=b'invalid unauthenticated server list';self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
  def log_message(self,*args):pass
 site=http.server.ThreadingHTTPServer(('203.0.113.10',18481),Site);tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(root/'tls.crt',root/'tls.key');site.socket=tls.wrap_socket(site.socket,server_side=True);threading.Thread(target=site.serve_forever,daemon=True).start();badlist=http.server.ThreadingHTTPServer(('127.0.0.1',18582),BadList);threading.Thread(target=badlist.serve_forever,daemon=True).start()
 du=prebound_dns;dt=socket.socket();dt.bind(('203.0.113.10',15353));dt.listen();echo=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);echo.bind(('203.0.113.10',18084))
 def answer(q):
  global dns_hits
  dns_hits+=1;offset=12
  while q[offset]:offset+=q[offset]+1
  end=offset+5;is_a=q[offset+1:offset+3]==b'\x00\x01'
  return q[:2]+b'\x81\x80\x00\x01'+(b'\x00\x01' if is_a else b'\x00\x00')+b'\x00\x00\x00\x00'+q[12:end]+(b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04'+socket.inet_aton('203.0.113.10') if is_a else b'')
 def dns_udp():
  while True:
   try:q,addr=du.recvfrom(65535);du.sendto(answer(q),addr)
   except OSError:return
 def dns_tcp():
  while True:
   try:
    s,_=dt.accept()
    with s:q=exact(s,struct.unpack('!H',exact(s,2))[0]);b=answer(q);s.sendall(struct.pack('!H',len(b))+b)
   except OSError:return
 def udp_echo():
  global udp_hits
  while True:
   try:b,addr=echo.recvfrom(65535);udp_hits+=1;echo.sendto(b,addr)
   except OSError:return
 for fn in [dns_udp,dns_tcp,udp_echo]:threading.Thread(target=fn,daemon=True).start()
 inner=ResearchConnectProxy('203.0.113.10',18555,{('203.0.113.10',18481)},'research:'+password);upstream=ResearchConnectProxy('127.0.0.1',18089,{('127.0.0.1',18443)})
 with (root/'private.log').open('wb') as log:
  try:
   make_config();make_policy();server=start_server();client=start_client();policy=start_policy();recover('cold owned connection');assert check('direct Psiphon SOCKS HTTPS',lambda:https(18087));assert check('remote hostname DNS',lambda:https(18087,'owned.fixture.test'))
   q=b'\x24\x11\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x05owned\x07fixture\x04test\x00\x00\x01\x00\x01'
   def query():
    with connect(target=15353) as s:s.sendall(struct.pack('!H',len(q))+q);result=exact(s,struct.unpack('!H',exact(s,2))[0]);assert result[:2]==q[:2] and result[-4:]==socket.inet_aton('203.0.113.10')
   assert check('DNS over TCP',query)
   def udp_associate():
    with socket.create_connection(('127.0.0.1',18087),timeout=3) as s:s.sendall(b'\x05\x01\x00');assert exact(s,2)==b'\x05\x00';s.sendall(b'\x05\x03\x00\x01'+b'\x00'*6);reply=exact(s,4);assert reply[1]==7
   assert check('Psiphon SOCKS rejects UDP associate with code 7',udp_associate)
   def policy_udp():
    from native_proxy_fixture import socks
    ctl,port=socks(3,0)
    with ctl,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
     s.settimeout(2);payload=os.urandom(1024);s.sendto(b'\x00\x00\x00\x01'+socket.inet_aton('203.0.113.10')+struct.pack('!H',18084)+payload,('127.0.0.1',port));assert s.recvfrom(4096)[0][10:]==payload
   before_udp=udp_hits;check('mihomo unsupported UDP has no direct fallback',policy_udp,False);assert udp_hits==before_udp
   before={'client':group_resource(client),'server':group_resource(server),'policy':group_resource(policy)};peaks={name:r['rssKiB'] for name,r in before.items()};started=time.monotonic();probe_count=0
   while time.monotonic()-started<a.soak_seconds:
    assert check('owned soak HTTPS',https);probe_count+=1
    for name,child in [('client',client),('server',server),('policy',policy)]:peaks[name]=max(peaks[name],group_resource(child)['rssKiB'])
    time.sleep(min(5,max(0,a.soak_seconds-(time.monotonic()-started))))
   duration=time.monotonic()-started;load={name:{'cpuSeconds':round(group_resource(child)['cpuSeconds']-before[name]['cpuSeconds'],6),'peakObservedGroupRssKiB':peaks[name]} for name,child in [('client',client),('server',server),('policy',policy)]}
   stop(client);client=start_client();recover('warm owned reconnect')
   stop(server);check('owned server stopped',https,False);server=start_server();recover('owned server restarted')
   stop(policy);make_policy(True);policy=start_policy();recover('HTTP proxy wrapped in owned Psiphon');assert inner.opened>0;inner.denied=True;check('inner HTTP proxy failure has no direct reserve',https,False);inner.denied=False
   stop(policy);make_policy();policy=start_policy();stop(client);make_config('upstream');client=start_client();recover('owned Psiphon through HTTP upstream');assert upstream.opened>0
   upstream.denied=True;upstream.disconnect();check('upstream failed has no direct reserve',https,False);time.sleep(3);check('upstream still failed has no direct reserve',https,False);upstream.denied=False;recover('owned upstream restored')
   stop(client);run('openssl','genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:2048','-out',str(root/'bootstrap.key'));bootstrap_key=base64.b64encode(run('openssl','pkey','-in',str(root/'bootstrap.key'),'-pubout','-outform','DER')).decode();make_config(bad_bootstrap=True);client=start_client();time.sleep(4);check('invalid bootstrap list has no direct reserve',https,False);assert BadList.count>0,'Bootstrap source was not attempted'
  except BaseException as error:
   failure=type(error).__name__;log.flush();text='\n'.join(path.read_text(errors='replace')[-4000:] for path in [root/'private.log',root/'server.log'] if path.exists())
   sensitive=[entry,password]+[v for k,v in config.items() if isinstance(v,str) and len(v)>16]
   for secret in sensitive:text=text.replace(secret,'[redacted]').replace(json.dumps(secret)[1:-1],'[redacted]')
   print('Owned research failure: '+type(error).__name__+'\n'+text[-4000:],file=__import__('sys').stderr)
  finally:
   for child in reversed(children):stop(child)
   inner.close();upstream.close();site.shutdown();badlist.shutdown();site.server_close();badlist.server_close();du.close();dt.close();echo.close()
 files=[{'relativePath':str(path.relative_to(root)),'bytes':path.stat().st_size} for path in root.rglob('*') if path.is_file() and str(path.relative_to(root)).startswith(('state/','bad-state/'))]
 print(json.dumps({'task':'FG-50.1','scope':'owned OSSH server only; not public Psiphon network','failure':failure,'architecture':__import__('platform').machine(),'clientSha256':hashlib.sha256(pathlib.Path(a.client).read_bytes()).hexdigest(),'serverSha256':hashlib.sha256(pathlib.Path(a.server).read_bytes()).hexdigest(),'rows':rows,'load':{'seconds':locals().get('duration'),'httpsProbes':locals().get('probe_count'),'resources':locals().get('load')},'clientConnectionTimings':[{k:v for k,v in event.items() if k!='startedAt'} for event in client_events],'dnsRequests':dns_hits,'upstreamConnections':upstream.opened,'innerProxyConnections':inner.opened,'invalidBootstrapRequests':BadList.count,'noticeTypesAndCounts':notices,'persistentFiles':files,'childrenReaped':all(p.poll() is not None for p in children),'processGroupsStopped':all(not group_members(p.pid) for p in children),'publicNetworkAccessTested':False,'productionStateChanged':False,'runtimeUid':os.getuid(),'noNewPrivileges':True,'mountNamespaceIsolated':True,'credentialsExported':False},indent=2))
if failure:raise SystemExit(1)
