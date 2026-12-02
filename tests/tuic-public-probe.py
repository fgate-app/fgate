"""No explicit outer tunnel: public-path TUIC/Hysteria2 TCP and UDP echo availability."""
import argparse,json,os,pathlib,pwd,secrets,socket,struct,subprocess,tempfile,time
from native_proxy_fixture import run,exact,socks,terminate
from quic_research_fixture import client_value
p=argparse.ArgumentParser();p.add_argument('--private',required=True);p.add_argument('--certificate',required=True);p.add_argument('--mihomo',required=True);p.add_argument('--node',default='node');a=p.parse_args();meta=json.loads(pathlib.Path(a.private).read_text());uid=pwd.getpwnam('freedomgate');rows=[];children=[]
with tempfile.TemporaryDirectory(prefix='fg-tuic-public-') as directory:
 root=pathlib.Path(directory);os.chown(root,uid.pw_uid,uid.pw_gid);cert=root/'cert';cert.write_bytes(pathlib.Path(a.certificate).read_bytes());cert.chmod(0o600);os.chown(cert,uid.pw_uid,uid.pw_gid);empty=root/'empty';empty.mkdir();os.chown(empty,uid.pw_uid,uid.pw_gid)
 with (root/'private.log').open('wb') as log:
  try:
   for kind in ['tuic','hysteria2']:
    value=client_value(kind,meta['host'],meta['ports'][kind],meta['uuid'],meta['password'],meta['pin']);file=root/'client.yaml';file.write_bytes(run(a.node,'tests/native-mihomo-config.mjs',input=value.encode()));file.chmod(0o600);os.chown(file,uid.pw_uid,uid.pw_gid);child=subprocess.Popen([a.mihomo,'-d',str(root),'-f',str(file)],stdout=log,stderr=log,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],env={**os.environ,'SSL_CERT_FILE':str(cert),'SSL_CERT_DIR':str(empty)});children.append(child)
    for _ in range(60):
     assert child.poll() is None,'Client exited'
     try:
      with socket.create_connection(('127.0.0.1',18080),timeout=.1):break
     except OSError:time.sleep(.05)
    for repeat in range(1,3):
     for transport,size in [('tcp',16384),('udp',1024)]:
      start=time.monotonic();ok=False;control=None
      try:
       control,port=socks(1 if transport=='tcp' else 3,meta['originPort'] if transport=='tcp' else 0);control.settimeout(4);payload=os.urandom(size)
       if transport=='tcp':control.sendall(payload);assert exact(control,size)==payload
       else:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as datagram:
         datagram.settimeout(4);header=b'\x00\x00\x00\x01'+socket.inet_aton('127.0.0.2')+meta['originPort'].to_bytes(2,'big');datagram.sendto(header+payload,('127.0.0.1',port));assert datagram.recvfrom(65535)[0][10:]==payload
       ok=True
      except (OSError,AssertionError):pass
      finally:
       if control:control.close()
      row={'protocol':kind,'payload':transport,'repeat':repeat,'bytes':size if ok else 0,'ok':ok,'seconds':round(time.monotonic()-start,6)};rows.append(row);print(json.dumps(row),file=__import__('sys').stderr,flush=True)
    terminate(child)
  finally:
   for child in children:terminate(child)
 print(json.dumps({'task':'FG-20.1','path':'normal system route, no explicit outer tunnel','serverVersion':meta['serverVersion'],'mihomoVersion':run(a.mihomo,'-v').decode().splitlines()[0],'timeoutSeconds':4,'attempts':rows,'credentialsExported':False,'applicationChanged':False},indent=2))
