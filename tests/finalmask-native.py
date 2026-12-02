"""FG-51.5: actual Xray FinalMask records/segments in a private network namespace.
No captures, credentials or ClientHello bytes are persisted. Not a real DPI emulator.
"""
import argparse,base64,hashlib,json,os,pathlib,pwd,select,secrets,signal,socket,struct,subprocess,tempfile,threading,time
from native_proxy_fixture import run,exact,socks,counts,tcp_loop,udp_loop,terminate
p=argparse.ArgumentParser();p.add_argument('--xray',required=True);p.add_argument('--nfqws');p.add_argument('--lua');p.add_argument('--node',default='node');p.add_argument('--quick',action='store_true');p.add_argument('--zapret-only',action='store_true');p.add_argument('--cancel-run',action='store_true');p.add_argument('--external-cancel-run',action='store_true');a=p.parse_args()
assert pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Use unshare -n'
assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
uid=pwd.getpwnam('freedomgate');outer_uid=pwd.getpwnam('nobody');rows=[];validations=[];children=[];cancelled=False;payload_timeout=4;signalCancelled=False;signalAt=None;signalEvidence=None
class ResearchCancelled(Exception):pass
def cancel_research(signum,frame):
 global signalAt
 signalAt=time.monotonic();raise ResearchCancelled()
variants={'baseline':None,'tls-two-merged':{'packets':'tlshello','length':100,'delay':0,'maxSplit':2},'tls-two-ranged':{'packets':'tlshello','length':'80-120','delay':'1-2','maxSplit':2},'tls-two-delayed':{'packets':'tlshello','length':100,'delay':5,'maxSplit':2},'tls-array-three':{'packets':'tlshello','lengths':[80,120,200],'delays':[1,2,0],'maxSplit':3},'tls-two-interval-ignored':{'packets':'tlshello','length':100,'interval':20,'maxSplit':2},'tcp-two-writes':{'packets':'1','length':100,'delay':5,'maxSplit':2}}
class Tap:
 def __init__(self):
  self.listener=socket.socket();self.listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);self.listener.bind(('127.0.0.1',18443));self.listener.listen();self.connections=[];self.sockets=[];self.stop=threading.Event();self.gate=False
  self.capture=socket.socket(socket.AF_PACKET,socket.SOCK_RAW,socket.htons(0x0003));self.capture.bind(('lo',0));self.capture.settimeout(.1);self.capture.setsockopt(socket.SOL_SOCKET,35,1);self.clockOffset=time.time()-time.monotonic();self.packets=[]
  threading.Thread(target=self.accept,daemon=True).start();threading.Thread(target=self.sniff,daemon=True).start()
 def sniff(self):
  while not self.stop.is_set():
   try:data,ancillary,flags,addr=self.capture.recvmsg(65535,128)
   except socket.timeout:continue
   except OSError:return
   # Outgoing loopback copy only; inspect transient memory and export lengths only.
   if addr[2]!=socket.PACKET_OUTGOING or len(data)<54 or data[12:14]!=b'\x08\x00':continue
   ip=data[14:];ihl=(ip[0]&15)*4
   if ip[9]!=6 or len(ip)<ihl+20:continue
   tcp=ip[ihl:];source,destination=struct.unpack('!HH',tcp[:4]);offset=(tcp[12]>>4)*4;length=int.from_bytes(ip[2:4],'big')-ihl-offset
   if destination==18443 and length>0:
    stamp=next((struct.unpack('qq',v[:16]) for level,kind,v in ancillary if level==socket.SOL_SOCKET and kind==35),None);at=stamp[0]+stamp[1]/1e9-self.clockOffset if stamp else time.monotonic();self.packets.append({'sourcePort':source,'sequence':int.from_bytes(tcp[4:8],'big'),'bytes':length,'at':at})
 def accept(self):
  while not self.stop.is_set():
   try:s,peer=self.listener.accept()
   except OSError:return
   record={'sourcePort':peer[1],'recordLengths':[],'recordCompletedAt':[],'helloComplete':False,'blockedByModel':False};self.connections.append(record);self.sockets.append(s);threading.Thread(target=self.relay,args=(s,record,self.gate),daemon=True).start()
 def relay(self,s,record,gate):
  upstream=None
  try:
   s.settimeout(5);wire=bytearray();handshake=bytearray();offset=0;hello_length=None
   # Non-TLS traffic is forwarded without treating its data as a ClientHello.
   while not record['helloComplete']:
    block=s.recv(65535)
    if not block:return
    wire.extend(block)
    if wire[0]!=22:break
    while len(wire)>=offset+5:
     kind=wire[offset];length=int.from_bytes(wire[offset+3:offset+5],'big')
     if len(wire)<offset+5+length:break
     if kind!=22:break
     handshake.extend(wire[offset+5:offset+5+length]);record['recordLengths'].append(length);record['recordCompletedAt'].append(time.monotonic());offset+=5+length
     if len(handshake)>=4 and hello_length is None:assert handshake[0]==1;hello_length=4+int.from_bytes(handshake[1:4],'big')
     if hello_length is not None and len(handshake)>=hello_length:record['helloComplete']=True;record['handshakeBytes']=hello_length;break
    if len(wire)>65535:raise OSError('Oversized first flight')
   if gate and len(record['recordLengths'])<2:record['blockedByModel']=True;return
   upstream=socket.create_connection(('127.0.0.1',18444),timeout=3);self.sockets.append(upstream);upstream.sendall(wire);wire.clear();handshake.clear();s.settimeout(None);upstream.settimeout(None)
   while not self.stop.is_set():
    ready,_,_=select.select([s,upstream],[],[],.1)
    for source in ready:
     data=source.recv(65535)
     if not data:return
     (upstream if source is s else s).sendall(data)
  except (OSError,ValueError,AssertionError):pass
  finally:
   s.close()
   if upstream:upstream.close()
 def close(self):
  self.stop.set();self.listener.close();self.capture.close()
  for s in self.sockets:
   try:s.shutdown(socket.SHUT_RDWR)
   except OSError:pass
   s.close()
