"""FG-13.1: own OpenSSH server in an empty network namespace, no public traffic.
Run as root under unshare -n with lo up. Only mihomo uses freedomgate UID;
sshd forwards as the existing --ssh-user, with ephemeral keys/config only.
"""
import argparse,hashlib,json,os,pathlib,pwd,signal,socket,struct,subprocess,tempfile,threading,time,urllib.request
from native_proxy_fixture import run,exact,socks,counts,tcp_loop,udp_loop,terminate
p=argparse.ArgumentParser();p.add_argument('--mihomo',required=True);p.add_argument('--node',default='node');p.add_argument('--ssh-user',default='admin');a=p.parse_args()
assert os.geteuid()==0,'Root is required only for the private namespace and sshd'
assert pathlib.Path('/proc/self/ns/net').readlink()!=pathlib.Path('/proc/1/ns/net').readlink(),'Use unshare -n'
assert [name for _,name in socket.if_nameindex()]==['lo'],'Only loopback is allowed'
uid=pwd.getpwnam('freedomgate');account=pwd.getpwnam(a.ssh_user);assert account.pw_uid not in (0,uid.pw_uid),'Use a separate unprivileged SSH account'
rows=[];dns_count=[0];engine=server=None;ROOT=pathlib.Path(__file__).resolve().parents[1]
def wait_port(port,process):
 for _ in range(80):
  if process.poll() is not None:raise RuntimeError('Fixture process exited before readiness')
  try:
   with socket.create_connection(('127.0.0.1',port),timeout=.1):return
  except OSError:time.sleep(.1)
 raise RuntimeError('Fixture readiness timeout')
def wait_engine(process):
 wait_port(18080,process)
 for _ in range(80):
  try:
   request=urllib.request.Request('http://127.0.0.1:19090/proxies',headers={'Authorization':'Bearer isolated-ssh-acceptance'})
   with urllib.request.urlopen(request,timeout=.2) as response:
    if any(proxy.get('type','').lower()=='ssh' for proxy in json.load(response)['proxies'].values()):return
  except (OSError,ValueError,KeyError):pass
  time.sleep(.1)
 raise RuntimeError('SSH adapter readiness timeout')

def dns_loop(listener):
 while True:
  try:
   client,_=listener.accept()
   with client:
    packet=exact(client,struct.unpack('!H',exact(client,2))[0]);end=12
    while packet[end]:end+=packet[end]+1
    end+=5;dns_count[0]+=1
    answer=packet[:2]+b'\x81\x80'+packet[4:6]+b'\x00\x01\x00\x00\x00\x00'+packet[12:end]+b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x00\x00\x04'+socket.inet_aton('127.0.0.2')
    client.sendall(struct.pack('!H',len(answer))+answer)
  except OSError:return
