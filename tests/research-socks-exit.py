"""Explicit optional test egress through the host's existing loopback SOCKS port.
Private filesystem socket only; never changes routes, firewall or production config.
The caller owns a 0700 directory and removes it after this bounded process exits.
"""
import argparse,os,pathlib,select,socket,threading,time
p=argparse.ArgumentParser();p.add_argument('--socket',required=True);p.add_argument('--port',type=int,default=7890);p.add_argument('--seconds',type=int,default=240);a=p.parse_args();path=pathlib.Path(a.socket);assert path.parent.stat().st_mode&0o077==0,'A private directory is required';server=socket.socket(socket.AF_UNIX);server.bind(str(path));path.chmod(0o600);server.listen();server.settimeout(.5);stop=time.monotonic()+a.seconds

def relay(client):
 upstream=None
 try:
  upstream=socket.create_connection(('127.0.0.1',a.port),timeout=5);client.setblocking(False);upstream.setblocking(False)
  while time.monotonic()<stop:
   ready,_,_=select.select([client,upstream],[],[],.5)
   for source in ready:
    b=source.recv(65536)
    if not b:return
    destination=upstream if source is client else client;destination.settimeout(5);destination.sendall(b);destination.setblocking(False)
 except OSError:pass
 finally:
  client.close()
  if upstream:upstream.close()
try:
 while time.monotonic()<stop:
  try:client,_=server.accept();threading.Thread(target=relay,args=(client,),daemon=True).start()
  except socket.timeout:pass
finally:server.close();path.unlink(missing_ok=True)
