import hashlib,importlib.util,json,pathlib,sys,tempfile,unittest,os
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
spec=importlib.util.spec_from_file_location('geph_builder',ROOT/'scripts/build-geph.py');builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)
class GephBuild(unittest.TestCase):
 def setUp(self):
  cache=tempfile.TemporaryDirectory();self.addCleanup(cache.cleanup);environment=patch.dict(os.environ,{'FREEDOMGATE_BUILD_CACHE':cache.name});environment.start();self.addCleanup(environment.stop)
 def test_both_platforms_build_locked_source_and_ship_corresponding_source(self):
  for platform,machine in [('linux-arm64',183),('linux-amd64',62)]:
   with tempfile.TemporaryDirectory() as output:
    def compile(args,cwd,env,**kwargs):
     self.assertEqual(cwd.parent.parent.resolve(),pathlib.Path(os.environ['FREEDOMGATE_BUILD_CACHE']).resolve())
     self.assertIn('--locked',args);self.assertIn('fg_egress::connect',(cwd/'binaries/geph5-client/src/bound_dialer.rs').read_text())
     binary=cwd/'target/release/geph5-client';binary.parent.mkdir(parents=True);header=bytearray(32);header[:6]=bytes.fromhex('7f454c460201');header[18:20]=machine.to_bytes(2,'little');binary.write_bytes(header)
    with patch.object(builder,'run_build',side_effect=compile):target=builder.build(platform,output,cargo='/fixture/cargo')
    manifest=json.loads((target/'manifest.json').read_text());self.assertEqual(manifest['platform'],platform);self.assertEqual(manifest['transport'],'fg-egress-socks-v1');self.assertEqual(manifest['binarySha256'],hashlib.sha256((target/'geph-client').read_bytes()).hexdigest());self.assertTrue((target/'COPYING.txt').is_file());self.assertTrue((target/'corresponding-source.tar.gz').is_file())
 def test_compile_failure_never_publishes_partial_bundle(self):
  with tempfile.TemporaryDirectory() as output,patch.object(builder,'run_build',side_effect=OSError('compiler failed')):
   with self.assertRaises(OSError):builder.build('linux-arm64',output,cargo='/fixture/cargo')
   self.assertEqual(list(pathlib.Path(output).iterdir()),[])
 def test_bad_source_is_rejected_before_toolchain_download(self):
  with tempfile.TemporaryDirectory() as work:
   root=pathlib.Path(work);(root/'packaging').mkdir();lock=json.loads((ROOT/'packaging/geph.lock.json').read_text());lock['source']={'path':'source.tar.gz','sha256':'0'*64};(root/'packaging/geph.lock.json').write_text(json.dumps(lock));(root/'source.tar.gz').write_bytes(b'tampered')
   with patch.object(builder,'ROOT',root),patch.object(builder,'toolchain',side_effect=AssertionError('must not download')):
    with self.assertRaisesRegex(ValueError,'checksum'):builder.build('linux-arm64',root/'output')
if __name__=='__main__':unittest.main()