with tempfile.TemporaryDirectory(prefix='fg-ssh-',dir='/var/tmp') as folder:
 base=pathlib.Path(folder);base.chmod(0o711);work=base/'engine';work.mkdir(mode=0o700);os.chown(work,uid.pw_uid,uid.pw_gid)
 for name in ['client','host','changed-host']:
  run('ssh-keygen','-q','-t','ed25519','-N','','-C','isolated-fixture','-f',str(base/name))
 authorized=base/'authorized_keys';authorized.write_text((base/'client.pub').read_text());authorized.chmod(0o644)
 private=(base/'client').read_text();host=(base/'host.pub').read_text().strip()
 config=work/'mihomo.yaml';config.write_bytes(run(a.node,str(ROOT/'tests/ssh-native-config.mjs'),input=json.dumps({'username':a.ssh_user,'privateKey':private,'hostKey':host}).encode()));config.chmod(0o600);os.chown(config,uid.pw_uid,uid.pw_gid)
 def start_server(changed=False):
  ssh_config=base/'sshd_config';ssh_config.write_text('\n'.join(['Port 18443','ListenAddress 127.0.0.1','HostKey '+str(base/('changed-host' if changed else 'host')),'PidFile '+str(base/'sshd.pid'),'AuthorizedKeysFile '+str(authorized),'StrictModes no','UsePAM no','PasswordAuthentication no','KbdInteractiveAuthentication no','PubkeyAuthentication yes','PermitRootLogin no','AllowUsers '+a.ssh_user,'AllowTcpForwarding local','PermitOpen 127.0.0.2:*','PermitTTY no','X11Forwarding no','AllowAgentForwarding no','LogLevel DEBUG1','Subsystem sftp internal-sftp','']))
  run('/usr/sbin/sshd','-t','-f',str(ssh_config))
  process=subprocess.Popen(['/usr/sbin/sshd','-D','-e','-f',str(ssh_config)],stdout=log,stderr=log,start_new_session=True);wait_port(18443,process);return process
 def stop_server():
  # OpenSSH 10 splits listeners/auth/session processes into separate groups.
  # Kill only sshd processes inside this fixture's private network namespace.
  namespace=pathlib.Path('/proc/self/ns/net').readlink()
  for _ in range(2):
   for process in pathlib.Path('/proc').iterdir():
    if not process.name.isdigit():continue
    try:
     if (process/'ns/net').readlink()==namespace and (process/'comm').read_text().strip().startswith('sshd'):os.kill(int(process.name),signal.SIGTERM)
    except (FileNotFoundError,ProcessLookupError,PermissionError):pass
   time.sleep(.1)
  terminate(server)
 def tcp(payload=b'SSH native fixture'):
  channel,_=socks(1,t.getsockname()[1]);
  with channel:channel.sendall(payload);assert exact(channel,len(payload))==payload
 def dns(label):
  name=(label+'.fixture.test').encode();query=b'\x71\x31\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00'+b''.join(bytes([len(part)])+part for part in name.split(b'.'))+b'\x00\x00\x01\x00\x01'
  with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as channel:
   channel.settimeout(3);channel.sendto(query,('127.0.0.1',1053));reply=channel.recv(4096);assert reply[:2]==query[:2] and reply.endswith(socket.inet_aton('127.0.0.2')) and struct.unpack('!H',reply[6:8])[0]>0
 def udp():
  control,port=socks(3,0)
  with control,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as channel:
   channel.settimeout(.7);header=b'\x00\x00\x00\x01'+socket.inet_aton('127.0.0.2')+struct.pack('!H',u.getsockname()[1]);channel.sendto(header+b'no-udp',('127.0.0.1',port));reply=channel.recv(4096);assert reply[10:]==b'no-udp'
 def check(name,fn,works=True):
  before={**counts,'dns':dns_count[0]};start=time.monotonic()
  try:fn();ok=True
  except (OSError,AssertionError) as error:ok=False;failure=type(error).__name__+': '+str(error)
  assert ok==works,name+': unexpected result'+(' ('+failure+')' if not ok else '')
  after={**counts,'dns':dns_count[0]}
  if not works:assert before==after,name+': origin unexpectedly received traffic'
  rows.append({'name':name,'expected':'success' if works else 'failure','passed':True,'seconds':round(time.monotonic()-start,3),'originDelta':{k:after[k]-before[k] for k in before}})
 with socket.socket() as t,socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as u,socket.socket() as d,open(base/'private.log','wb') as log:
  t.bind(('127.0.0.2',0));t.listen();u.bind(('127.0.0.2',0));d.bind(('127.0.0.2',15353));d.listen()
  for fn,sock in [(tcp_loop,t),(udp_loop,u),(dns_loop,d)]:threading.Thread(target=fn,args=(sock,),daemon=True).start()
  # The SSH daemon may reach origins, but mihomo cannot bypass the SSH path.
  rule='table inet fg_ssh_fixture {\n chain output {\n type filter hook output priority 0; policy accept;\n meta skuid '+str(uid.pw_uid)+' ip daddr 127.0.0.2 reject\n }\n}\n'
  run('nft','-f','-',input=rule.encode())
  try:
   server=start_server();engine=subprocess.Popen([a.mihomo,'-d',str(work),'-f',str(config)],cwd=work,stdout=log,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[]);wait_engine(engine);pid=engine.pid
   check('TCP payload through pinned SSH',lambda:tcp(os.urandom(65536)))
   check('UDP DNS query relayed through SSH as TCP DNS',lambda:dns('baseline'))
   check('arbitrary UDP is unsupported with no direct fallback',udp,False)
   stream,_=socks(1,t.getsockname()[1]);stream.sendall(b'before');assert exact(stream,6)==b'before'
   stop_server();time.sleep(.3)
   check('server stopped TCP',tcp,False)
   check('server stopped DNS (fresh name)',lambda:dns('stopped'),False)
   def interrupted():
    stream.sendall(b'after');assert exact(stream,5)==b'after'
   check('existing stream interrupted',interrupted,False);stream.close()
   server=start_server();time.sleep(.3)
   check('same process reconnects TCP after restart',tcp)
   check('same process reconnects DNS after restart',lambda:dns('reconnected'))
   stop_server();time.sleep(.3);server=start_server(changed=True)
   check('changed host key rejects TCP',tcp,False)
   check('changed host key rejects DNS (fresh name)',lambda:dns('changed'),False)
   log.flush();assert 'host key mismatch' in (base/'private.log').read_text(errors='replace'),'Expected explicit host key rejection'
   stop_server();time.sleep(.3);server=start_server()
   check('original pinned key restored TCP',tcp)
   check('original pinned key restored DNS',lambda:dns('restored'))
   assert engine.poll() is None and engine.pid==pid
  except BaseException:
   log.flush();text=(base/'private.log').read_text(errors='replace').replace(private,'[redacted-private-key]');import sys;print(text[-5000:],file=sys.stderr);raise
  finally:
   terminate(engine);stop_server();run('nft','delete','table','inet','fg_ssh_fixture')
print(json.dumps({'task':'FG-13.1','mihomo':run(a.mihomo,'-v').decode().splitlines()[0],'mihomoSha256':hashlib.sha256(pathlib.Path(a.mihomo).read_bytes()).hexdigest(),'openssh':subprocess.run(['/usr/sbin/sshd','-V'],capture_output=True,text=True).stderr.strip(),'cases':rows,'sameMihomoProcess':True,'network':'isolated loopback-only namespace','engineUser':'freedomgate','authentication':'ephemeral ed25519 key','hostKeyPinned':True,'directOriginBlockedForEngine':True,'productionStateChanged':False,'publicTraffic':False,'ephemeralFilesRemoved':True},indent=2))
