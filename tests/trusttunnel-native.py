"""Official TrustTunnel client/server acceptance. Root, empty Linux netns only.
No production routes, configuration or public traffic; binaries are supplied/verified.
"""
import argparse,hashlib,http.client,http.server,json,os,pathlib,pwd,secrets,socket,ssl,struct,subprocess,tempfile,threading,time,select,signal
from native_proxy_fixture import run,exact,reply,counts,tcp_loop,udp_loop,terminate,resource

def client_config(host,address,username,password,certificate,protocol,port=18080):
 return '\n'.join(['loglevel = "info"','vpn_mode = "general"','killswitch_enabled = true','exclusions = []','exclusions_preresolve_enabled = false','[endpoint]','hostname = '+json.dumps(host),'addresses = '+json.dumps([address]),'has_ipv6 = false','username = '+json.dumps(username),'password = '+json.dumps(password),'certificate = '+json.dumps(certificate),'skip_verification = false','upstream_protocol = '+json.dumps(protocol),'tls_profile = "chrome"','anti_dpi = false','dns_upstreams = ["tcp://203.0.113.2:15353"]','[listener.socks]','address = "127.0.0.1:'+str(port)+'"',''])

def socks(command,port):
 conn=socket.create_connection(('127.0.0.1',18080),timeout=4);conn.sendall(b'\x05\x01\x00');assert exact(conn,2)==b'\x05\x00'
 conn.sendall(bytes([5,command,0,1])+socket.inet_aton('0.0.0.0' if command==3 else '203.0.113.2')+struct.pack('!H',port));return conn,reply(conn)

