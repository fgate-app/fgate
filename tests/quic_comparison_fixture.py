"""Shared TUIC/Juicity vs existing Hysteria 2, real clients and isolated own servers.
Own isolated server, TCP/UDP correctness, paired resources and same-client recovery.
"""
import argparse,hashlib,json,os,pathlib,pwd,random,secrets,socket,struct,subprocess,tempfile,threading,time
from quic_research_fixture import inbound,server_config,client_value
from native_proxy_fixture import run,exact,socks,counts,tcp_loop,udp_loop,terminate,resource
p=argparse.ArgumentParser();p.add_argument('--server',required=True);p.add_argument('--mihomo',required=True);p.add_argument('--node',default='node');p.add_argument('--rounds',type=int,default=3);p.add_argument('--quick',action='store_true');p.add_argument('--candidate',choices=['tuic','juicity'],default='tuic');p.add_argument('--juicity-server');p.add_argument('--juicity-client');p.add_argument('--udp-boundaries-only',action='store_true');a=p.parse_args()
if a.udp_boundaries_only:a.rounds=0;a.quick=True
if a.candidate=='juicity':assert a.juicity_server and a.juicity_client,'Juicity binaries are required'
assert pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Use unshare -n'
assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
uid=pwd.getpwnam('freedomgate');attempts=[];paired=[];children=[];server=client=sidecar=None;failure=None;current_kind=None;samplings={};sample_stop=threading.Event();timeout=4
with tempfile.TemporaryDirectory(prefix='fg-quic-comparison-') as directory:
 base=pathlib.Path(directory);os.chown(base,uid.pw_uid,uid.pw_gid)
 run('openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout',str(base/'key'),'-out',str(base/'cert'),'-days','1','-subj','/CN=quic.fixture.test','-addext','subjectAltName=DNS:quic.fixture.test')
 pin=hashlib.sha256(run('openssl','x509','-in',str(base/'cert'),'-outform','DER')).hexdigest();password=secrets.token_urlsafe(24);identity='00000000-0000-4000-8000-'+secrets.token_hex(6);empty=base/'empty';empty.mkdir();os.chown(empty,uid.pw_uid,uid.pw_gid)
 def prepare(kind,mode='native',cc='bbr',negative=None):
  if kind=='juicity':
   cfg={'listen':'127.0.0.1:18443','users':{identity:password},'certificate':str(base/'cert'),'private_key':str(base/'key'),'congestion_control':cc,'disable_outbound_udp443':False,'log_level':'error'}
   chain_pin=run(a.juicity_server,'generate-certchain-hash',str(base/'cert')).decode().strip()
   juice={'listen':'127.0.0.1:18087','server':'127.0.0.1:18443','uuid':identity if negative!='wrong-uuid' else '00000000-0000-4000-8000-000000000000','password':password if negative!='wrong-password' else 'wrong-fixture-password','sni':'quic.fixture.test','allow_insecure':False,'pinned_certchain_sha256':chain_pin if negative!='wrong-pin' else 'A'*43+'=','congestion_control':cc,'log_level':'error'}
   (base/'juicity-client.json').write_text(json.dumps(juice))
  else:cfg=server_config([inbound(kind,'127.0.0.1',18443,identity,password,base/'cert',base/'key',cc)])
  (base/'server.json').write_text(json.dumps(cfg))
  value=json.dumps({'mihomo':{'type':'socks5','server':'127.0.0.1','port':18087,'udp':True}}) if kind=='juicity' else client_value(kind,'127.0.0.1',18443,identity,password,pin,mode,cc,negative)
  (base/'client.yaml').write_bytes(run(a.node,'tests/native-mihomo-config.mjs',input=value.encode()))
  for f in base.iterdir():
   if f.is_file():f.chmod(0o600);os.chown(f,uid.pw_uid,uid.pw_gid)
 def start_server():
  args=[a.juicity_server,'run','-c',str(base/'server.json')] if current_kind=='juicity' else [a.server,'run','-c',str(base/'server.json'),'-D',str(base)]
  child=subprocess.Popen(args,stdout=log,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[]);children.append(child);time.sleep(.15);assert child.poll() is None,'Server exited';return child
 def start_client():
  global sidecar
  if current_kind=='juicity':
   sidecar=subprocess.Popen([a.juicity_client,'run','-c',str(base/'juicity-client.json')],stdout=log,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],env={**os.environ,'SSL_CERT_FILE':str(base/'cert'),'SSL_CERT_DIR':str(empty)});children.append(sidecar)
   for _ in range(80):
    assert sidecar.poll() is None,'Juicity client exited'
    try:
     with socket.create_connection(('127.0.0.1',18087),timeout=.1):break
    except OSError:time.sleep(.05)
   else:raise RuntimeError('Juicity readiness timeout')
  env={**os.environ,'SSL_CERT_FILE':str(base/'cert'),'SSL_CERT_DIR':str(empty)};child=subprocess.Popen([a.mihomo,'-d',str(base),'-f',str(base/'client.yaml')],stdout=log,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],env=env);children.append(child)
  for _ in range(80):
   assert child.poll() is None,'Mihomo exited'
   try:
    with socket.create_connection(('127.0.0.1',18080),timeout=.1):return child
   except OSError:time.sleep(.05)
  raise RuntimeError('Mihomo readiness timeout')
 def tcp(payload):
  s,_=socks(1,t.getsockname()[1]);s.settimeout(timeout)
  with s:s.sendall(payload);assert exact(s,len(payload))==payload
 def udp(payload,proxy_port=18080):
  ctl,port=socks(3,0,proxy_port)
  with ctl,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
   s.settimeout(timeout);header=b'\x00\x00\x00\x01'+socket.inet_aton('127.0.0.2')+u.getsockname()[1].to_bytes(2,'big');s.sendto(header+payload,('127.0.0.1',port));assert s.recvfrom(65535)[0][10:]==payload
 def probe(label,kind,fn,expected=True):
  start=time.monotonic();before=dict(counts)
  try:fn();ok=True
  except (OSError,AssertionError):ok=False
  row={'protocol':kind,'phase':label,'ok':ok,'expected':expected,'expectedOutcome':ok==expected and (expected or counts==before),'seconds':round(time.monotonic()-start,6),'originBytes':{k:counts[k]-before[k] for k in counts}};attempts.append(row);print(json.dumps({'protocol':kind,'phase':label,'ok':ok,'expected':expected}),file=__import__('sys').stderr,flush=True)
  if not expected:assert not ok and counts==before,'Failed authentication/transport reached origin'
  return ok
 def sample():
  while not sample_stop.wait(.02):
   for name,child in [('client',client),('server',server),('sidecar',sidecar)]:
    if child and child.poll() is None:
     try:samplings.setdefault(name,[]).append(resource(child))
     except (OSError,StopIteration):pass
 def both(label,kind,expected=True):return [probe(label+' TCP',kind,lambda:tcp(os.urandom(65536)),expected),probe(label+' UDP',kind,lambda:udp(os.urandom(1024)),expected)]
 def recover(label,kind):
  started=time.monotonic();tries=0;ok=False
  while time.monotonic()-started<20:
   tries+=1
   tcp_ok=probe(label+' attempt '+str(tries)+' TCP',kind,lambda:tcp(b'recovered'))
   if tcp_ok and probe(label+' attempt '+str(tries)+' UDP',kind,lambda:udp(b'recovered')):ok=True;break
   time.sleep(.15)
  attempts.append({'protocol':kind,'phase':label,'ok':ok,'expected':True,'expectedOutcome':ok,'sameClientPid':client.pid,'sameSidecarPid':sidecar.pid if sidecar else None,'tries':tries,'seconds':round(time.monotonic()-started,6)});print(json.dumps({'protocol':kind,'phase':label,'ok':ok,'tries':tries}),file=__import__('sys').stderr,flush=True)
 with socket.socket() as t,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as u,(base/'private.log').open('wb') as log:
  t.bind(('127.0.0.2',0));t.listen();u.bind(('127.0.0.2',0));threading.Thread(target=tcp_loop,args=(t,),daemon=True).start();threading.Thread(target=udp_loop,args=(u,),daemon=True).start();sampler=threading.Thread(target=sample,daemon=True);sampler.start()
  try:
   for iteration in range(a.rounds):
    order=[a.candidate,'hysteria2'];random.Random(201+iteration).shuffle(order)
    for kind in order:
     current_kind=kind;prepare(kind);server=start_server();client=start_client()
     ready=False
     for warm_attempt in range(3):
      if all(both('warm '+str(warm_attempt+1),kind)):ready=True;break
     assert ready,'Baseline failed after three recorded attempts'
     offset={k:len(v) for k,v in samplings.items()};before={'client':resource(client),'server':resource(server),**({'sidecar':resource(sidecar)} if sidecar else {})};results=[];start=time.monotonic()
     # Simultaneous send/read avoids filling the echo socket and deadlocking a large upload.
     def stream_transfer(size):
      s,_=socks(1,t.getsockname()[1]);s.settimeout(timeout);data=os.urandom(size);sent=[]
      with s:
       writer=threading.Thread(target=lambda:(s.sendall(data),sent.append(True)));writer.start();received=exact(s,size);writer.join(timeout=timeout);assert sent and received==data
     for _ in range(10):
      begun=time.monotonic();tcp(b'latency');results.append({'kind':'latency','seconds':round(time.monotonic()-begun,6)})
     for kind_payload,fn,size,repeats in [('tcp',stream_transfer,4194304,1),('udp',lambda n:udp(os.urandom(n)),1024,256)]:
      begun=time.monotonic()
      for _ in range(repeats):fn(size)
      seconds=time.monotonic()-begun;results.append({'kind':kind_payload,'bytesOneWay':size*repeats,'bytesRoundTrip':2*size*repeats,'seconds':round(seconds,6),'roundTripMbps':round(16*size*repeats/seconds/1e6,3)})
     elapsed=time.monotonic()-start;after={'client':resource(client),'server':resource(server),**({'sidecar':resource(sidecar)} if sidecar else {})};metrics={name:{'cpuSeconds':round(after[name]['cpuSeconds']-before[name]['cpuSeconds'],6),'peakObservedRssKiB':max([s['rssKiB'] for s in samplings.get(name,[])[offset.get(name,0):]]+[after[name]['rssKiB']])} for name in before};paired.append({'protocol':kind,'round':iteration+1,'seconds':round(elapsed,6),'results':results,'resources':metrics,'allPayloadVerified':True});print(json.dumps({'protocol':kind,'phase':'paired','round':iteration+1}),file=__import__('sys').stderr,flush=True)
     terminate(client);terminate(server);terminate(sidecar);client=server=sidecar=None
   for kind in [a.candidate,'hysteria2']:
    current_kind=kind;prepare(kind);server=start_server();client=start_client();ready=False
    for warm_attempt in range(3):
     if all(both('recovery control '+str(warm_attempt+1),kind)):ready=True;break
    assert ready,'Recovery baseline failed after three recorded attempts'
    pid=client.pid
    for size in ([1200,2037,2038,2039,2048,4096] if a.udp_boundaries_only else [4096,8192,16384]):
     probe('large UDP '+str(size),kind,lambda:udp(os.urandom(size)))
     if kind=='juicity':probe('direct sidecar UDP '+str(size),kind,lambda:udp(os.urandom(size),18087))
    if a.udp_boundaries_only:
     terminate(client);terminate(server);terminate(sidecar);client=server=sidecar=None;continue
    stream,_=socks(1,t.getsockname()[1]);stream.settimeout(timeout);stream.sendall(b'before');assert exact(stream,6)==b'before';terminate(server);both('server stopped',kind,False)
    probe('existing stream interrupted',kind,lambda:(stream.sendall(b'after'),exact(stream,5)==b'after' or (_ for _ in ()).throw(AssertionError())),False);stream.close();server=start_server();recover('server restarted',kind);assert client.pid==pid
    run('/usr/sbin/nft','-f','-',input=b'add table inet fg_tuic_fixture\nadd chain inet fg_tuic_fixture output { type filter hook output priority 0; policy accept; }\nadd rule inet fg_tuic_fixture output udp dport 18443 counter drop\n')
    try:both('transport UDP blocked',kind,False)
    finally:run('/usr/sbin/nft','delete','table','inet','fg_tuic_fixture')
    recover('transport restored',kind);assert client.pid==pid;terminate(client);terminate(server);terminate(sidecar);client=server=sidecar=None
   if not a.quick:
    for mode in (['native','quic'] if a.candidate=='tuic' else []):
     current_kind='tuic';prepare('tuic',mode=mode);server=start_server();client=start_client();both('UDP relay '+mode,'tuic');terminate(client);terminate(server);terminate(sidecar);client=server=sidecar=None
    for kind,negatives in [(a.candidate,['wrong-password','wrong-uuid','wrong-pin']),('hysteria2',['wrong-password','wrong-pin'])]:
     for negative in negatives:
      current_kind=kind;prepare(kind,negative=negative);server=start_server();client=start_client();both(negative,kind,False);terminate(client);terminate(server);terminate(sidecar);client=server=sidecar=None
  except BaseException as error:
   failure=type(error).__name__
   log.flush();text=(base/'private.log').read_text(errors='replace').replace(password,'[redacted]').replace(identity,'[redacted]');print(text[-3500:],file=__import__('sys').stderr)
  finally:
   sample_stop.set();sampler.join(timeout=1);terminate(client);terminate(server)
   for child in children:terminate(child)
   subprocess.run(['/usr/sbin/nft','delete','table','inet','fg_tuic_fixture'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 print(json.dumps({'task':'FG-20.2' if a.candidate=='juicity' else 'FG-20.1','failure':failure,'architecture':__import__('platform').machine(),'serverVersion':run(a.server,'version').decode().splitlines()[0],'mihomoVersion':run(a.mihomo,'-v').decode().splitlines()[0],'binarySha256':{'server':hashlib.sha256(pathlib.Path(a.server).read_bytes()).hexdigest(),'mihomo':hashlib.sha256(pathlib.Path(a.mihomo).read_bytes()).hexdigest()},'protocol':'Juicity v0.5.0' if a.candidate=='juicity' else 'TUIC v5','candidateVersions':{name:run(binary,'--version').decode().splitlines()[:3] for name,binary in [('server',a.juicity_server),('client',a.juicity_client)]} if a.candidate=='juicity' else {},'candidateBinarySha256':{name:hashlib.sha256(pathlib.Path(binary).read_bytes()).hexdigest() for name,binary in [('server',a.juicity_server),('client',a.juicity_client)]} if a.candidate=='juicity' else {},'zeroRttConfigured':False if a.candidate=='tuic' else None,'tcpTimeoutSeconds':timeout,'udpTimeoutSeconds':timeout,'recoveryBudgetSeconds':20,'paired':paired,'attempts':attempts,'childrenReaped':all(p.poll() is not None for p in children),'productionStateChanged':False,'publicTraffic':False,'credentialsExported':False},indent=2))

if failure:raise SystemExit(1)