with tempfile.TemporaryDirectory(prefix='fg-finalmask-') as directory:
 base=pathlib.Path(directory);base.chmod(0o711);client_dir=base/'client';client_dir.mkdir(mode=0o700);os.chown(client_dir,uid.pw_uid,uid.pw_gid);wrapper_dir=base/'wrapper';wrapper_dir.mkdir(mode=0o700);os.chown(wrapper_dir,outer_uid.pw_uid,outer_uid.pw_gid)
 run('openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout',str(client_dir/'tls.key'),'-out',str(client_dir/'tls.crt'),'-days','1','-subj','/CN=fixture.test','-addext','subjectAltName=DNS:fixture.test')
 material=dict(line.split(': ',1) for line in run(a.xray,'x25519').decode().splitlines() if ': ' in line);private=material['PrivateKey'];public=material['Password (PublicKey)'];pin=hashlib.sha256(run('openssl','x509','-in',str(client_dir/'tls.crt'),'-outform','DER')).hexdigest();identity='00000000-0000-4000-8000-'+secrets.token_hex(6);password=secrets.token_urlsafe(24)
 for f in client_dir.iterdir():f.chmod(0o600);os.chown(f,uid.pw_uid,uid.pw_gid)
 def stream(network,security,inbound=False):
  cfg={'network':network,'security':security}
  if network=='ws':cfg['wsSettings']={'path':'/fixture','headers':{'Host':'fixture.test'}}
  if network=='grpc':cfg['grpcSettings']={'serviceName':'fixture'}
  if network=='xhttp':cfg['xhttpSettings']={'path':'/fixture','host':'fixture.test','mode':'auto'}
  if security=='tls':cfg['tlsSettings']={'certificates':[{'certificateFile':str(client_dir/'tls.crt'),'keyFile':str(client_dir/'tls.key')}],'alpn':['http/1.1'] if network=='ws' else ['h2','http/1.1']} if inbound else {'serverName':'fixture.test','fingerprint':'chrome','pinnedPeerCertSha256':pin,'alpn':['http/1.1'] if network=='ws' else ['h2','http/1.1']}
  if security=='reality':cfg['realitySettings']={'target':'127.0.0.1:18555','serverNames':['fixture.test'],'privateKey':private,'shortIds':['0123456789abcdef']} if inbound else {'serverName':'fixture.test','fingerprint':'chrome','publicKey':public,'shortId':'0123456789abcdef'}
  return cfg
 def config(network='tcp',security='tls',variant='baseline',wrap=False,negative=None):
  inbound={'log':{'loglevel':'error'},'inbounds':[{'listen':'127.0.0.1','port':18444,'protocol':'vless','settings':{'clients':[{'id':identity}],'decryption':'none'},'streamSettings':stream(network,security,True)}],'outbounds':[{'protocol':'freedom','settings':{'finalRules':[{'action':'allow','ip':['127.0.0.2/32']}]}}]}
  settings=stream(network,security);mask=variants[variant]
  if mask:settings['finalmask']={'tcp':[{'type':'fragment','settings':mask}]}
  if negative=='wrong-pin':settings['tlsSettings']['pinnedPeerCertSha256']='ff'*32
  if wrap:settings['sockopt']={'dialerProxy':'outer'}
  out={'tag':'vpn','protocol':'vless','settings':{'vnext':[{'address':'127.0.0.1','port':18443,'users':[{'id':'00000000-0000-4000-8000-000000000000' if negative=='wrong-id' else identity,'encryption':'none'}]}]},'streamSettings':settings}
  client={'log':{'loglevel':'error'},'inbounds':[{'tag':'local','listen':'127.0.0.1','port':18080,'protocol':'socks','settings':{'auth':'noauth','udp':True,'ip':'127.0.0.1'}}],'outbounds':[out]+([{'tag':'outer','protocol':'socks','settings':{'servers':[{'address':'127.0.0.1','port':18666,'users':[{'user':'fixture','pass':password}]}]}}] if wrap else []),'routing':{'rules':[{'type':'field','inboundTag':['local'],'outboundTag':'vpn'}]}}
  return inbound,client
 def file(name,value,wrapper=False):
  folder=wrapper_dir if wrapper else client_dir;f=folder/(name+'.json');f.write_text(json.dumps(value));f.chmod(0o600);user=outer_uid if wrapper else uid;os.chown(f,user.pw_uid,user.pw_gid);return f
 def launch(name,cfg,port,wrapper=False):
  f=file(name,cfg,wrapper);user=outer_uid if wrapper else uid;child=subprocess.Popen([a.xray,'run','-c',str(f)],stdout=log,stderr=log,user=user.pw_uid,group=user.pw_gid,extra_groups=[]);children.append(child)
  for _ in range(100):
   if child.poll() is not None:raise RuntimeError('Native process exited before readiness')
   try:
    with socket.create_connection(('127.0.0.1',port),timeout=.1):return child
   except OSError:time.sleep(.03)
  raise RuntimeError('Readiness timeout')
 def firewall(start):
  if not start:run('/usr/sbin/nft','delete','table','inet','fg_finalmask_guard');return
  rules='add table inet fg_finalmask_guard\nadd chain inet fg_finalmask_guard output { type filter hook output priority 0; policy accept; }\nadd rule inet fg_finalmask_guard output meta skuid '+str(uid.pw_uid)+' ip daddr 127.0.0.1 tcp dport { 18443, 18444 } counter reject\n';run('/usr/sbin/nft','-f','-',input=rules.encode())
 def direct_attempts():
  d=json.loads(run('/usr/sbin/nft','-j','list','table','inet','fg_finalmask_guard'));return sum(e.get('counter',{}).get('packets',0) for row in d['nftables'] for e in row.get('rule',{}).get('expr',[]))
 def tcp():
  s,_=socks(1,t.getsockname()[1]);data=os.urandom(16384)
  with s:s.settimeout(payload_timeout);s.sendall(data);assert exact(s,len(data))==data
 def udp():
  control,port=socks(3,0)
  with control,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
   s.settimeout(payload_timeout);data=os.urandom(1024);header=b'\x00\x00\x00\x01'+socket.inet_aton('127.0.0.2')+u.getsockname()[1].to_bytes(2,'big');s.sendto(header+data,('127.0.0.1',port));assert s.recvfrom(65535)[0][10:]==data
 def check(variant,network='tcp',security='tls',gate=False,wrap=False,offline=False,negative=None,cancel=False,zapret=None,repeat=1):
  global cancelled,payload_timeout
  payload_timeout=15 if security=='reality' else 4
  begun=time.monotonic();active=[];tap.gate=gate;connections=len(tap.connections);before=dict(counts);guard=False;origin,clientcfg=config(network,security,variant,wrap,negative);success=False;nfq=None
  try:
   active.append(launch('server',origin,18444))
   if wrap:
    firewall(True);guard=True
    if not offline:
     wrapper={'log':{'loglevel':'error'},'inbounds':[{'listen':'127.0.0.1','port':18666,'protocol':'socks','settings':{'auth':'password','accounts':[{'user':'fixture','pass':password}]}}],'outbounds':[{'protocol':'freedom','settings':{'finalRules':[{'action':'allow','ip':['127.0.0.1/32']}]}}]};active.append(launch('wrapper',wrapper,18666,True))
   if zapret:
    args=[a.nfqws,'--qnum=301','--fwmark=0x40000000','--user=root','--bind-fix4','--lua-init=@'+a.lua+'/zapret-lib.lua','--lua-init=@'+a.lua+'/zapret-antidpi.lua','--filter-tcp=18443','--reasm-disable','--out-range=-d10','--payload=all','--lua-desync='+zapret]
    nfq=subprocess.Popen(args,stdout=log,stderr=log);children.append(nfq);time.sleep(.15);assert nfq.poll() is None,'nfqws exited'
    run('/usr/sbin/nft','-f','-',input=b'add table inet fg_finalmask_zapret\nadd chain inet fg_finalmask_zapret output { type filter hook postrouting priority 99; policy accept; }\nadd rule inet fg_finalmask_zapret output meta mark != 0x40000000 ip daddr 127.0.0.1 tcp dport 18443 counter queue num 301\n')
   child=launch('client',clientcfg,18080);active.append(child)
   if cancel:
    def cancel_fragment():
     end=time.monotonic()+3
     while time.monotonic()<end and not any(r['recordLengths'] for r in tap.connections[connections:]):time.sleep(.005)
     terminate(child)
    timer=threading.Thread(target=cancel_fragment);timer.start()
   try:tcp();success=True
   except (OSError,AssertionError):pass
   if cancel:
    timer.join(timeout=4);cancelled=child.poll() is not None and any(r['recordLengths'] and not r['helloComplete'] for r in tap.connections[connections:]);assert cancelled,'Cancellation did not interrupt a fragmented ClientHello'
   if success:udp()
   time.sleep(.05);observed=[r for r in tap.connections[connections:] if r['helloComplete']];record=observed[0] if observed else None
   expected_failure=offline or negative is not None or cancel or gate and variant in ('baseline','tcp-two-writes')
   # REALITY fragmentation is experimental: record its outcome instead of assuming compatibility.
   if security!='reality':assert success!=expected_failure,'Unexpected data outcome'
   if expected_failure:assert counts==before,'Rejected request reached origin'
   metadata=[]
   for r in [r for r in tap.connections[connections:] if r['recordLengths']]:
    packets=[v for v in tap.packets if v['sourcePort']==r['sourcePort'] and begun<=v['at']<=r['recordCompletedAt'][-1]]
    gaps=[round((b-a)*1000,3) for a,b in zip(r['recordCompletedAt'],r['recordCompletedAt'][1:])]
    metadata.append({'tlsRecordLengths':r['recordLengths'],'handshakeBytes':r.get('handshakeBytes'),'helloComplete':r['helloComplete'],'recordCompletionGapsMs':gaps,'observedTcpPayloadLengths':[v['bytes'] for v in packets],'blockedByModel':r['blockedByModel']})
   if record and security=='tls':
    count=len(record['recordLengths']);
    if variant=='tls-two-ranged':assert 80<=record['recordLengths'][0]<=120
    expected=3 if variant=='tls-array-three' else 2 if variant.startswith('tls-two') else 1;assert count==expected,'TLS record count differs from configured mask'
   fallback=direct_attempts() if wrap else None
   if wrap:assert fallback==0,'Direct connection was attempted'
   rows.append({'variant':variant,'network':network,'security':security,'repeat':repeat,'modelRejectsSingleTlsRecord':gate,'wrapped':wrap,'outerUnavailable':offline,'negative':negative,'cancelled':cancel,'zapret':zapret,'tcpVerified':success,'udpVerified':success,'expectedFailure':expected_failure,'elapsedSeconds':round(time.monotonic()-begun,4),'directFallbackAttempts':fallback,'wireMetadata':metadata,'originBytes':{k:counts[k]-before[k] for k in counts}});print(json.dumps({k:rows[-1][k] for k in ['variant','network','security','repeat','tcpVerified','expectedFailure','zapret']}),file=__import__('sys').stderr,flush=True)
  finally:
   for child in reversed(active):terminate(child)
   if nfq:
    terminate(nfq);subprocess.run(['/usr/sbin/nft','delete','table','inet','fg_finalmask_zapret'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
   if guard:firewall(False)
   for s in tap.sockets:
    try:s.shutdown(socket.SHUT_RDWR)
    except OSError:pass
    s.close()
 def validation_probes():
  _,cfg=config()
  probes={'tls-two':{'tcp':[{'type':'fragment','settings':variants['tls-two-merged']}]},'array-three':{'tcp':[{'type':'fragment','settings':variants['tls-array-three']}]},'zero-length':{'tcp':[{'type':'fragment','settings':{'packets':'tlshello','length':0}}]},'udp-fragment':{'udp':[{'type':'fragment','settings':{'length':100}}]},'unknown-type':{'tcp':[{'type':'not-a-mask','settings':{}}]},'tcp-filter':{'tcp':[{'type':'filter','settings':{}}]},'tcp-header-custom':{'tcp':[{'type':'header-custom','settings':{}}]},'tcp-sudoku':{'tcp':[{'type':'sudoku','settings':{}}]},'tcp-xmc':{'tcp':[{'type':'xmc','settings':{}}]},'udp-noise':{'udp':[{'type':'noise','settings':{}}]},'udp-salamander':{'udp':[{'type':'salamander','settings':{}}]},'interval-alias':{'tcp':[{'type':'fragment','settings':{'packets':'tlshello','length':100,'interval':20,'maxSplit':2}}]}}
  for name,mask in probes.items():
   test=json.loads(json.dumps(cfg));test['outbounds'][0]['streamSettings']['finalmask']=mask;result=subprocess.run([a.xray,'run','-test','-c',str(file('validate',test))],stdout=subprocess.PIPE,stderr=subprocess.PIPE,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],timeout=5);validations.append({'id':name,'accepted':result.returncode==0})
 t=socket.socket();t.bind(('127.0.0.2',0));t.listen();u=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);u.bind(('127.0.0.2',0));threading.Thread(target=tcp_loop,args=(t,),daemon=True).start();threading.Thread(target=udp_loop,args=(u,),daemon=True).start();tap=Tap()
 with (base/'private.log').open('wb') as log:
  target=subprocess.Popen([a.node,'tests/vless-tls-target.mjs',str(client_dir/'tls.key'),str(client_dir/'tls.crt')],stdout=subprocess.PIPE,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[]);children.append(target);assert target.stdout.readline().strip()==b'ready'
  signal.signal(signal.SIGTERM,cancel_research);signal.signal(signal.SIGINT,cancel_research)
  try:
   validation_probes()
   if a.external_cancel_run:
    variants['cancel-delayed']={'packets':'tlshello','length':100,'delay':500,'maxSplit':2}
    def interrupt_research():
     end=time.monotonic()+3
     while time.monotonic()<end and not any(r['recordLengths'] for r in tap.connections):time.sleep(.005)
     os.kill(os.getpid(),signal.SIGTERM)
    threading.Thread(target=interrupt_research,daemon=True).start();check('cancel-delayed')
   elif a.cancel_run:
    variants['cancel-delayed']={'packets':'tlshello','length':100,'delay':500,'maxSplit':2};check('cancel-delayed',cancel=True)
   elif a.zapret_only:
    assert a.nfqws and a.lua
    for strategy in ['multisplit:pos=1:payload=all','multidisorder:pos=1:payload=all']:
     check('baseline',zapret=strategy);check('baseline',gate=True,zapret=strategy)
   else:
    for repetition in range(1,2 if a.quick else 4):
     for variant in variants:check(variant,repeat=repetition)
    for network in ('ws','grpc','xhttp'):
     for variant in ('baseline','tls-two-merged'):check(variant,network=network)
    for variant in ('baseline','tls-two-merged','tcp-two-writes'):check(variant,security='reality')
    for variant in ('baseline','tls-two-merged'):check(variant,security='none')
    for repetition in range(1,3):
     check('baseline',gate=True,repeat=repetition);check('tls-two-merged',gate=True,repeat=repetition);check('tcp-two-writes',gate=True,repeat=repetition)
    for variant in ('baseline','tls-two-merged'):check(variant,wrap=True)
    check('tls-two-merged',wrap=True,offline=True)
    for negative in ('wrong-pin','wrong-id'):check('tls-two-merged',negative=negative)
    if a.nfqws and a.lua:
     for strategy in ['multisplit:pos=1:payload=all','multidisorder:pos=1:payload=all']:
      for repetition in range(1,4):
       check('baseline',zapret=strategy,repeat=repetition);check('baseline',gate=True,zapret=strategy,repeat=repetition)
  except ResearchCancelled:
   signalCancelled=True;last=next((r for r in reversed(tap.connections) if r['recordLengths']),None);signalEvidence={'partialTlsRecordLengths':last['recordLengths'] if last else [],'helloComplete':last['helloComplete'] if last else False,'originBytes':dict(counts)}
  except BaseException:
   log.flush();text=(base/'private.log').read_text(errors='replace').replace(private,'[redacted]').replace(identity,'[redacted]').replace(password,'[redacted]');print(text[-4000:],file=__import__('sys').stderr);raise
  finally:
   for child in children:terminate(child)
   tap.close();t.close();u.close()
 report={'task':'FG-51.5','architecture':__import__('platform').machine(),'xrayVersion':run(a.xray,'version').decode().splitlines()[0],'xraySha256':hashlib.sha256(pathlib.Path(a.xray).read_bytes()).hexdigest(),'variants':variants,'validationProbes':validations,'cases':rows,'cancelledCaseVerified':cancelled,'externalCancellationVerified':signalCancelled,'externalCancellationEvidence':signalEvidence,'cancellationCleanupSeconds':round(time.monotonic()-signalAt,4) if signalAt else None,'childrenReaped':all(c.poll() is not None for c in children),'publicTraffic':False,'privateNetworkNamespace':True,'rawPacketsExported':False,'credentialsExported':False,'researchOnly':True}
 print(json.dumps(report,indent=2))
