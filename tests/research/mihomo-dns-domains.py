#!/usr/bin/env python3
"""Isolated loopback-only probe: real mihomo, controlled DNS and SOCKS/HTTP bridges.
Does not load production configuration or contact public gateways. No TUN capture.
"""
import argparse,hashlib,json,pathlib,queue,socket,socketserver,ssl,struct,subprocess,tempfile,threading,time

def read(sock,count):
 data=b''
 while len(data)<count:
  part=sock.recv(count-len(data))
  if not part:raise EOFError()
  data+=part
 return data

def port():
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));return sock.getsockname()[1]

class Dns(socketserver.BaseRequestHandler):
 def handle(self):
  data,sock=self.request;offset=12;parts=[]
  while data[offset]:
   size=data[offset];parts.append(data[offset+1:offset+1+size].decode());offset+=size+1
  end=offset+5;name='.'.join(parts);kind=struct.unpack('!H',data[offset+1:offset+3])[0]
  self.server.queries.append(name)
  answer=kind==1 and not name.startswith('missing.')
  flags=0x8180 if not name.startswith('missing.') else 0x8183
  reply=data[:2]+struct.pack('!HHHHH',flags,1,int(answer),0,0)+data[12:end]
  if answer:reply+=b'\xc0\x0c'+struct.pack('!HHIH',1,1,60,4)+socket.inet_aton('203.0.113.9')
  sock.sendto(reply,self.client_address)

class Bridge(socketserver.BaseRequestHandler):
 def handle(self):
  sock=self.request;sock.settimeout(4)
  try:
   if self.server.transport=='socks5':
    version,count=read(sock,2);read(sock,count);sock.sendall(b'\x05\x00')
    version,command,zero,kind=read(sock,4)
    host=read(sock,read(sock,1)[0]).decode() if kind==3 else socket.inet_ntop(socket.AF_INET if kind==1 else socket.AF_INET6,read(sock,4 if kind==1 else 16))
    target_port=struct.unpack('!H',read(sock,2))[0];self.server.observed.put({'host':host,'port':target_port,'addressType':kind})
    sock.sendall(b'\x05\x00\x00\x01\x7f\x00\x00\x01\x00\x00')
   else:
    header=b''
    while b'\r\n\r\n' not in header:header+=read(sock,1)
    target=header.split(b' ')[1].decode();self.server.observed.put({'host':target.rsplit(':',1)[0],'port':int(target.rsplit(':',1)[1]),'addressType':'CONNECT'})
    sock.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
   sock.recv(8192);sock.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 7\r\nConnection: close\r\n\r\nfixture')
  except (OSError,EOFError):pass

class Tcp(socketserver.ThreadingTCPServer):
 allow_reuse_address=True;daemon_threads=True


def query(port,name):
 data=struct.pack('!HHHHHH',1234,0x100,1,0,0,0)+b''.join(bytes([len(p)])+p.encode() for p in name.split('.'))+b'\0'+struct.pack('!HH',1,1)
 with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
  sock.settimeout(3);sock.sendto(data,('127.0.0.1',port));reply=sock.recv(4096)
 return socket.inet_ntoa(reply[-4:]) if struct.unpack('!H',reply[6:8])[0] else None


def connect(port,host,domain=False,protocol="http"):
 payload=b'GET / HTTP/1.1\r\nHost: alpha.fixture.test\r\nConnection: close\r\n\r\n'
 target_port=443 if protocol=='tls' else 80
 if protocol=='tls':
  incoming,outgoing=ssl.MemoryBIO(),ssl.MemoryBIO();tls=ssl.create_default_context().wrap_bio(incoming,outgoing,server_side=False,server_hostname='alpha.fixture.test')
  try:tls.do_handshake()
  except ssl.SSLWantReadError:pass
  payload=outgoing.read()
 elif protocol=='opaque':payload=b'FG-OPAQUE-FIXTURE\n'
 with socket.create_connection(('127.0.0.1',port),timeout=4) as sock:
  sock.sendall(b'\x05\x01\x00');assert read(sock,2)==b'\x05\x00'
  address=b'\x03'+bytes([len(host)])+host.encode() if domain else b'\x01'+socket.inet_aton(host)
  sock.sendall(b'\x05\x01\x00'+address+struct.pack('!H',target_port)+payload)
  response=b''
  while True:
   part=sock.recv(8192)
   if not part:break
   response+=part
  assert b'fixture' in response


