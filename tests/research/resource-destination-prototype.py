"""Research only: numeric destination binding, never imported by production."""
import ipaddress,http.client,ssl,socket,threading,tempfile,pathlib,subprocess,unittest,urllib.parse
V4=[ipaddress.ip_network(value) for value in ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']]
V6=[ipaddress.ip_network(value) for value in ['2001::/23','2001:db8::/32','2002::/16','3fff::/20']]
def public(value):
 try:
  if '%' in value:return False
  address=ipaddress.ip_address(value)
  if address.version==6 and address.ipv4_mapped:return public(str(address.ipv4_mapped))
  return not any(address in network for network in V4) if address.version==4 else address in ipaddress.ip_network('2000::/3') and not any(address in network for network in V6)
 except ValueError:return False
class Pinned(http.client.HTTPConnection):
 def __init__(self,host,port,address,context=None,proxy=None):super().__init__(host,port,timeout=2);self.address=address;self.context=context;self.proxy=proxy
 def connect(self):
  if self.proxy:self.set_tunnel(self.address,self.port)
  self.sock=socket.create_connection(self.proxy or (self.address,self.port),2)
  if self.proxy:self._tunnel()
  if self.context:self.sock=self.context.wrap_socket(self.sock,server_hostname=self.host)
def request(url,resolver,fixture_allowed=(),context=None,proxy=None):
 value=urllib.parse.urlsplit(url)
 if value.scheme not in ['http','https'] or value.username or value.password or value.fragment:raise ValueError('Invalid URL')
 host=value.hostname.encode('idna').decode();port=value.port or (443 if value.scheme=='https' else 80)
 addresses=resolver(host);address=next((entry for entry in addresses if public(entry) or entry in fixture_allowed),None)
 if address is None:raise ValueError('No approved address')
 connection=Pinned(host,port,address,context if value.scheme=='https' else None,proxy)
 try:
  connection.request('GET',value.path or '/',headers={'Host':host});response=connection.getresponse();return response.status,response.read(),response.getheader('location')
 finally:connection.close()
class Cases(unittest.TestCase):
 def test_address_matrix(self):
  blocked=['0.1.2.3','10.0.0.1','100.64.0.1','100.127.255.254','127.1.2.3','169.254.1.1','172.16.1.2','192.168.1.1','198.18.1.1','224.0.0.1','255.255.255.255','::','::1','::ffff:127.0.0.1','64:ff9b::a00:1','fc00::1','fd00::1','fe80::1','fe90::1','fea0::1','febf::1','ff02::1','2001:db8::1','3fff::1','2002:7f00:1::','fe80::1%eth0','0177.0.0.1','2130706433']
  for address in blocked:self.assertFalse(public(address),address)
  for address in ['1.1.1.1','8.8.8.8','100.63.255.254','100.128.0.1','2001:4860:4860::8888','2606:4700:4700::1111','::ffff:8.8.8.8']:self.assertTrue(public(address),address)
 def test_rebinding_and_redirect_never_reach_bad_server(self):
  from http.server import BaseHTTPRequestHandler,HTTPServer
  counts={'good':0,'bad':0};host_headers=[]
  class Good(BaseHTTPRequestHandler):
   def do_GET(self):counts['good']+=1;host_headers.append(self.headers['Host']);self.send_response(302 if self.path=='/redirect' else 200);self.send_header('Location','http://[::1]:'+str(self.server.server_port)+'/');self.end_headers();self.wfile.write(b'approved')
   def log_message(self,*_args):pass
  class Bad(Good):
   def do_GET(self):counts['bad']+=1;self.send_response(200);self.end_headers()
  class IPv6Server(HTTPServer):address_family=socket.AF_INET6
  good=HTTPServer(('127.0.0.1',0),Good);bad=IPv6Server(('::1',good.server_port),Bad)
  for server in [good,bad]:threading.Thread(target=server.serve_forever,daemon=True).start()
  calls=[]
  def resolver(_host):calls.append(True);return ['127.0.0.1'] if len(calls)==1 else ['::1']
  try:
   status,body,_=request('http://resource.invalid:'+str(good.server_port)+'/',resolver,['127.0.0.1']);self.assertEqual((status,body),(200,b'approved'));self.assertEqual(len(calls),1)
   status,_,location=request('http://resource.invalid:'+str(good.server_port)+'/redirect',lambda _host:['127.0.0.1'],['127.0.0.1']);self.assertEqual(status,302)
   with self.assertRaises(ValueError):request(location,lambda _host:['::1'])
   self.assertEqual(counts['bad'],0);self.assertEqual(host_headers,['resource.invalid','resource.invalid'])
   with self.assertRaises(ValueError):request('http://resource.invalid/',lambda _host:['198.18.0.3'])
  finally:
   for server in [good,bad]:server.shutdown();server.server_close()
 def test_pinned_tls_preserves_certificate_name_and_proxy_connect_uses_numeric_ip(self):
  from http.server import BaseHTTPRequestHandler,HTTPServer
  from socketserver import ThreadingTCPServer,StreamRequestHandler
  import select
  with tempfile.TemporaryDirectory(prefix='fg-destination-tls-') as folder:
   folder=pathlib.Path(folder);subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(folder/'key'),'-out',str(folder/'cert'),'-days','1','-subj','/CN=resource.invalid','-addext','subjectAltName=DNS:resource.invalid'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
   class Handler(BaseHTTPRequestHandler):
    def do_GET(self):self.send_response(200);self.end_headers();self.wfile.write(b'verified TLS')
    def log_message(self,*_args):pass
   server=HTTPServer(('127.0.0.1',0),Handler);tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(folder/'cert',folder/'key');server.socket=tls.wrap_socket(server.socket,server_side=True);threading.Thread(target=server.serve_forever,daemon=True).start();targets=[]
   class Proxy(StreamRequestHandler):
    def handle(self):
     line=self.rfile.readline().decode().split();host,port=line[1].rsplit(':',1);ipaddress.ip_address(host);targets.append(host)
     while self.rfile.readline().strip():pass
     with socket.create_connection((host,int(port)),2) as peer:
      self.wfile.write(b'HTTP/1.1 200 Connection established\r\n\r\n');self.wfile.flush()
      while True:
       readable,_,_=select.select([self.connection,peer],[],[],3)
       if not readable:break
       for source in readable:
        data=source.recv(65536)
        if not data:return
        (peer if source is self.connection else self.connection).sendall(data)
   proxy=ThreadingTCPServer(('127.0.0.1',0),Proxy);threading.Thread(target=proxy.serve_forever,daemon=True).start();context=ssl.create_default_context(cafile=str(folder/'cert'))
   try:
    for via in [None,proxy.server_address]:self.assertEqual(request('https://resource.invalid:'+str(server.server_port)+'/',lambda _host:['127.0.0.1'],['127.0.0.1'],context,via)[:2],(200,b'verified TLS'))
    self.assertEqual(targets,['127.0.0.1'])
    with self.assertRaises(ssl.SSLCertVerificationError):request('https://wrong.invalid:'+str(server.server_port)+'/',lambda _host:['127.0.0.1'],['127.0.0.1'],context)
   finally:proxy.shutdown();proxy.server_close();server.shutdown();server.server_close()
if __name__=='__main__':unittest.main()
