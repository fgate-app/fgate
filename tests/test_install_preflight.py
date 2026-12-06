import importlib.util,json,os,pathlib,subprocess,tempfile,unittest
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('preflight',pathlib.Path(__file__).resolve().parents[1]/'scripts/install-preflight.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class PreflightTests(unittest.TestCase):
 def test_scoped_wildcard_from_mihomo_is_valid_and_still_conflicts(self):
  parsed=module.listeners('udp UNCONN 0 0 *%eno1:60170 *:* users:(("mihomo",pid=123,fd=1))')
  self.assertEqual(parsed[0]['host'],'*')
  obj,_=self.fixture(sockets='tcp LISTEN 0 128 *%eno1:80 *:* users:(("nginx",pid=9,fd=1))')
  report=obj.check();self.assertFalse(report['ok']);self.assertTrue(any(row['code']=='port-conflict' for row in report['checks']))
 def fixture(self,sockets='',firewall=None,legacy='',env='',units='',properties='',missing=()):
  calls=[]
  def run(args):
   calls.append(args)
   if args[0] in missing:raise FileNotFoundError(args[0])
   if args[:2]==['systemctl','show']:return properties or 'LoadState=not-found\n'
   if args[0]=='systemctl':return units
   if args[0]=='ss':return sockets
   if args[0]=='ip':return '[]'
   if args[0]=='nft':return json.dumps({'nftables':firewall or []})
   if args[0]=='iptables-save':return legacy
   raise AssertionError(args)
  def read(path):
   if path=='/etc/freedomgate/freedomgate.env':return env
   if path=='/etc/resolv.conf':return 'nameserver 1.1.1.1\nsearch PRIVATE-HOST-DOMAIN\n'
   if path.startswith('/proc/'):return '0::/system.slice/freedomgate.service\n' if '/123/' in path else '0::/system.slice/old-gateway.service\n'
   raise FileNotFoundError(path)
  obj=module.Preflight(run=run,read=read,space=lambda p:{'path':'/fixture','freeBytes':8*module.GIB,'freeInodes':50000},uid=0)
  return obj,calls
 def test_clean_and_neighbours_are_preserved_and_no_mutation(self):
  obj,calls=self.fixture(sockets='tcp LISTEN 0 128 0.0.0.0:8123 0.0.0.0:* users:(("homeassistant",pid=9,fd=1))\ntcp LISTEN 0 128 0.0.0.0:6052 0.0.0.0:* users:(("esphome",pid=10,fd=1))')
  report=obj.check();self.assertTrue(report['ok']);self.assertEqual(len([x for x in report['checks'] if x['code']=='neighbour-service']),2)
  self.assertNotIn('PRIVATE-HOST-DOMAIN',json.dumps(report));self.assertEqual(len(report['plan']),3)
  for call in calls:self.assertNotIn(call[0],['apt-get','curl','modprobe','rm','sysctl']);self.assertFalse(any(x in call for x in ['stop','restart','disable','delete','flush']))
 def test_ports_80_53_7890_and_process_identity(self):
  obj,_=self.fixture(sockets='\n'.join([f'{proto} {state} 0 128 0.0.0.0:{port} 0.0.0.0:* users:(("{name}",pid=9,fd=1))' for proto,state,port,name in [('tcp','LISTEN',80,'nginx'),('udp','UNCONN',53,'dnsmasq'),('tcp','LISTEN',7890,'mihomo')]]))
  report=obj.check();self.assertFalse(report['ok']);text=json.dumps(report)
  for name in ['nginx','dnsmasq','mihomo']:self.assertIn(name,text)
  self.assertEqual({x['port'] for x in report['checks'] if x['level']=='error'},{80,53,7890})
 def test_update_own_units_are_not_conflicts_but_process_name_is_not_trusted(self):
  for pid,ok in [(123,True),(9,False)]:
   obj,_=self.fixture(sockets=f'tcp LISTEN 0 128 127.0.0.1:7890 *:* users:(("mihomo",pid={pid},fd=1))');self.assertEqual(obj.check()['ok'],ok)
 def test_ipv6_wildcard_and_separate_management_address(self):
  obj,_=self.fixture(sockets='tcp LISTEN 0 128 [::]:80 [::]:* users:(("nginx",pid=9,fd=1))');self.assertFalse(obj.check()['ok'])
  obj,_=self.fixture(sockets='tcp LISTEN 0 128 192.0.2.2:80 *:* users:(("nginx",pid=9,fd=1))',env='HOST=192.0.2.3\nPORT=80');self.assertTrue(obj.check()['ok'])
 def test_system_resolver_loopback_can_coexist(self):
  obj,_=self.fixture(sockets='udp UNCONN 0 128 127.0.0.53:53 *:* users:(("systemd-resolve",pid=9,fd=1))');report=obj.check();self.assertTrue(report['ok']);self.assertTrue(any(x['code']=='existing-dns-dhcp' for x in report['checks']))
 def test_old_firewall_legacy_rules_and_other_apps(self):
  obj,_=self.fixture(firewall=[{'chain':{'table':'filter','name':'MIHOMO_UPLINK'}}],legacy=':CLASH - [0:0]\n-A DOCKER-USER -j MIHOMO_UPLINK\n')
  report=obj.check();self.assertFalse(report['ok']);self.assertTrue(any(x['code']=='old-firewall' for x in report['checks']));self.assertTrue(any(x['code']=='old-iptables' for x in report['checks']))
  obj,_=self.fixture(firewall=[{'table':{'name':'docker'}},{'chain':{'table':'freedomgate_nat','name':'prerouting'}}]);self.assertTrue(obj.check()['ok'])
 def test_missing_tools_and_nonroot_cannot_claim_success(self):
  obj,_=self.fixture(missing=('ss','nft'));self.assertFalse(obj.check()['ok']);obj,_=self.fixture();obj.uid=1000;self.assertFalse(obj.check()['ok'])
 def test_space_uses_destination_partitions_and_inode_limits(self):
  obj,_=self.fixture();paths=[]
  def space(p):paths.append(p);return {'path':'/fixture','freeBytes':10*module.GIB,'freeInodes':1 if p.startswith('/opt') else 100000}
  obj.space=space
  with patch.dict(os.environ,{'TMPDIR':'/limited-temp'}):report=obj.check()
  self.assertFalse(report['ok']);self.assertIn('/limited-temp',paths);self.assertIn('/var/lib/freedomgate',paths)
 def test_effective_env_and_shell_values_never_execute(self):
  obj,_=self.fixture(env='HOST=127.0.0.1\nPORT="8080"',properties='Environment=PORT=80 HOST=0.0.0.0\nEnvironmentFiles=/etc/freedomgate/freedomgate.env (ignore_errors=yes)\nDropInPaths=/etc/systemd/system/freedomgate.service.d/local.conf\n');self.assertTrue(obj.check()['ok']);self.assertEqual(obj.environment['PORT'],'8080')
  obj,_=self.fixture(env='PORT=$(touch /tmp/NEVER)');report=obj.check();self.assertFalse(report['ok']);self.assertTrue(any(x['code']=='environment-unreadable' for x in report['checks']))
 def test_ipv4_wildcard_does_not_claim_ipv6_only_address(self):
  self.assertFalse(module.overlap('0.0.0.0','::1'));self.assertTrue(module.overlap('::','127.0.0.1'))
 def test_internal_port_collision_is_detected_even_before_processes_start(self):
  obj,_=self.fixture(env='PORT=7890');self.assertFalse(obj.check()['ok']);self.assertTrue(any(x['code']=='internal-port-conflict' for x in obj.items))
 def test_installer_does_not_chmod_an_existing_external_tmpdir(self):
  text=(pathlib.Path(__file__).resolve().parents[1]/'scripts/install.sh').read_text();block=text[text.index('if [ -n "${TMPDIR:-}" ];then'):text.index('export GOPATH')]
  with tempfile.TemporaryDirectory() as folder:
   target=pathlib.Path(folder)/'shared';target.mkdir(mode=0o755);before=target.stat().st_mode
   result=subprocess.run(['sh','-ec',block],env={**os.environ,'TMPDIR':str(target),'build_cache':str(pathlib.Path(folder)/'cache')},capture_output=True)
   self.assertEqual(result.returncode,0,result.stderr);self.assertEqual(target.stat().st_mode,before)
 def test_first_install_missing_unit_is_expected(self):
  obj,calls=self.fixture();original=obj.run
  def run(args):
   if args[:2]==['systemctl','show']:raise subprocess.CalledProcessError(1,args,output='LoadState=not-found\n')
   return original(args)
  obj.run=run;self.assertTrue(obj.check()['ok'])
 def test_optional_env_files_reset_and_required_missing_files(self):
  for flag,ok in [('yes',True),('no',False)]:
   obj,_=self.fixture(properties='EnvironmentFiles=/missing (ignore_errors='+flag+')\n');self.assertEqual(obj.check()['ok'],ok)
  obj,_=self.fixture(env='PORT=7890',properties='Environment=PORT=8080\nEnvironmentFiles=\n');self.assertTrue(obj.check()['ok']);self.assertEqual(obj.environment['PORT'],'8080')
  obj,_=self.fixture(properties='EnvironmentFiles=bad-prefix /missing (ignore_errors=yes)\n');self.assertFalse(obj.check()['ok'])
 def test_unknown_inode_limit_is_not_reported_as_disk_exhaustion(self):
  obj,_=self.fixture();obj.space=lambda p:{'path':'/fixture','freeBytes':10*module.GIB,'freeInodes':None};self.assertTrue(obj.check()['ok'])
 def test_malformed_inventories_fail_closed_instead_of_claiming_success(self):
  for text in ['garbage','tcp LISTEN 0 128 invalid:80 *:*']:
   obj,_=self.fixture(sockets=text);report=obj.check();self.assertFalse(report['ok']);self.assertTrue(any(x['code']=='invalid-sockets' for x in report['checks']))
  for value in [[],{'nftables':None},{'nftables':[{'chain':None}]}]:
   obj,_=self.fixture();original=obj.run;obj.run=lambda args:json.dumps(value) if args[0]=='nft' else original(args);report=obj.check();self.assertFalse(report['ok']);self.assertTrue(any(x['code']=='invalid-firewall' for x in report['checks']))
 def test_localhost_and_normalized_ipv6_bind_conflicts(self):
  self.assertTrue(module.overlap('localhost','::1'));self.assertTrue(module.overlap('0:0:0:0:0:0:0:1','::1'));self.assertTrue(module.overlap('::ffff:127.0.0.1','127.0.0.1'))
 def test_ss_ipv6_zone_after_closing_bracket_is_supported(self):
  parsed=module.listeners('tcp LISTEN 0 32 [fe80::1]%wlan0:53 [::]:* users:(("dnsmasq",pid=123,fd=1))');self.assertEqual(parsed[0]['host'],'fe80::1%wlan0')
  obj,_=self.fixture(sockets='tcp LISTEN 0 32 [fe80::1]%wlan0:53 [::]:* users:(("dnsmasq",pid=123,fd=1))');self.assertTrue(obj.check()['ok'])
 def test_repeated_preflight_has_fresh_findings(self):
  obj,_=self.fixture();first=obj.check();second=obj.check();self.assertEqual(len(first['checks']),len(second['checks']))
if __name__=='__main__':unittest.main()
