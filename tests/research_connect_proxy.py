"""Small CONNECT-only owned-fixture proxy, explicit destinations, no direct reserve."""
import base64,select,socket,threading
class ResearchConnectProxy:
 def __init__(self,host,port,targets,credentials=None):
  self.targets=set(targets);self.credentials=credentials;self.denied=False;self.requests=0;self.opened=0;self.sockets=set();self.lock=threading.Lock();self.server=socket.socket();self.server.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);self.server.bind((host,port));self.server.listen();self.closed=False;threading.Thread(target=self.accept,daemon=True).start()
 def accept(self):
  while not self.closed:
   try:s,_=self.server.accept();threading.Thread(target=self.serve,args=(s,),daemon=True).start()
   except OSError:return
 def serve(self,s):
  upstream=None
  with self.lock:self.sockets.add(s)
  try:
   s.settimeout(5);header=b''
   while not header.endswith(b'\r\n\r\n'):
    b=s.recv(1)
    if not b:return
    header+=b
    if len(header)>8192:return
   self.requests+=1;lines=header.decode('latin1').split('\r\n');method,target,_=lines[0].split(' ');host,port=target.rsplit(':',1)
   if self.credentials:
    expected='Basic '+base64.b64encode(self.credentials.encode()).decode();auth=next((line.split(':',1)[1].strip() for line in lines[1:] if line.lower().startswith('proxy-authorization:')),None)
    if auth!=expected:s.sendall(b'HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n');return
   if self.denied or method!='CONNECT' or (host,int(port)) not in self.targets:s.sendall(b'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');return
   upstream=socket.create_connection((host,int(port)),timeout=4)
   with self.lock:self.sockets.add(upstream)
   self.opened+=1;s.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
   while not self.closed:
    ready,_,_=select.select([s,upstream],[],[],.5)
    for source in ready:
     b=source.recv(65535)
     if not b:return
     (upstream if source is s else s).sendall(b)
  except (OSError,ValueError):pass
  finally:
   with self.lock:self.sockets.discard(s);self.sockets.discard(upstream)
   s.close()
   if upstream:upstream.close()
 def disconnect(self):
  with self.lock:values=list(self.sockets)
  for s in values:
   try:s.shutdown(socket.SHUT_RDWR)
   except OSError:pass
   s.close()
 def close(self):self.closed=True;self.server.close();self.disconnect()
