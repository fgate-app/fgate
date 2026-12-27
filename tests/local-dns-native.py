#!/usr/bin/env python3
"""Real DNS/HTTP paths in disposable namespaces; no host routes or service changes."""
import json,os,pathlib,shutil,signal,socket,struct,subprocess,tempfile,time,uuid
ROOT=pathlib.Path(__file__).resolve().parents[1]
fixture=json.loads(pathlib.Path(os.environ['FG_LOCAL_DNS_FIXTURE']).read_text())
folder=pathlib.Path(tempfile.mkdtemp(prefix='fg-local-dns-'));(folder/'adguard').mkdir(); names={k:'fld'+uuid.uuid4().hex[:9] for k in ['fg','transit','own']};jobs=[]
def run(*args,check=True):
 p=subprocess.run(list(map(str,args)),stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=20)
 if check and p.returncode:raise AssertionError('Command failed: '+repr(args)+'\n'+p.stderr)
 return p.stdout.strip()
def cmd(ns,*args,check=True):return run('ip','netns','exec',names[ns],*args,check=check)
def ip(ns,*args):return run('ip','-n',names[ns],*args)
def spawn(*args):
 log=open(folder/('process-'+str(len(jobs))+'.log'),'w');p=subprocess.Popen(['ip','netns','exec',names['fg'],*map(str,args)],stdout=log,stderr=log);jobs.append(p);return p

def query(ns,name,qtype='A',tcp=False):
 # dig parses the actual wire response and verifies status independently of curl.
 args=['dig','@192.168.77.2' if ns=='transit' else '@10.20.0.1','+time=2','+tries=1','+noall','+answer','+comments',name,qtype]
 if tcp:args.append('+tcp')
 text=cmd(ns,*args);assert 'status: NOERROR' in text,text
 return [line.split()[-1].rstrip('.') for line in text.splitlines() if line and not line.startswith(';')]
def control(endpoint,data):
 return cmd('fg','curl','--fail','--noproxy','*','-sS','--max-time','3','-H','Content-Type: application/json','--data',json.dumps(data),'http://127.0.0.1:13000/control/'+endpoint)
def set_rules(rules):control('filtering/set_rules',{'rules':rules});control('cache_clear',{})
def ready(port):
 for _ in range(70):
  result=cmd('fg','curl','--noproxy','*','-s','-o','/dev/null','-w','%{http_code}','--max-time','1',f'http://127.0.0.1:{port}/',check=False)
  if result!='000':return
  time.sleep(.1)
 raise AssertionError('Listener not ready')
try:
 for n in names.values():run('ip','netns','add',n);run('ip','-n',n,'link','set','lo','up')
 for key,host,peer in [('transit','192.168.77.2/24','192.168.77.24/24'),('own','10.20.0.1/24','10.20.0.24/24')]:
  a='fd'+uuid.uuid4().hex[:8];b=a+'p';run('ip','link','add',a,'type','veth','peer','name',b);run('ip','link','set',a,'netns',names['fg']);run('ip','link','set',b,'netns',names[key]);iface='lan0' if key=='transit' else 'own0';ip('fg','link','set',a,'name',iface);ip(key,'link','set',b,'name','eth0');ip('fg','addr','add',host,'dev',iface);ip(key,'addr','add',peer,'dev','eth0');ip('fg','link','set',iface,'up');ip(key,'link','set','eth0','up');ip(key,'route','add','default','via',host.split('/')[0])
 # Deterministic local upstream; any unexpected local-name lookup is observable.
 upstream=folder/'upstream.py';upstream.write_text("import socket,struct\ns=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.bind(('127.0.0.1',15354))\nwhile True:\n q,a=s.recvfrom(4096);end=q.index(b'\\0',12)+5;t=struct.unpack('!H',q[end-4:end-2])[0];answer=(b'\\xc0\\x0c'+struct.pack('!HHIH',1,1,1,4)+socket.inet_aton('203.0.113.10')) if t==1 else b'';s.sendto(q[:2]+struct.pack('!HHHHH',0x8180,1,int(bool(answer)),0,0)+q[12:end]+answer,a)\n")
 spawn('python3',upstream)
 # Binding both addresses reproduces the existing wildcard HTTP listener.
 (folder/'index.html').write_text('local-panel-fixture');spawn('python3','-m','http.server','8081','--bind','0.0.0.0','--directory',folder);ready(8081)
 mihomo=os.environ.get('FG_LOCAL_MIHOMO','/opt/freedomgate/modules/mihomo/current/mihomo');adguard=os.environ.get('FG_LOCAL_ADGUARD','/opt/freedomgate/modules/adguard/current/AdGuardHome')
 for mode,config in fixture['configs'].items():
  cfg=folder/'mihomo.json';cfg.write_text(json.dumps(config));engine=spawn(mihomo,'-d',folder/'mihomo','-f',cfg);time.sleep(.4);assert engine.poll() is None
  aghcfg=folder/'AdGuardHome.yaml';aghcfg.write_text(json.dumps(fixture['adguard']));agh=spawn(adguard,'--no-check-update','-c',aghcfg,'-w',folder/'adguard');ready(13000)
  for enabled in [True,False]:
   control('protection',{'enabled':enabled});set_rules(fixture['first'])
   for ns in ['transit','own']:
    for tcp in [False,True]:
     assert query(ns,'fgate.home',tcp=tcp)==['192.168.77.2']
     assert query(ns,'printer.home',tcp=tcp)==['192.168.77.2']
     assert query(ns,'printer6.home','AAAA',tcp)==['2001:db8::2']
     assert query(ns,'alias.home',tcp=tcp)==['192.168.77.2']
     assert 'external.test' in query(ns,'external.home',tcp=tcp)
    # --resolve uses the answer obtained above, never the host's resolver.
    assert cmd(ns,'curl','--noproxy','*','--fail','-sS','--max-time','3','--resolve','fgate.home:8081:'+query(ns,'fgate.home')[0],'http://fgate.home:8081/')=='local-panel-fixture'
   set_rules(fixture['changed']);assert query('transit','printer.home')==['10.20.0.1'];assert query('own','printer.home')==['10.20.0.1']
   set_rules(fixture['removed']);removed=query('transit','printer.home');assert removed!=['10.20.0.1'] and removed!=['192.168.77.2']
   set_rules(fixture['unavailable']);assert query('transit','fgate.home')==[]
   set_rules(fixture['disabled']);assert query('transit','fgate.home')==[];assert query('own','fgate.home')==[]
  set_rules(fixture['first']);agh.terminate();agh.wait(5);agh=spawn(adguard,'--no-check-update','-c',aghcfg,'-w',folder/'adguard');ready(13000);assert query('transit','fgate.home')==['192.168.77.2'];assert query('own','printer.home')==['192.168.77.2']
  agh.terminate();agh.wait(5);engine.terminate();engine.wait(5)
  print(mode+': transit + own; A/AAAA/CNAME UDP/TCP; protection on/off; edit/delete/no-address/restart; DNS + HTTP passed',flush=True)
 print('PASS: isolated local DNS paths',flush=True)
except Exception:
 for path in folder.glob('process-*.log'):print(path.name,path.read_text()[-3000:])
 raise
finally:
 for p in reversed(jobs):
  if p.poll() is None:
   p.terminate()
   try:p.wait(3)
   except subprocess.TimeoutExpired:p.kill();p.wait()
 for n in names.values():run('ip','netns','del',n,check=False)
 shutil.rmtree(folder)