def main():
 parser=argparse.ArgumentParser();parser.add_argument('--binary',required=True);args=parser.parse_args()
 report={'engine':subprocess.check_output([args.binary,'-v'],text=True).splitlines()[0],'binarySha256':hashlib.sha256(pathlib.Path(args.binary).read_bytes()).hexdigest(),'productionChanged':False,'tlsScope':'ClientHello recognition only; fixture does not perform a TLS handshake','inbound':'SOCKS with literal destination IP; not a TUN integration test','results':[]}
 dns=socketserver.ThreadingUDPServer(('127.0.0.1',0),Dns);dns.queries=[];threading.Thread(target=dns.serve_forever,daemon=True).start()
 try:
  with tempfile.TemporaryDirectory(prefix='fg-dns-domains-') as folder:
   for transport in ['http','socks5']:
    for mode,sniff,scenario in [('redir-host',False,'explicit-domain'),('redir-host',False,'single-mapping'),('redir-host',False,'shared-ip'),('redir-host',True,'shared-ip'),('redir-host',True,'no-mapping'),('redir-host',False,'dns-failure'),('redir-host',True,'shared-ip-tls'),('redir-host',True,'shared-ip-opaque'),('redir-host',True,'no-mapping-opaque'),('redir-host',False,'no-mapping'),('fake-ip',False,'shared-ip'),('fake-ip',False,'dns-failure')]:
     bridge=Tcp(('127.0.0.1',0),Bridge);bridge.transport=transport;bridge.observed=queue.Queue();threading.Thread(target=bridge.serve_forever,daemon=True).start();child=None
     try:
      case=pathlib.Path(folder)/str(len(report['results']));case.mkdir();mixed,dns_port=port(),port()
      config={'mixed-port':mixed,'allow-lan':False,'bind-address':'127.0.0.1','mode':'rule','log-level':'silent','tun':{'enable':False},'dns':{'enable':True,'listen':'127.0.0.1:'+str(dns_port),'enhanced-mode':mode,'ipv6':False,'use-hosts':False,'fake-ip-range':'198.18.0.1/16','nameserver':['udp://127.0.0.1:'+str(dns.server_address[1])]},'proxies':[{'name':'fixture','type':transport,'server':'127.0.0.1','port':bridge.server_address[1],'udp':False}],'rules':['MATCH,fixture']}
      if sniff:config['sniffer']={'enable':True,'force-dns-mapping':True,'parse-pure-ip':True,'override-destination':True,'sniff':{'HTTP':{'ports':[80]},'TLS':{'ports':[443]}}}
      file=case/'config.json';file.write_text(json.dumps(config));log=open(case/'log','w');child=subprocess.Popen([args.binary,'-d',str(case),'-f',str(file)],stdout=log,stderr=log)
      for attempt in range(100):
       if child.poll() is not None:raise RuntimeError((case/'log').read_text())
       try:
        with socket.create_connection(('127.0.0.1',mixed),timeout=.1):break
       except OSError:time.sleep(.05)
      if scenario=='explicit-domain':target='alpha.fixture.test';connect(mixed,target,True)
      elif scenario.startswith('no-mapping'):target='203.0.113.10';connect(mixed,target,protocol='opaque' if scenario.endswith('opaque') else 'http')
      elif scenario=='dns-failure':
       target=query(dns_port,'missing.fixture.test')
       if target:connect(mixed,target)
      else:
       target=query(dns_port,'alpha.fixture.test');assert target
       if scenario.startswith('shared-ip'):query(dns_port,'beta.fixture.test')
       connect(mixed,target,protocol='tls' if scenario.endswith('tls') else 'opaque' if scenario.endswith('opaque') else 'http')
      observed=bridge.observed.get(timeout=1) if target else None
      report['results'].append({'transport':transport,'mode':mode,'sniffer':sniff,'scenario':scenario,'clientAddress':target,'bridgeReceived':observed})
     finally:
      if child:child.terminate();child.wait(timeout=5)
      bridge.shutdown();bridge.server_close()
   report['dnsQueries']=dns.queries
 finally:dns.shutdown();dns.server_close()
 for result in report['results']:
  scenario=result['scenario'];observed=result['bridgeReceived'];expected='alpha.fixture.test'
  if scenario=='dns-failure':expected='missing.fixture.test' if result['mode']=='fake-ip' else None
  elif scenario=='shared-ip' and result['mode']=='redir-host' and not result['sniffer'] or scenario=='shared-ip-opaque':expected='beta.fixture.test'
  elif scenario=='no-mapping' and not result['sniffer'] or scenario=='no-mapping-opaque':expected='203.0.113.10'
  assert (observed['host'] if observed else None)==expected,result
 report['checksPassed']=len(report['results'])
 print(json.dumps(report,indent=2))

if __name__=='__main__':main()
