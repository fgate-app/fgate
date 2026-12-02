"""FG-51.6: private Cloud -> VLESS reverse -> real home ingress/mihomo policy.
Run under unshare -n; all engines use freedomgate, no production config is read.
"""
import argparse,hashlib,http.server,json,os,pathlib,pwd,secrets,socket,ssl,struct,subprocess,tempfile,threading,time,urllib.request
from native_proxy_fixture import run,exact,terminate,resource
p=argparse.ArgumentParser();p.add_argument('--xray',required=True);p.add_argument('--mihomo',required=True);p.add_argument('--node',default='node');p.add_argument('--exit-socket');p.add_argument('--public-address');p.add_argument('--public-only',action='store_true');a=p.parse_args()
assert pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Use unshare -n'
assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
run('ip','address','add','203.0.113.10/32','dev','lo');uid=pwd.getpwnam('freedomgate');children=[];rows=[];http_hits=0;dns_hits={'tcp':0,'udp':0};processes={};failure=None
class Site(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  global http_hits
  http_hits+=1;body=b'FreedomGate reverse research website\n';self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def log_message(self,*args):pass
with tempfile.TemporaryDirectory(prefix='fg-reverse-') as directory:
 root=pathlib.Path(directory);os.chown(root,uid.pw_uid,uid.pw_gid)
 run('openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout',str(root/'key'),'-out',str(root/'cert'),'-days','1','-subj','/CN=allowed.fixture.test','-addext','subjectAltName=DNS:allowed.fixture.test,DNS:reverse.fixture.test')
 identity='00000000-0000-4000-8000-'+secrets.token_hex(6);pin=hashlib.sha256(run('openssl','x509','-in',str(root/'cert'),'-outform','DER')).hexdigest();point={'id':'reverse-fixture','protocol':'shadowsocks','clients':[{'id':name,'password':secrets.token_urlsafe(24),'enabled':True} for name in ['alice','bob']],'secrets':{'token':secrets.token_urlsafe(24)}}
 options={'externalPort':18086 if a.exit_socket else 0,'externalAddress':a.public_address or ''};cfg=json.loads(run(a.node,'tests/xray-reverse-native-config.mjs',input=json.dumps({'point':point,'options':options}).encode()));cfg['ingress']['log']['loglevel']='info';(root/'policy.yaml').write_text(cfg['policy'])
 black={'tag':'blocked','protocol':'blackhole'}
 tls_server={'network':'tcp','security':'tls','tlsSettings':{'certificates':[{'certificateFile':str(root/'cert'),'keyFile':str(root/'key')}]}}
 tls_client={'network':'tcp','security':'tls','tlsSettings':{'serverName':'reverse.fixture.test','pinnedPeerCertSha256':pin}}
 cloud={'log':{'loglevel':'info'},'inbounds':[{'tag':'bridge-auth','listen':'127.0.0.10','port':18443,'protocol':'vless','settings':{'clients':[{'id':identity,'reverse':{'tag':'home-channel'}}],'decryption':'none'},'streamSettings':tls_server}]+[{'tag':tag,'listen':'127.0.0.10','port':port,'protocol':'dokodemo-door','settings':{'address':host,'port':target,'network':'tcp,udp'}} for tag,port,host,target in [('public',20000,'127.0.0.1',20001),('rogue',20009,'203.0.113.10',18081)]],'outbounds':[black],'routing':{'rules':[{'type':'field','inboundTag':['public','rogue'],'outboundTag':'home-channel'}]}}
 bridge={'log':{'loglevel':'info'},'outbounds':[black,{'tag':'cloud','protocol':'vless','settings':{'address':'127.0.0.10','port':18443,'id':identity,'encryption':'none','reverse':{'tag':'from-cloud'}},'streamSettings':tls_client},{'tag':'local-ingress','protocol':'freedom','settings':{'finalRules':[{'action':'allow','network':network,'port':20001,'ip':['127.0.0.1/32']} for network in ['tcp','udp']]+[{'action':'block'}]}}],'routing':{'rules':[{'type':'field','inboundTag':['from-cloud'],'ip':['127.0.0.1'],'port':'20001','outboundTag':'local-ingress'}]}}
 client={'log':{'loglevel':'info'},'inbounds':[{'tag':name,'listen':'127.0.0.1','port':port,'protocol':'socks','settings':{'auth':'noauth','udp':True}} for name,port in [('alice',18080),('bob',18082),('wrong-key',18083)]],'outbounds':[black]+[{'tag':name,'protocol':'shadowsocks','sendThrough':'127.0.0.30','settings':{'servers':[{'address':'127.0.0.10','port':20000,'method':'chacha20-ietf-poly1305','password':password}]}} for name,password in [(x['id'],x['password']) for x in point['clients']]+[('wrong-key','incorrect-fixture-password')]],'routing':{'rules':[{'type':'field','inboundTag':[name],'outboundTag':name} for name in ['alice','bob','wrong-key']]}}
 client['inbounds'].append({'tag':'control','listen':'127.0.0.1','port':18085,'protocol':'socks','settings':{'auth':'noauth','udp':True}})
 direct_client=json.loads(json.dumps(client['outbounds'][1]));direct_client['tag']='control';direct_client['settings']['servers'][0].update({'address':'127.0.0.1','port':20001});client['outbounds'].append(direct_client);client['routing']['rules'].append({'type':'field','inboundTag':['control'],'outboundTag':'control'})
 for name,value in [('cloud',cloud),('bridge',bridge),('ingress',cfg['ingress']),('client',client)]:
  (root/(name+'.json')).write_text(json.dumps(value))
  result=subprocess.run([a.xray,'run','-test','-config',str(root/(name+'.json'))],capture_output=True)
  if result.returncode:
   message=(result.stdout+result.stderr).decode(errors='replace')
   for secret in [identity,point['secrets']['token']]+[c['password'] for c in point['clients']]:message=message.replace(secret,'[redacted]')
   raise RuntimeError(name+': '+message)
 for f in root.iterdir():
  if f.is_file():f.chmod(0o600);os.chown(f,uid.pw_uid,uid.pw_gid)
 def launch(name):
  args=[a.mihomo,'-d',str(root),'-f',str(root/'policy.yaml')] if name=='policy' else [a.xray,'run','-config',str(root/(name+'.json'))]
  child=subprocess.Popen(args,stdout=log,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],env={**os.environ,'SSL_CERT_FILE':str(root/'cert')});children.append(child);processes[name]=child;time.sleep(.15);assert child.poll() is None,name+' exited';return child
 def connect(host,port,client_port=18080,command=1):
  s=socket.create_connection(('127.0.0.1',client_port),timeout=3);s.sendall(b'\x05\x01\x00');assert exact(s,2)==b'\x05\x00';address=b'\x03'+bytes([len(host)])+host.encode() if not host[0].isdigit() else b'\x01'+socket.inet_aton(host);s.sendall(bytes([5,command,0])+address+struct.pack('!H',port));h=exact(s,4);assert h[1]==0;exact(s,{1:4,4:16}.get(h[3],0));reply_port=struct.unpack('!H',exact(s,2))[0];return s,reply_port
 def web(host='allowed.fixture.test',client_port=18080,secure=False,hold=False):
  s,_=connect(host,18481 if secure else 18081,client_port)
  try:
   if secure:s=ssl.create_default_context(cafile=str(root/'cert')).wrap_socket(s,server_hostname=host)
   s.sendall(('GET / HTTP/1.1\r\nHost: '+host+'\r\nConnection: close\r\n\r\n').encode());data=b''
   while True:
    b=s.recv(65535)
    if not b:break
    data+=b
   assert b'200 OK' in data and b'FreedomGate reverse research website' in data
  finally:s.close()
 def udp_echo(client_port=18080):
  ctl,port=connect('0.0.0.0',0,client_port,3)
  with ctl,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
   s.settimeout(3);payload=os.urandom(1024);header=b'\x00\x00\x00\x01'+socket.inet_aton('203.0.113.10')+struct.pack('!H',18084);s.sendto(header+payload,('127.0.0.1',port));assert s.recvfrom(65535)[0][10:]==payload
 def query(tcp):
  q=b'\x24\x11\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00'+b'\x07allowed\x07fixture\x04test\x00\x00\x01\x00\x01'
  if tcp:
   s,_=connect('8.8.8.8',53)
   with s:s.sendall(struct.pack('!H',len(q))+q);result=exact(s,struct.unpack('!H',exact(s,2))[0])
  else:
   ctl,port=connect('0.0.0.0',0,command=3)
   with ctl,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
    s.settimeout(3);s.sendto(b'\x00\x00\x00\x01'+socket.inet_aton('8.8.8.8')+b'\x00\x35'+q,('127.0.0.1',port));result=s.recvfrom(65535)[0][10:]
  assert result[:2]==q[:2] and result[-4:]==socket.inet_aton('203.0.113.10')
 def check(name,fn,expected=True):
  start=time.monotonic();before=http_hits;error=None
  try:fn();ok=True
  except (OSError,AssertionError) as e:ok=False;error=type(e).__name__
  row={'phase':name,'ok':ok,'expected':expected,'expectedOutcome':ok==expected,'seconds':round(time.monotonic()-start,6),'siteRequests':http_hits-before,'errorType':error};rows.append(row);print(json.dumps(row),file=__import__('sys').stderr,flush=True)
  if not expected:assert not ok and http_hits==before,name+' bypassed policy'
  return ok
 def recover(name):
  start=time.monotonic();tries=0;ok=False
  while time.monotonic()-start<30:
   tries+=1
   if check(name+' attempt '+str(tries),web):ok=True;break
   time.sleep(.2)
  rows.append({'phase':name,'ok':ok,'expected':True,'expectedOutcome':ok,'tries':tries,'seconds':round(time.monotonic()-start,6)});assert ok,name+' did not recover'
 def dns_answer(q):return q[:2]+b'\x81\x80\x00\x01\x00\x01\x00\x00\x00\x00'+q[12:]+b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04'+socket.inet_aton('203.0.113.10')
 def dns_udp():
  while True:
   try:q,addr=du.recvfrom(65535);dns_hits['udp']+=1;du.sendto(dns_answer(q),addr)
   except OSError:return
 def dns_tcp():
  while True:
   try:
    s,_=dt.accept()
    with s:q=exact(s,struct.unpack('!H',exact(s,2))[0]);dns_hits['tcp']+=1;b=dns_answer(q);s.sendall(struct.pack('!H',len(b))+b)
   except OSError:return
 site=http.server.ThreadingHTTPServer(('203.0.113.10',18081),Site);secure_site=http.server.ThreadingHTTPServer(('203.0.113.10',18481),Site);tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(root/'cert',root/'key');secure_site.socket=tls.wrap_socket(secure_site.socket,server_side=True)
 du=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);du.bind(('127.0.0.1',25353));dt=socket.socket();dt.bind(('127.0.0.1',25353));dt.listen();echo=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);echo.bind(('203.0.113.10',18084))
 def echoes():
  while True:
   try:b,addr=echo.recvfrom(65535);echo.sendto(b,addr)
   except OSError:return
 exit_listener=None;exit_connections=0
 def exit_relay(client):
  upstream=socket.socket(socket.AF_UNIX)
  try:
   upstream.connect(a.exit_socket)
   while True:
    readable,_,_=__import__('select').select([client,upstream],[],[],5)
    if not readable:return
    for source in readable:
     b=source.recv(65535)
     if not b:return
     (upstream if source is client else client).sendall(b)
  except OSError:pass
  finally:client.close();upstream.close()
 def exits():
  global exit_connections
  while True:
   try:s,_=exit_listener.accept();exit_connections+=1;threading.Thread(target=exit_relay,args=(s,),daemon=True).start()
   except OSError:return
 if a.exit_socket:
  exit_listener=socket.socket();exit_listener.bind(('127.0.0.1',18086));exit_listener.listen();threading.Thread(target=exits,daemon=True).start()
 def public_https():
  s,_=connect('example.com',443)
  with ssl.create_default_context().wrap_socket(s,server_hostname='example.com') as secure:
   secure.sendall(b'GET / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n');data=b''
   while True:
    block=secure.recv(65535)
    if not block:break
    data+=block
   assert b'200 OK' in data and b'Example Domain' in data
 for fn in [site.serve_forever,secure_site.serve_forever,dns_udp,dns_tcp,echoes]:threading.Thread(target=fn,daemon=True).start()
 with (root/'private.log').open('wb') as log:
  try:
   for name in ['policy','ingress','cloud','client','bridge']:launch(name)
   recover('initial connection')
   if not a.public_only:
    assert check('HTTP response',web);assert check('HTTPS verified response',lambda:web(secure=True));assert check('second client HTTP',lambda:web(client_port=18082));check('blocked domain',lambda:web('blocked.fixture.test'),False);check('wrong client key',lambda:web(client_port=18083),False)
    check('UDP echo',udp_echo);check('UDP DNS to home resolver',lambda:query(False));check('TCP DNS to home resolver',lambda:query(True))
    for _ in range(3):
     assert check('HTTP control without reverse',lambda:web(client_port=18085));assert check('HTTP paired reverse',web)
    # Keep a stream open for controller identity evidence, not a fabricated source IP.
    held,_=connect('203.0.113.10',18081);held.sendall(b'GET / HTTP/1.1\r\nHost: allowed.fixture.test\r\n');time.sleep(.3)
    req=urllib.request.Request('http://127.0.0.1:19090/connections',headers={'Authorization':'Bearer fixture-controller'});connections=json.load(urllib.request.urlopen(req))['connections'];metadata=[r['metadata'] for r in connections if r['metadata'].get('inboundUser')=='fg-ap:reverse-fixture:alice'];assert metadata,'Per-key identity missing';identity_evidence={'perKeyIdentityPreserved':True,'sourceIPAtPolicy':list({r.get('sourceIP') for r in metadata}),'originalClientSourceIP':'127.0.0.30','originalSourceIPPreserved':any(r.get('sourceIP')=='127.0.0.30' for r in metadata)};held.close()
    # A cloud-controlled target must not turn the home bridge into unrestricted egress.
    s=socket.create_connection(('127.0.0.10',20009),timeout=3)
    with s:
     check('cloud arbitrary target denied',lambda:(s.sendall(b'GET / HTTP/1.1\r\nHost: allowed.fixture.test\r\n\r\n'),bool(s.recv(1)) or (_ for _ in ()).throw(AssertionError())),False)
    before={n:resource(p) for n,p in processes.items()};start=time.monotonic();peaks={n:r['rssKiB'] for n,r in before.items()}
    for _ in range(20):web();udp_echo();peaks={n:max(peaks[n],resource(p)['rssKiB']) for n,p in processes.items()}
    elapsed=time.monotonic()-start;load={n:{'cpuSeconds':round(resource(p)['cpuSeconds']-before[n]['cpuSeconds'],6),'peakObservedRssKiB':peaks[n]} for n,p in processes.items()}
    stream,_=connect('203.0.113.10',18081);stream.sendall(b'GET / HTTP/1.1\r\nHost: allowed.fixture.test\r\n');time.sleep(.2)
    terminate(processes['bridge']);check('home bridge stopped',web,False);check('existing stream interrupted',lambda:(stream.sendall(b'\r\n'),bool(stream.recv(1)) or (_ for _ in ()).throw(AssertionError())),False);stream.close()
    for negative in ['wrong-uuid','wrong-pin']:
     value=json.loads(json.dumps(bridge))
     if negative=='wrong-uuid':value['outbounds'][1]['settings']['id']='00000000-0000-4000-8000-000000000000'
     else:value['outbounds'][1]['streamSettings']['tlsSettings']['pinnedPeerCertSha256']='ff'*32
     file=root/(negative+'.json');file.write_text(json.dumps(value));file.chmod(0o600);os.chown(file,uid.pw_uid,uid.pw_gid);launch(negative);time.sleep(3);check('reverse '+negative,web,False);terminate(processes[negative])
    launch('bridge');recover('home bridge restarted')
    terminate(processes['cloud']);check('cloud unavailable',web,False);launch('cloud');recover('cloud restarted')
    terminate(processes['ingress']);check('home ingress unavailable',web,False);launch('ingress');recover('home ingress restarted')
    terminate(processes['policy']);check('home policy unavailable',web,False);launch('policy');recover('home policy restarted')
    run('/usr/sbin/nft','-f','-',input=b'add table inet fg_reverse_fixture\nadd chain inet fg_reverse_fixture output { type filter hook output priority 0; policy accept; }\nadd rule inet fg_reverse_fixture output tcp dport 18443 reject with tcp reset\nadd rule inet fg_reverse_fixture output tcp sport 18443 reject with tcp reset\n')
    check('reverse transport interrupted',web,False);run('/usr/sbin/nft','delete','table','inet','fg_reverse_fixture');recover('reverse transport restored')
    assert check('final HTTPS',lambda:web(secure=True));check('final blocked domain',lambda:web('blocked.fixture.test'),False)
   if a.exit_socket:
    assert check('public HTTPS example.com via home policy',public_https)
    blocked=json.loads(run(a.node,'tests/xray-reverse-native-config.mjs',input=json.dumps({'point':point,'options':{**options,'blockExternal':True}}).encode()));terminate(processes['policy']);(root/'policy.yaml').write_text(blocked['policy']);launch('policy');before_exit=exit_connections;check('public example.com home block rule',public_https,False);assert exit_connections==before_exit,'Blocked domain reached external egress'
    terminate(processes['policy']);(root/'policy.yaml').write_text(cfg['policy']);launch('policy');assert check('public HTTPS after rule restored',public_https)
  except BaseException as e:
   failure=type(e).__name__;log.flush();text=(root/'private.log').read_text(errors='replace');
   for secret in [identity,point['secrets']['token']]+[c['password'] for c in point['clients']]:text=text.replace(secret,'[redacted]')
   print(text[-3000:],file=__import__('sys').stderr)
  finally:
   for child in children:terminate(child)
   subprocess.run(['/usr/sbin/nft','delete','table','inet','fg_reverse_fixture'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
   if exit_listener:exit_listener.close()
   site.shutdown();secure_site.shutdown();site.server_close();secure_site.server_close();du.close();dt.close();echo.close()
 print(json.dumps({'task':'FG-51.6','failure':failure,'xrayVersion':run(a.xray,'version').decode().splitlines()[0],'mihomoVersion':run(a.mihomo,'-v').decode().splitlines()[0],'binarySha256':{'xray':hashlib.sha256(pathlib.Path(a.xray).read_bytes()).hexdigest(),'mihomo':hashlib.sha256(pathlib.Path(a.mihomo).read_bytes()).hexdigest()},'architecture':__import__('platform').machine(),'variant':'VLESS account reverse over TLS, opaque Shadowsocks forwarding','rows':rows,'identity':locals().get('identity_evidence'),'homeDnsRequests':dns_hits,'load':{'requests':20 if 'elapsed' in locals() else 0,'seconds':locals().get('elapsed'),'resources':locals().get('load')},'childrenReaped':all(p.poll() is not None for p in children),'productionConfigurationRead':False,'publicTraffic':bool(a.exit_socket),'externalEgressConnections':exit_connections,'credentialsExported':False},indent=2))
if failure:raise SystemExit(1)
