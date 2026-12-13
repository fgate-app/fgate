"""Owned H2 TrustTunnel WAN data check, launched in an empty client netns.
The only permitted endpoint stream is an operator-supplied private UNIX relay.
"""
import argparse,hashlib,http.client,json,os,pathlib,pwd,select,signal,socket,ssl,struct,subprocess,tempfile,threading,time
from native_proxy_fixture import exact,reply,terminate,resource
p=argparse.ArgumentParser();p.add_argument('--client',required=True);p.add_argument('--settings',required=True);p.add_argument('--relay',required=True);p.add_argument('--label',choices=['direct-uplink','control-gateway'],required=True);a=p.parse_args()
assert os.geteuid()==0 and pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Use root in unshare -n'
assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
assert a.relay.startswith('/var/tmp/fg-trust-')
user=pwd.getpwnam('freedomgate');rows=[];stop=threading.Event();client=None
with tempfile.TemporaryDirectory(prefix='fg-trust-wan-',dir='/var/tmp') as directory:
 base=pathlib.Path(directory);os.chown(base,user.pw_uid,user.pw_gid);config=base/'client.toml';settings=pathlib.Path(a.settings).read_text();config.write_text(settings);config.chmod(0o600);os.chown(config,user.pw_uid,user.pw_gid)
 import tomllib
 cert=tomllib.loads(settings)['endpoint']['certificate'];(base/'cert.pem').write_text(cert);(base/'cert.pem').chmod(0o644)
 sockets=set();lock=threading.Lock();front=socket.socket();front.bind(('127.0.0.1',18443));front.listen(8);front.settimeout(.2)
 def bridge(conn):
  peer=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
  try:
   peer.settimeout(8);peer.connect(a.relay)
   with lock:sockets.add(peer)
   while not stop.is_set():
    ready,_,_=select.select([conn,peer],[],[],1)
    for source in ready:
     data=source.recv(65536)
     if not data:return
     (peer if source is conn else conn).sendall(data)
  except OSError:pass
  finally:
   with lock:sockets.discard(conn);sockets.discard(peer)
   conn.close();peer.close()
 def serve():
  while not stop.is_set():
   try:
    conn,_=front.accept()
    with lock:sockets.add(conn)
    threading.Thread(target=bridge,args=(conn,),daemon=True).start()
   except socket.timeout:continue
   except OSError:return
 threading.Thread(target=serve,daemon=True).start()
 def socks(command,port):
  conn=socket.create_connection(('127.0.0.1',18080),timeout=8);conn.sendall(b'\x05\x01\x00');assert exact(conn,2)==b'\x05\x00';conn.sendall(bytes([5,command,0,1])+socket.inet_aton('0.0.0.0' if command==3 else '203.0.113.2')+struct.pack('!H',port));return conn,reply(conn)
 def https(upload=False):
  conn,_=socks(1,18444);context=ssl.create_default_context(cafile=str(base/'cert.pem'));payload=os.urandom(262144) if upload else b''
  with context.wrap_socket(conn,server_hostname='origin.fixture.test') as secure:
   secure.sendall((('POST' if upload else 'GET')+' / HTTP/1.1\r\nHost: origin.fixture.test\r\nContent-Length: '+str(len(payload))+'\r\nConnection: close\r\n\r\n').encode()+payload);response=http.client.HTTPResponse(secure);response.begin();data=response.read();assert response.status==200 and data==(hashlib.sha256(payload).hexdigest().encode() if upload else bytes(range(256))*4096)
 def dns():
  control,port=socks(3,0)
  with control,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
   sock.settimeout(8);query=b'\x71\x31\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x06origin\x07fixture\x04test\x00\x00\x01\x00\x01';header=b'\0\0\0\1'+socket.inet_aton('203.0.113.2')+struct.pack('!H',15353);sock.sendto(header+query,('127.0.0.1',port));data=sock.recv(4096)[10:];assert data[:2]==query[:2] and data.endswith(socket.inet_aton('203.0.113.2'))
 with open(base/'private.log','wb') as log:
  try:
   client=subprocess.Popen([a.client,'-c',str(config)],cwd=base,stdout=log,stderr=log,user=user.pw_uid,group=user.pw_gid,extra_groups=[])
   for _ in range(60):
    if client.poll() is not None:break
    try:
     with socket.create_connection(('127.0.0.1',18080),timeout=.1):break
    except OSError:time.sleep(.1)
   deadline=time.monotonic()+30;bootstrap=False
   while client.poll() is None and time.monotonic()<deadline:
    if 'Successfully connected to endpoint' in (base/'private.log').read_text(errors='replace'):bootstrap=True;break
    time.sleep(.1)
   for label,fn in [('HTTPS download 1MiB',https),('HTTPS upload 256KiB',lambda:https(True)),('DNS through H2 tunnel',dns)]:
    start=time.monotonic()
    try:
     if not bootstrap:raise OSError('Endpoint did not become ready')
     fn();state='ok'
    except (OSError,AssertionError):state='failed' if bootstrap else 'skipped'
    rows.append({'name':label,'state':state,'seconds':round(time.monotonic()-start,3)})
   samples=resource(client) if client.poll() is None else None
   exit_code=client.poll();diagnostic=(base/'private.log').read_text(errors='replace')
   private=tomllib.loads(settings)['endpoint']
   for key in ('username','password','certificate'):diagnostic=diagnostic.replace(private[key],'[redacted]')
   errors=sorted(set(code for code in ['Failed to ping location','Number of connection attempts exceeded'] if code in diagnostic))
  finally:
   terminate(client);stop.set();front.close()
   with lock:
    for sock in sockets:sock.close()
print(json.dumps({'task':'FG-CIRC-20261212.1','path':a.label,'protocol':'http2','endpointReady':bootstrap,'clientExitCode':exit_code,'startupErrors':errors,'cases':rows,'outcome':'ok' if all(row['state']=='ok' for row in rows) else 'failed','clientResources':samples,'clientNamespace':'only lo, origin is not assigned locally','noDirectFallbackPossible':True,'publicTraffic':'owned TLS endpoint only','credentialsRemoved':True},indent=2))
