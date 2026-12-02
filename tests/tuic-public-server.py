"""Temporary authenticated QUIC endpoints, only forwarding to the loopback echo origin."""
import argparse,hashlib,json,os,pathlib,secrets,socket,subprocess,threading
from native_proxy_fixture import run,tcp_loop,udp_loop,terminate,counts
from quic_research_fixture import inbound,server_config
p=argparse.ArgumentParser();p.add_argument('--root',required=True);p.add_argument('--server',required=True);p.add_argument('--host',required=True);a=p.parse_args();root=pathlib.Path(a.root);os.umask(0o077)
run('openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout',str(root/'key'),'-out',str(root/'cert'),'-days','1','-subj','/CN=quic.fixture.test','-addext','subjectAltName=DNS:quic.fixture.test')
password=secrets.token_urlsafe(24);identity='00000000-0000-4000-8000-'+secrets.token_hex(6);pin=hashlib.sha256(run('openssl','x509','-in',str(root/'cert'),'-outform','DER')).hexdigest();cfg=server_config([inbound(kind,'0.0.0.0',port,identity,password,root/'cert',root/'key') for kind,port in [('tuic',18443),('hysteria2',18444)]]);(root/'server.json').write_text(json.dumps(cfg));run(a.server,'check','-c',str(root/'server.json'))
(root/'client.json').write_text(json.dumps({'host':a.host,'uuid':identity,'password':password,'pin':pin,'ports':{'tuic':18443,'hysteria2':18444},'originPort':18445,'serverVersion':run(a.server,'version').decode().splitlines()[0]}))
t=socket.socket();t.bind(('127.0.0.2',18445));t.listen();u=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);u.bind(('127.0.0.2',18445));threading.Thread(target=tcp_loop,args=(t,),daemon=True).start();threading.Thread(target=udp_loop,args=(u,),daemon=True).start();child=None
try:
 with (root/'private.log').open('wb') as log:
  child=subprocess.Popen([a.server,'run','-c',str(root/'server.json'),'-D',str(root)],stdout=log,stderr=log);child.wait()
finally:
 terminate(child);t.close();u.close();(root/'origin-counts.json').write_text(json.dumps(counts))
