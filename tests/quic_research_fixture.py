"""Shared private TUIC v5/Hysteria 2 research profiles, never production settings."""
import json
SNI='quic.fixture.test'
def inbound(kind,host,port,identity,password,cert,key,cc='bbr'):
 users=[{'name':'fixture','uuid':identity,'password':password}] if kind=='tuic' else [{'name':'fixture','password':password}]
 value={'type':kind,'tag':kind,'listen':host,'listen_port':port,'users':users,'tls':{'enabled':True,'server_name':SNI,'alpn':['h3'],'certificate_path':str(cert),'key_path':str(key)}}
 if kind=='tuic':value.update({'congestion_control':cc,'zero_rtt_handshake':False,'heartbeat':'1s','auth_timeout':'3s'})
 else:value['ignore_client_bandwidth']=True
 return value
def server_config(inbounds):return {'log':{'level':'error'},'inbounds':inbounds,'outbounds':[{'type':'direct','tag':'origin'}],'route':{'rules':[{'ip_cidr':['127.0.0.2/32'],'action':'route','outbound':'origin'},{'action':'reject'}]}}
def client_value(kind,host,port,identity,password,pin,mode='native',cc='bbr',negative=None):
 node={'type':kind,'server':host,'port':port,'password':password if negative!='wrong-password' else 'wrong-fixture-password','sni':SNI,'udp':True,'fingerprint':'ff'*32 if negative=='wrong-pin' else pin,'skip-cert-verify':False}
 if kind=='tuic':node.update({'uuid':identity if negative!='wrong-uuid' else '00000000-0000-4000-8000-000000000000','reduce-rtt':False,'fast-open':False,'alpn':['h3'],'udp-relay-mode':mode,'congestion-controller':cc,'heartbeat-interval':1000,'request-timeout':4000})
 return json.dumps({'mihomo':node}) if kind=='tuic' else json.dumps(node)
