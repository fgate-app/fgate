"""FG-DIAG-20261212.1: DNS identity evidence, only in an empty Linux netns.
No public domains, external resolvers, production settings or upstream firewall scripts.
"""
import argparse,hashlib,importlib.util,json,os,pathlib,socket,struct,subprocess,sys,threading
sys.dont_write_bytecode=True
ROOT=pathlib.Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('dns_matrix',ROOT/'server/dns-matrix.py');dns=importlib.util.module_from_spec(spec);spec.loader.exec_module(dns)

def main():
 p=argparse.ArgumentParser();p.add_argument('--wlcheck',type=pathlib.Path,required=True);a=p.parse_args()
 assert os.geteuid()==0 and pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Run as root inside an empty network namespace'
 assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
 rows=[];stop=threading.Event();counts={'intended':0,'interceptor':0};modes={'intended':'normal','interceptor':'identity-different'};counter=0
 def run(*args,input=None):return subprocess.run(args,input=input,text=True,check=True,capture_output=True,timeout=3).stdout
 def server(sock,label):
  sock.settimeout(.1)
  while not stop.is_set():
   try:packet,peer=sock.recvfrom(4096)
   except socket.timeout:continue
   except OSError:return
   counts[label]+=1;name,end=dns.read_name(packet,12);question=packet[12:end+4];mode=modes[label]
   if mode=='silent':continue
   if name.startswith('identity-'):ip='198.51.100.3' if label=='interceptor' and mode!='copy-identity' else '198.51.100.2'
   elif mode=='different-cdn':ip='203.0.113.20'
   else:ip='203.0.113.10'
   answer=packet[:2]+struct.pack('!5H',0x8180,1,1,0,0)+question+b'\xc0\x0c'+struct.pack('!HHIH',1,1,0,4)+socket.inet_aton(ip)
   sock.sendto(answer,peer)
 def query(kind):
  nonlocal counter
  counter+=1;name=f'{kind}-{counter}.fixture.test';identifier=counter;message=dns.query(name,1,identifier)
  with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
   sock.settimeout(.25);sock.connect(('127.0.0.2',15353));sock.send(message)
   try:packet=sock.recv(4096)
   except socket.timeout:return {'state':'timeout','requestedResolver':'127.0.0.2','cause':None}
   values=[x['value'] for x in dns.parse_response(packet,name,1,identifier)['answers'] if x['type']=='A']
   return {'state':'answered','values':values,'requestedResolver':sock.getpeername()[0],'cause':None}
 def record(name,check):assert check,name;rows.append({'name':name,'passed':True})
 def redirect(enabled):
  if enabled:run('nft','-f','-',input='table ip fg_dns_gap {\n chain output {\n type nat hook output priority -100; policy accept;\n ip daddr 127.0.0.2 udp dport 15353 dnat to 127.0.0.3:15353\n }\n}\n')
  else:run('nft','delete','table','ip','fg_dns_gap')
 sockets=[];redirected=False
 try:
  for address,label in [('127.0.0.2','intended'),('127.0.0.3','interceptor')]:
   sock=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);sock.bind((address,15353));sockets.append(sock);threading.Thread(target=server,args=(sock,label),daemon=True).start()
  baseline=query('identity');record('intended resolver identity control',baseline['values']==['198.51.100.2'] and counts['intended']==1 and counts['interceptor']==0)
  redirect(True);redirected=True;before=counts['intended'];intercepted=query('identity')
  record('transparent DNAT keeps requested peer but changes answering process',intercepted['requestedResolver']=='127.0.0.2' and intercepted['values']==['198.51.100.3'] and counts['intended']==before and counts['interceptor']==1)
  modes['interceptor']='copy-identity';copied=query('identity');record('an interceptor can copy identity: a matching answer proves no identity',copied['values']==baseline['values'] and counts['intended']==before and counts['interceptor']==2)
  modes['interceptor']='normal';one=query('service-a');two=query('service-b');record('shared address across unrelated names is possible without evidence of DPI',one['values']==two['values'] and one['cause'] is None and two['cause'] is None)
  modes['interceptor']='different-cdn';different=query('service-a');record('different valid DNS addresses alone do not establish poisoning',different['values']!=one['values'] and different['cause'] is None)
  modes['interceptor']='silent';silent=query('identity');record('a resolver timeout alone is inconclusive, not DPI',silent['state']=='timeout' and silent['cause'] is None)
  run('nft','-f','-',input='add chain ip fg_dns_gap blocker { type filter hook input priority -200; policy accept; }\nadd rule ip fg_dns_gap blocker udp dport 15353 drop\n')
  route_drop=query('identity');record('local packet drop and silent resolver have indistinguishable timeouts',route_drop==silent and route_drop['cause'] is None)
  redirect(False);redirected=False;restored=query('identity');record('removing private redirect restores original responder',restored['values']==baseline['values'] and counts['intended']==before+1)
  # Execute only lookup functions of the pinned wlcheck, with synthetic in-memory
  # data. No upstream downloader/cache/global resolver is exercised.
  spec=importlib.util.spec_from_file_location('offline_wlcheck',a.wlcheck);wl=importlib.util.module_from_spec(spec);spec.loader.exec_module(wl)
  texts={'cidrwhitelist.txt':'198.51.100.0/24\n','ipwhitelist.txt':'203.0.113.7\n','whitelist-domains-upstream.txt':'listed.fixture.test\n'};wl.fetch=lambda name,refresh:texts[name]
  record('wlcheck static IP and suffix matches are membership only',wl.check_ip('198.51.100.42',False)['found'] and wl.check_domain('sub.listed.fixture.test',False)['found'] and not wl.check_domain('unlisted.fixture.test',False)['found'])
  record('wlcheck never measures reachability in its lookup result','reachable' not in wl.check_ip('198.51.100.42',False))
  result={'task':'FG-DIAG-20261212.1','cases':rows,'udpRequests':counter,'limits':{'perRequestSeconds':.25,'udpRequests':9,'addresses':2,'externalRequests':0},'controlledInterception':True,'productionStateChanged':False,'dpiCauseEstablished':False,'workingControlGatewayRequired':False,'wlcheckSha256':hashlib.sha256(a.wlcheck.read_bytes()).hexdigest()}
 finally:
  if redirected:redirect(False)
  stop.set()
  for sock in sockets:sock.close()
 print(json.dumps(result,indent=2))
if __name__=='__main__':main()
