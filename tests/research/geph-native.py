#!/usr/bin/env python3
"""Isolated Geph bootstrap/loopback checks. No account creation or route changes."""
import argparse,json,socket,subprocess,tempfile,time,pathlib,threading,http.server,concurrent.futures,hashlib
parser=argparse.ArgumentParser();parser.add_argument('--binary',required=True);parser.add_argument('--config',required=True);parser.add_argument('--output',required=True);args=parser.parse_args()
base=json.loads(pathlib.Path(args.config).read_text());results=[]
def port():
 with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
def rpc(p,method,params):
 with socket.create_connection(('127.0.0.1',p),timeout=3) as s:
  s.settimeout(25);s.sendall((json.dumps({'jsonrpc':'2.0','id':'research','method':method,'params':params})+'\n').encode());f=s.makefile('rb');return json.loads(f.readline(2000000))
def serve(config,folder):
 p=port();config={**base,**config,'control_listen':f'127.0.0.1:{p}'};path=pathlib.Path(folder)/f'config-{p}.json';path.write_text(json.dumps(config));path.chmod(0o600)
 log=open(path.with_suffix('.log'),'wb');proc=subprocess.Popen([args.binary,'--config',str(path)],stdout=log,stderr=log)
 for _ in range(100):
  if proc.poll() is not None:log.close();raise RuntimeError('Client exited: '+path.with_suffix('.log').read_text()[-500:])
  try:
   with socket.create_connection(('127.0.0.1',p),timeout=.1):return proc,log,p
  except OSError:time.sleep(.05)
 proc.terminate();proc.wait(timeout=5);log.close();raise RuntimeError('Control listener did not start')
def stop(proc,log):
 proc.terminate()
 try:proc.wait(timeout=5)
 except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
 log.close()
class Handler(http.server.BaseHTTPRequestHandler):
 hits=0
 def log_message(self,*a):pass
 def do_POST(self):
  request=json.loads(self.rfile.read(int(self.headers['Content-Length'])));body=json.dumps({'jsonrpc':'2.0','id':request['id'],'result':{'fixture':True}}).encode();self.send_response(200);self.end_headers();self.wfile.write(body)
 def do_GET(self):
  Handler.hits+=1;body=b'controlled-loopback-fixture';self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);server.daemon_threads=True;threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with tempfile.TemporaryDirectory(prefix='fg-geph-isolated-') as folder:
  started=time.monotonic();proc,log,p=serve({'broker':{'direct':f'http://127.0.0.1:{server.server_port}'}},folder)
  try:
   response=rpc(p,'broker_rpc',['fixture_probe',[]]);value=response['result'];value=value.get('Ok',value) if isinstance(value,dict) else value;assert value=={'fixture':True},response
   status=pathlib.Path(f'/proc/{proc.pid}/status').read_text();rss=next(line.split(':',1)[1].strip() for line in status.splitlines() if line.startswith('VmRSS:'))
   results.append({'test':'dry_run_loopback_broker_rpc','ok':True,'start_seconds':round(time.monotonic()-started,3),'rss':rss})
  finally:stop(proc,log)
  # Prove which setting controls LAN bypass using only a local HTTP fixture.
  for allow in [False,True]:
   socks=port();before=Handler.hits;proc,log,p=serve({'dry_run':False,'broker':None,'tunneled_broker':None,'allow_lan':allow,'socks5_listen':f'127.0.0.1:{socks}'},folder)
   try:
    time.sleep(.2)
    try:
     with socket.create_connection(('127.0.0.1',socks),timeout=3) as s:
      s.settimeout(3);s.sendall(b'\x05\x01\x00');assert s.recv(2)==b'\x05\x00';s.sendall(b'\x05\x01\x00\x01\x7f\x00\x00\x01'+server.server_port.to_bytes(2,'big'))
      response=s.recv(100)
      if allow:
       assert response[:2]==b'\x05\x00';s.sendall(b'GET / HTTP/1.1\r\nHost: fixture\r\nConnection: close\r\n\r\n');data=b''
       while True:
        block=s.recv(8192)
        if not block:break
        data+=block
       assert b'controlled-loopback-fixture' in data
    except (TimeoutError,socket.timeout):
     if allow:raise
    assert (Handler.hits>before)==allow
    results.append({'test':'lan_bypass_control','allow_lan':allow,'target_connections':Handler.hits-before,'ok':True})
   finally:stop(proc,log)
  # Local UDP ASSOCIATE availability and cleanup without a public account.
  socks=port();proc,log,p=serve({'dry_run':False,'broker':None,'tunneled_broker':None,'socks5_listen':f'127.0.0.1:{socks}'},folder)
  udp_target=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);udp_target.bind(('127.0.0.1',0));udp_target.settimeout(.4)
  try:
   time.sleep(.2);control=socket.create_connection(('127.0.0.1',socks),timeout=3);control.settimeout(3);control.sendall(b'\x05\x01\x00');assert control.recv(2)==b'\x05\x00'
   control.sendall(b'\x05\x03\x00\x01'+b'\x00'*6);reply=control.recv(100);assert reply[:4]==b'\x05\x00\x00\x01';relay=('127.0.0.1',int.from_bytes(reply[8:10],'big'))
   with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sender:sender.sendto(b'\x00\x00\x00\x01\x7f\x00\x00\x01'+udp_target.getsockname()[1].to_bytes(2,'big')+b'controlled-udp-fixture',relay)
   try:udp_target.recvfrom(100);direct_leak=True
   except socket.timeout:direct_leak=False
   assert not direct_leak;control.close();closed=False;deadline=time.monotonic()+3
   while time.monotonic()<deadline:
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as check:
     try:check.bind(relay);closed=True;break
     except OSError:time.sleep(.1)
   results.append({'test':'socks_udp_associate','ok':True,'direct_leak':False,'relay_closed_with_control':closed,'cleanup_observation_seconds':3,'note':'public UDP delivery not tested'})
  finally:udp_target.close();stop(proc,log)
  with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as check:check.bind(relay)
  sources=[('direct',{'direct':'https://broker.geph.io'}),('bunny',{'fronted':{'front':'https://fonts.bunny.net/','host':'geph-broker-d5ff98b7.b-cdn.net'}}),('gcore',{'fronted':{'front':'https://gcore.com/','host':'broker-gcore.geph.io'}}),('cdn77',{'fronted':{'front':'https://www.cdn77.com/','host':'1826209743.rsc.cdn77.org'}})]
  def probe(item):
   label,source=item;start=time.monotonic();proc,log,p=serve({'broker':source},folder)
   try:
    response=rpc(p,'broker_rpc',['get_puzzle',[]]);value=response.get('result');value=value.get('Ok',value) if isinstance(value,dict) else value;valid=isinstance(value,list) and len(value)==2 and isinstance(value[0],str) and isinstance(value[1],int)
    return {'test':'public_broker_read_only','source':label,'ok':valid,'seconds':round(time.monotonic()-start,3),'outcome':'puzzle_received' if valid else 'rpc_error'}
   except Exception as e:return {'test':'public_broker_read_only','source':label,'ok':False,'seconds':round(time.monotonic()-start,3),'outcome':type(e).__name__}
   finally:stop(proc,log)
  results+=list(concurrent.futures.ThreadPoolExecutor(max_workers=4).map(probe,sources))
finally:server.shutdown();server.server_close()
report={'binary_sha256':hashlib.sha256(pathlib.Path(args.binary).read_bytes()).hexdigest(),'no_account_created':True,'no_system_routes_changed':True,'results':results}
pathlib.Path(args.output).write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