def main():
 p=argparse.ArgumentParser();p.add_argument('--server',required=True);p.add_argument('--client',required=True);p.add_argument('--client-user',default='freedomgate');p.add_argument('--server-user',default='nobody');p.add_argument('--protocol',choices=['http2','http3'],default='http2');p.add_argument('--serve-unix');p.add_argument('--settings-out');a=p.parse_args()
 assert os.geteuid()==0 and pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Use root in unshare -n'
 assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
 client_user=pwd.getpwnam(a.client_user);server_user=pwd.getpwnam(a.server_user);assert client_user.pw_uid!=server_user.pw_uid
 run('ip','addr','add','203.0.113.2/32','dev','lo')
 rows=[];origin={'download':0,'upload':0,'dns':0};server=client=None;binary_payload=bytes(range(256))*4096
 class Origin(http.server.BaseHTTPRequestHandler):
  def log_message(self,*args):pass
  def do_GET(self):
   origin['download']+=len(binary_payload);self.send_response(200);self.send_header('Content-Length',str(len(binary_payload)));self.end_headers();self.wfile.write(binary_payload)
  def do_POST(self):
   size=int(self.headers.get('Content-Length','0'));assert size<=1048576;data=self.rfile.read(size);origin['upload']+=len(data);answer=hashlib.sha256(data).hexdigest().encode();self.send_response(200);self.send_header('Content-Length',str(len(answer)));self.end_headers();self.wfile.write(answer)
 def dns_reply(packet):
  end=12
  while packet[end]:end+=packet[end]+1
  end+=5;origin['dns']+=1
  return packet[:2]+b'\x81\x80'+packet[4:6]+b'\x00\x01\x00\x00\x00\x00'+packet[12:end]+b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x00\x00\x04'+socket.inet_aton('203.0.113.2')
 def dns_udp(sock):
  while True:
   try:data,peer=sock.recvfrom(4096);sock.sendto(dns_reply(data),peer)
   except OSError:return
 def dns_tcp(sock):
  while True:
   try:
    conn,_=sock.accept()
    with conn:
     data=exact(conn,struct.unpack('!H',exact(conn,2))[0]);reply=dns_reply(data);conn.sendall(struct.pack('!H',len(reply))+reply)
   except OSError:return
 with tempfile.TemporaryDirectory(prefix='fg-trust-native-',dir='/var/tmp') as directory:
  base=pathlib.Path(directory);base.chmod(0o711)
  for role,user in [('server',server_user),('client',client_user)]:
   folder=base/role;folder.mkdir(mode=0o700);os.chown(folder,user.pw_uid,user.pw_gid)
  run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=trust.fixture.test','-addext','subjectAltName=DNS:trust.fixture.test,DNS:origin.fixture.test','-keyout',str(base/'server/key.pem'),'-out',str(base/'cert.pem'))
  (base/'cert.pem').chmod(0o644);username='fixture';password=secrets.token_hex(24);cert=(base/'cert.pem').read_text()
  (base/'server/credentials.toml').write_text('[[client]]\nusername = '+json.dumps(username)+'\npassword = '+json.dumps(password)+'\n')
  (base/'server/hosts.toml').write_text('[[main_hosts]]\nhostname = "trust.fixture.test"\ncert_chain_path = '+json.dumps(str(base/'cert.pem'))+'\nprivate_key_path = '+json.dumps(str(base/'server/key.pem'))+'\n')
  (base/'server/vpn.toml').write_text('listen_address = "127.0.0.1:18443"\nipv6_available = false\nallow_private_network_connections = true\ncredentials_file = '+json.dumps(str(base/'server/credentials.toml'))+'\n[listen_protocols.http2]\n[listen_protocols.quic]\n')
  for f in (base/'server').iterdir():f.chmod(0o600);os.chown(f,server_user.pw_uid,server_user.pw_gid)
  with open(base/'private.log','wb') as log,socket.socket() as t,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as u,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as du,socket.socket() as dt:
   origin_server=http.server.ThreadingHTTPServer(('203.0.113.2',18444),Origin);tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(base/'cert.pem',base/'server/key.pem');origin_server.socket=tls.wrap_socket(origin_server.socket,server_side=True);threading.Thread(target=origin_server.serve_forever,daemon=True).start()
   for sock,port,fn in [(t,18091,tcp_loop),(u,18092,udp_loop),(du,15353,dns_udp),(dt,15353,dns_tcp)]:
    sock.bind(('203.0.113.2',port))
    if sock.type==socket.SOCK_STREAM:sock.listen()
    threading.Thread(target=fn,args=(sock,),daemon=True).start()
   rule='table inet fg_trust_native {\n chain output {\n type filter hook output priority 0; policy accept;\n meta skuid '+str(client_user.pw_uid)+' ip daddr 203.0.113.2 reject\n meta skuid '+str(client_user.pw_uid)+' '+('tcp' if a.protocol=='http3' else 'udp')+' dport 18443 reject\n }\n}\n';run('nft','-f','-',input=rule.encode())
   def launch_server():
    child=subprocess.Popen([a.server,str(base/'server/vpn.toml'),str(base/'server/hosts.toml')],cwd=base/'server',stdout=log,stderr=log,user=server_user.pw_uid,group=server_user.pw_gid,extra_groups=[]);time.sleep(.25);assert child.poll() is None,'Endpoint exited';return child
   def launch_client(bad_password=False,bad_certificate=False):
    config=base/'client/client.toml';config.write_text(client_config('wrong.fixture.test' if bad_certificate else 'trust.fixture.test','127.0.0.1:18443',username,'wrong' if bad_password else password,cert,a.protocol));config.chmod(0o600);os.chown(config,client_user.pw_uid,client_user.pw_gid)
    child=subprocess.Popen([a.client,'-c',str(config)],cwd=base/'client',stdout=log,stderr=log,user=client_user.pw_uid,group=client_user.pw_gid,extra_groups=[])
    for _ in range(60):
     if child.poll() is not None:
      if bad_password or bad_certificate:return child
      raise RuntimeError('Client exited')
     try:
      with socket.create_connection(('127.0.0.1',18080),timeout=.1):return child
     except OSError:time.sleep(.1)
    raise RuntimeError('SOCKS listener unavailable')
   def tcp():
    conn,_=socks(1,18091)
    with conn:payload=os.urandom(65536);conn.sendall(payload);assert exact(conn,len(payload))==payload
   def https(upload=False):
    conn,_=socks(1,18444);context=ssl.create_default_context(cafile=str(base/'cert.pem'));secure=context.wrap_socket(conn,server_hostname='origin.fixture.test');payload=os.urandom(262144) if upload else b''
    with secure:
     secure.sendall((('POST' if upload else 'GET')+' / HTTP/1.1\r\nHost: origin.fixture.test\r\nContent-Length: '+str(len(payload))+'\r\nConnection: close\r\n\r\n').encode()+payload);response=http.client.HTTPResponse(secure);response.begin();body=response.read();assert response.status==200;assert body==(hashlib.sha256(payload).hexdigest().encode() if upload else binary_payload)
   def udp(dns=False):
    control,port=socks(3,0)
    with control,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
     sock.settimeout(4);payload=b'\x61\x31\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x06origin\x07fixture\x04test\x00\x00\x01\x00\x01' if dns else os.urandom(1024);header=b'\0\0\0\1'+socket.inet_aton('203.0.113.2')+struct.pack('!H',15353 if dns else 18092);sock.sendto(header+payload,('127.0.0.1',port));reply=sock.recv(65536)[10:];assert reply.endswith(socket.inet_aton('203.0.113.2')) and reply[:2]==payload[:2] if dns else reply==payload
   def snapshot():return {**origin,**counts}
   def check(name,fn,works=True):
    before=snapshot();start=time.monotonic()
    try:fn();ok=True
    except (OSError,AssertionError):ok=False
    assert ok==works,name+': unexpected result'
    after=snapshot()
    if not works:assert after==before,name+': bypass reached origin'
    rows.append({'name':name,'expected':'success' if works else 'failure','passed':True,'seconds':round(time.monotonic()-start,3),'originDelta':{k:after[k]-before[k] for k in before}})
   def reconnect():
    end=time.monotonic()+15
    while True:
     try:tcp();return
     except (OSError,AssertionError):
      if time.monotonic()>end:raise
      time.sleep(.3)
   try:
    if a.serve_unix:
     assert a.settings_out and a.serve_unix.startswith('/var/tmp/fg-trust-') and a.settings_out.startswith('/var/tmp/fg-trust-')
     server=launch_server();path=pathlib.Path(a.serve_unix);path.unlink(missing_ok=True);listener=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);listener.bind(str(path));path.chmod(0o600);listener.listen(8);listener.settimeout(.2)
     settings=pathlib.Path(a.settings_out);settings.write_text(client_config('trust.fixture.test','127.0.0.1:18443',username,password,cert,'http2'));settings.chmod(0o600)
     def interrupt(*_):raise InterruptedError('Fixture stopped')
     signal.signal(signal.SIGTERM,interrupt)
     def bridge(conn):
      with conn,socket.create_connection(('127.0.0.1',18443),timeout=5) as peer:
       conn.settimeout(20);peer.settimeout(20)
       try:
        while True:
         ready,_,_=select.select([conn,peer],[],[],20)
         if not ready:return
         for source in ready:
          data=source.recv(65536)
          if not data:return
          (peer if source is conn else conn).sendall(data)
       except OSError:return
     print(json.dumps({'state':'ready','mode':'private-unix-backend','isolated':True}),flush=True)
     try:
      end=time.monotonic()+900
      while time.monotonic()<end:
       try:conn,_=listener.accept();threading.Thread(target=bridge,args=(conn,),daemon=True).start()
       except socket.timeout:continue
     except InterruptedError:pass
     finally:listener.close();path.unlink(missing_ok=True);settings.unlink(missing_ok=True)
     return
    server=launch_server();client=launch_client();reconnect();pid=client.pid
    check('TCP echo payload',tcp);check('verified HTTPS 1MiB download',https);check('verified HTTPS 256KiB upload',lambda:https(True));check('UDP payload',udp);check('DNS through UDP tunnel',lambda:udp(True));samples={'client':resource(client),'server':resource(server)}
    run('nft','-f','-',input='add chain inet fg_trust_native transport { type filter hook output priority 1; policy accept; }\nadd rule inet fg_trust_native transport meta skuid '+str(client_user.pw_uid)+' udp dport 18443 reject\n',text=True)
    try:
     check('outer UDP blocked TCP',tcp,a.protocol=='http2');check('outer UDP blocked inner UDP',udp,a.protocol=='http2')
    finally:run('nft','flush','chain','inet','fg_trust_native','transport')
    check('outer UDP restored same-process recovery',reconnect)
    terminate(server);check('stopped endpoint does not leak TCP directly',tcp,False);check('stopped endpoint does not leak UDP directly',udp,False);server=launch_server();check('same process reconnects TCP',reconnect);check('same process reconnects DNS',lambda:udp(True));assert client.pid==pid
    terminate(client);client=launch_client(bad_password=True);check('invalid credentials reject TCP',tcp,False);check('invalid credentials reject UDP',udp,False)
    terminate(client);client=launch_client(bad_certificate=True);check('wrong TLS identity rejects TCP',tcp,False)
   except BaseException:
    log.flush();import sys;print((base/'private.log').read_text(errors='replace').replace(password,'[redacted]')[-5000:],file=sys.stderr);raise
   finally:
    terminate(client);terminate(server);origin_server.shutdown();run('nft','delete','table','inet','fg_trust_native')
 report={'task':'FG-CIRC-20261212.1','architecture':os.uname().machine,'transport':a.protocol,'otherOuterTransportBlocked':True,'cases':rows,'resources':samples,'serverVersion':run(a.server,'--version').decode().strip(),'clientVersion':run(a.client,'--version').decode().strip(),'serverSha256':hashlib.sha256(pathlib.Path(a.server).read_bytes()).hexdigest(),'clientSha256':hashlib.sha256(pathlib.Path(a.client).read_bytes()).hexdigest(),'listener':'loopback SOCKS5 TCP and UDP','tlsVerification':True,'clientDirectToOriginBlocked':True,'productionStateChanged':False,'publicTraffic':False,'ephemeralFilesRemoved':True};print(json.dumps(report,indent=2))
if __name__=='__main__':main()
