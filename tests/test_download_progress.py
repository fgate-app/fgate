import unittest,tempfile,pathlib,sys,io,hashlib,os,time
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
import install_support as support
class Downloads(unittest.TestCase):
 def test_cache_verified_reuse_and_corruption(self):
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder);data=b'fixture';sha=hashlib.sha256(data).hexdigest();events=[]
   with patch.dict(os.environ,{'FREEDOMGATE_DOWNLOAD_CACHE':str(root/'cache')},clear=False),patch.object(support,'download_notice',side_effect=lambda *a:events.append(a)),patch.object(support.urllib.request,'urlopen',side_effect=lambda *a,**k:io.BytesIO(data)) as fetch:
    support.verified_download('https://fixture.test/PRIVATE',root/'first',sha);support.verified_download('https://fixture.test/PRIVATE',root/'second',sha);self.assertEqual(fetch.call_count,1);self.assertEqual(events[-1][-1],'reuse');(root/'cache'/sha).write_bytes(b'bad');support.verified_download('https://fixture.test/PRIVATE',root/'third',sha);self.assertEqual(fetch.call_count,2);self.assertFalse(list(root.glob('*.download-*')))
 def test_checksum_rejects_partial_and_does_not_cache(self):
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder)
   with patch.dict(os.environ,{'FREEDOMGATE_DOWNLOAD_CACHE':str(root/'cache')}),patch.object(support,'download_notice'),patch.object(support.urllib.request,'urlopen',return_value=io.BytesIO(b'bad')):
    with self.assertRaisesRegex(ValueError,'checksum'):support.verified_download('https://fixture.test/PRIVATE',root/'file','0'*64)
   self.assertFalse((root/'file').exists());self.assertEqual(list((root/'cache').iterdir()),[]);self.assertFalse(list(root.glob('*.download-*')))
 def test_timeout_has_heartbeat_and_no_private_url_in_error(self):
  events=[];clock=time.time;offset=[0]
  class Slow(io.BytesIO):
   def read1(self,size):
    if self.tell():offset[0]=10;time.sleep(1.1);raise TimeoutError('PRIVATE_URL_TOKEN')
    return super().read1(size)
  with tempfile.TemporaryDirectory() as folder,patch.dict(os.environ,{},clear=False),patch.object(support,'download_notice',side_effect=lambda *a:events.append(a)),patch.object(support.time,'time',side_effect=lambda:clock()+offset[0]),patch.object(support.urllib.request,'urlopen',return_value=Slow(b'a')):
   with self.assertRaisesRegex(ValueError,'timed out') as error:support.verified_download('https://fixture.test/PRIVATE',pathlib.Path(folder)/'archive','0'*64)
   self.assertNotIn('PRIVATE',str(error.exception));self.assertTrue(any(e[-1]=='waiting' for e in events));self.assertEqual(events[-1][-1],'failed');self.assertFalse(list(pathlib.Path(folder).glob('*.download-*')))
 def test_external_adapter_receives_url_over_stdin_and_sanitizes_failure(self):
  import subprocess
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder);data=b'fixture';sha=hashlib.sha256(data).hexdigest();calls=[]
   def run(args,**options):
    calls.append((args,options));pathlib.Path(args[2]).write_bytes(data);return subprocess.CompletedProcess(args,0)
   environment={'FREEDOMGATE_RESOURCE_JOB':'private-job','FREEDOMGATE_RESOURCE_NODE':'node','FREEDOMGATE_RESOURCE_SCRIPT':'adapter','FREEDOMGATE_DOWNLOAD_CACHE':str(root/'cache')}
   with patch.dict(os.environ,environment),patch.object(support,'download_notice'),patch.object(support.subprocess,'run',side_effect=run):support.verified_download('https://fixture.test/PRIVATE_TOKEN',root/'file',sha)
   self.assertEqual(pathlib.Path(calls[0][0][1]).name,'fetch-update-resource.mjs');self.assertNotEqual(calls[0][0][1],'adapter');self.assertFalse(any('PRIVATE' in arg for arg in calls[0][0]));self.assertIn(b'PRIVATE_TOKEN',calls[0][1]['input'])
   with patch.dict(os.environ,environment),patch.object(support,'download_notice'),patch.object(support.subprocess,'run',return_value=subprocess.CompletedProcess([],1,stderr=b'PRIVATE_URL')):
    with self.assertRaisesRegex(ValueError,'available paths') as error:support.verified_download('https://fixture.test/PRIVATE',root/'other','0'*64)
   self.assertNotIn('PRIVATE',str(error.exception));self.assertFalse((root/'other').exists())
 def test_build_wrapper_preserves_custom_go_proxy_and_exact_compile_flags(self):
  command=['go','build','-trimpath','-mod=readonly','.'];env={'FREEDOMGATE_DOWNLOAD_PROGRESS':'1'}
  with patch.object(support.subprocess,'check_output',return_value='https://mirror.example/\nsum.golang.org\n'),patch.object(support.subprocess,'run') as run:support.run_build(command,env=env,check=True);self.assertEqual(run.call_args.args[0],command)
  with patch.object(support.subprocess,'check_output',return_value='https://proxy.golang.org,direct\nsum.golang.org\n'),patch.object(support.subprocess,'run') as run:support.run_build(command,env=env,check=True);self.assertEqual(run.call_args.args[0][-len(command):],command)
 def test_progress_only_builder_changes_do_not_force_binary_rebuild(self):
  import importlib.util
  file=pathlib.Path(__file__).resolve().parents[1]/'scripts/reuse-release-modules.py';spec=importlib.util.spec_from_file_location('reuse',file);reuse=importlib.util.module_from_spec(spec);spec.loader.exec_module(reuse)
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder);a=root/'old';b=root/'new'
   for directory in [a,b]:(directory/'scripts').mkdir(parents=True)
   old='from install_support import module_stage\nsubprocess.run(["go","build","-trimpath"])\n';new='from install_support import module_stage,run_build\nrun_build(["go","build","-trimpath"])\n'
   (a/'scripts/build-lantern.py').write_text(old);(b/'scripts/build-lantern.py').write_text(new);names=['scripts/build-lantern.py'];self.assertEqual(reuse.fingerprint(a,names),reuse.fingerprint(b,names));(b/'scripts/build-lantern.py').write_text(new.replace('-trimpath','-race'));self.assertNotEqual(reuse.fingerprint(a,names),reuse.fingerprint(b,names))
if __name__=='__main__':unittest.main()
