"""Bounded fixed-target stream bridge for owned TrustTunnel experiments only.
--listen-tcp exposes an authenticated TLS backend; --listen-unix uses a physical
uplink bound socket for the direct control. Never changes routes or firewall.
"""
import argparse,json,os,pathlib,select,signal,socket,threading,time
p=argparse.ArgumentParser();p.add_argument('--listen-tcp',type=int);p.add_argument('--backend-unix');p.add_argument('--listen-unix');p.add_argument('--target');p.add_argument('--port',type=int);p.add_argument('--interface');p.add_argument('--stats');p.add_argument('--lease',type=int,default=900);a=p.parse_args()
assert 1<=a.lease<=1800
listener=socket.socket(socket.AF_INET if a.listen_tcp else socket.AF_UNIX,socket.SOCK_STREAM)
if a.listen_tcp:
 assert a.backend_unix and a.backend_unix.startswith('/var/tmp/fg-trust-');listener.bind(('0.0.0.0',a.listen_tcp))
else:
 assert a.listen_unix.startswith('/var/tmp/fg-trust-') and a.interface and a.target and a.port
 pathlib.Path(a.listen_unix).unlink(missing_ok=True);listener.bind(a.listen_unix);os.chmod(a.listen_unix,0o600)
listener.listen(8);listener.settimeout(.2);sockets=set();lock=threading.Lock();stopped=threading.Event();counts={'clientBytes':0,'endpointBytes':0}
def stop(*_):stopped.set()
signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
def bridge(client):
 peer=None
 try:
  if a.listen_tcp:peer=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);peer.settimeout(8);peer.connect(a.backend_unix)
  else:
   peer=socket.socket();peer.settimeout(8);peer.setsockopt(socket.SOL_SOCKET,socket.SO_MARK,0x40000000);peer.setsockopt(socket.SOL_SOCKET,socket.SO_BINDTODEVICE,a.interface.encode()+b'\0');peer.connect((a.target,a.port))
  with lock:sockets.add(peer)
  while not stopped.is_set():
   ready,_,_=select.select([client,peer],[],[],1)
   for source in ready:
    data=source.recv(65536)
    if not data:return
    counts['clientBytes' if source is client else 'endpointBytes']+=len(data)
    (peer if source is client else client).sendall(data)
 except OSError:pass
 finally:
  with lock:sockets.discard(client);sockets.discard(peer)
  client.close()
  if peer:peer.close()
try:
 end=time.monotonic()+a.lease
 while not stopped.is_set() and time.monotonic()<end:
  try:
   client,_=listener.accept()
   with lock:
    if len(sockets)>=16:client.close();continue
    sockets.add(client)
   threading.Thread(target=bridge,args=(client,),daemon=True).start()
  except socket.timeout:continue
finally:
 stopped.set();listener.close()
 with lock:
  for sock in sockets:sock.close()
 if a.stats:
  assert a.stats.startswith('/var/tmp/fg-trust-');pathlib.Path(a.stats).write_text(json.dumps({**counts,'physicalUplinkBound':bool(a.interface),'mark':0x40000000 if a.interface else None}))
 if a.listen_unix:pathlib.Path(a.listen_unix).unlink(missing_ok=True)
