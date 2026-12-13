"""Policy checks for the isolated official-client adapter, no network required."""
import importlib.util,pathlib,sys,tomllib,unittest
sys.path.insert(0,str(pathlib.Path(__file__).parent))
spec=importlib.util.spec_from_file_location('trust_fixture',pathlib.Path(__file__).with_name('trusttunnel-native.py'))
fixture=importlib.util.module_from_spec(spec);spec.loader.exec_module(fixture)
class TrustTunnelConfig(unittest.TestCase):
 def config(self,protocol='http2',**changes):
  args=dict(host='fixture.test',address='127.0.0.1:18443',username='fixture',password='secret',certificate='fixture certificate',protocol=protocol);args.update(changes)
  return tomllib.loads(fixture.client_config(**args))
 def test_no_declared_direct_exclusions(self):
  c=self.config();self.assertEqual(c['vpn_mode'],'general');self.assertTrue(c['killswitch_enabled']);self.assertEqual(c['exclusions'],[]);self.assertFalse(c['exclusions_preresolve_enabled'])
 def test_tls_identity_is_required(self):
  e=self.config()['endpoint'];self.assertFalse(e['skip_verification']);self.assertEqual(e['hostname'],'fixture.test');self.assertEqual(e['certificate'],'fixture certificate')
 def test_transport_is_explicit_and_no_tun_or_global_dns(self):
  for protocol in ['http2','http3']:
   c=self.config(protocol);self.assertEqual(c['endpoint']['upstream_protocol'],protocol);self.assertEqual(c['listener'],{'socks':{'address':'127.0.0.1:18080'}});self.assertEqual(c['endpoint']['dns_upstreams'],['tcp://203.0.113.2:15353'])
 def test_credentials_cannot_inject_toml(self):
  value='quote"\n[listener.tun]\nenabled=true\\';c=self.config(password=value,username=value)
  self.assertEqual(c['endpoint']['password'],value);self.assertEqual(c['endpoint']['username'],value);self.assertNotIn('tun',c['listener'])
if __name__=='__main__':unittest.main()
