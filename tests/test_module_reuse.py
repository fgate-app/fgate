import os,subprocess,hashlib,importlib.util,json,pathlib,shutil,sys,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
spec=importlib.util.spec_from_file_location('reuse_modules',ROOT/'scripts/reuse-release-modules.py');reuse=importlib.util.module_from_spec(spec);spec.loader.exec_module(reuse)
class ReuseTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.source=pathlib.Path(self.tmp.name)/'old';self.target=pathlib.Path(self.tmp.name)/'new'
  def put(name,value):
   file=self.source/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_text(value)
  locks={'tor.lock.json':{'version':'1','platforms':{'linux-arm64':{'sha256':'a'*64}}},'lantern.lock.json':{'version':'1'},'modules.lock.json':{'bundledModules':[{'id':'outline','bridgeVersion':'1'}]},'runtime.lock.json':{'go':'1'}}
  for name,data in locks.items():put('packaging/'+name,json.dumps(data))
  for name in ['fetch-tor.py','install_support.py','build-lantern.py','build-outline.sh']:put('scripts/'+name,'build input')
  put('server/outline/main.go','outline');put('server/lantern/source.go','lantern');put('server/access-points/assets.json',json.dumps({'version':'1','assets':{}}))
  shutil.copytree(self.source,self.target)
  elf=bytearray(20);elf[:6]=b'\x7fELF\x02\x01';elf[18:20]=(183).to_bytes(2,'little')
  for module,(version,folder) in reuse.bundles.layout(self.source,'linux-arm64').items():
   names=reuse.bundles.TOR_FILES if module=='tor' else ['lantern-headless','COPYING.txt','corresponding-source.tar.gz'] if module=='lantern' else ['outline-bridge']
   for name in names:
    file=folder/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(elf)
   if module=='tor':manifest={'version':'1','sha256':'a'*64}
   elif module=='lantern':manifest={'version':'1','binarySha256':hashlib.sha256(elf).hexdigest(),'routing':'proxy-only'}
   else:continue
   (folder/'manifest.json').write_text(json.dumps(manifest))
  manifest=self.source/'packaging/release-bundles/linux-arm64.json';manifest.parent.mkdir();manifest.write_text(json.dumps(reuse.bundles.inventory(self.source,'linux-arm64')))
 def test_identical_verified_inputs_reuse_all_bundles(self):self.assertEqual(set(reuse.reuse(self.source,self.target,'linux-arm64')),{'tor','lantern','outline'})
 def test_adding_geph_keeps_existing_bundles(self):
  (self.target/'packaging/geph.lock.json').write_text(json.dumps({'version':'0.5.5-fg1'}))
  self.assertEqual(set(reuse.reuse(self.source,self.target,'linux-arm64')),{'tor','lantern','outline'})
 def test_source_change_rebuilds_only_affected_component(self):
  (self.target/'server/outline/main.go').write_text('changed');self.assertEqual(set(reuse.reuse(self.source,self.target,'linux-arm64')),{'tor','lantern'})
 def test_changed_tor_lock_does_not_copy_old_tor(self):
  p=self.target/'packaging/tor.lock.json';data=json.loads(p.read_text());data['version']='2';p.write_text(json.dumps(data));self.assertNotIn('tor',reuse.reuse(self.source,self.target,'linux-arm64'))
 def test_changed_tor_fetch_recipe_rebuilds_only_tor(self):
  (self.target/'scripts/fetch-tor.py').write_text('changed extraction recipe')
  self.assertEqual(set(reuse.reuse(self.source,self.target,'linux-arm64')),{'lantern','outline'})
 def test_progress_logging_and_node_only_changes_do_not_rebuild_modules(self):
  p=self.target/'scripts/build-lantern.py';p.write_text(p.read_text()+"\nmodule_stage('lantern','building',35)\n")
  (self.target/'scripts/install_support.py').write_text('new download adapter')
  (self.target/'packaging/runtime.lock.json').write_text(json.dumps({'go':'1','node':'new'}))
  self.assertEqual(set(reuse.reuse(self.source,self.target,'linux-arm64')),{'tor','lantern','outline'})
 def test_verified_regular_binary_and_manifest_are_not_rewritten(self):
  root=pathlib.Path(self.tmp.name)/'cli';(root/'scripts').mkdir(parents=True);(root/'packaging').mkdir()
  for name in ['fetch-modules.py','install_support.py']:shutil.copy2(ROOT/'scripts'/name,root/'scripts'/name)
  module={'id':'mihomo','version':'v1','asset':'module.gz','repository':'fixture/repo','binary':'mihomo','format':'gzip','sha256':'a'*64,'platforms':{'linux-arm64':{'asset':'module.gz','sha256':'a'*64}}}
  (root/'packaging/modules.lock.json').write_text(json.dumps({'modules':[module]}));folder=root/'modules/mihomo/v1';folder.mkdir(parents=True);binary=folder/'mihomo';binary.write_bytes(b'installed binary');manifest=folder/'manifest.json';manifest.write_text(json.dumps({**module,'platform':'linux-arm64','binarySha256':hashlib.sha256(binary.read_bytes()).hexdigest()}));before=[p.stat().st_mtime_ns for p in [binary,manifest]]
  (root/'sitecustomize.py').write_text("import urllib.request\ndef forbidden(*a,**k):raise AssertionError('Unexpected download')\nurllib.request.urlopen=forbidden\n")
  env={k:v for k,v in os.environ.items() if not k.startswith('FREEDOMGATE_RESOURCE_')};env['PYTHONPATH']=str(root)
  result=subprocess.run([sys.executable,str(root/'scripts/fetch-modules.py'),'--platform','linux-arm64','--output',str(root/'modules')],env=env,capture_output=True,text=True)
  self.assertEqual(result.returncode,0,result.stderr);self.assertEqual(before,[p.stat().st_mtime_ns for p in [binary,manifest]])
 def test_frp_cache_copies_only_requested_architecture_and_checks_elf(self):
  assets={'version':'1','assets':{'linux-arm64':'a'*64,'linux-amd64':'b'*64}}
  (self.target/'server/access-points/assets.json').write_text(json.dumps(assets))
  for platform,machine in [('linux-arm64',183),('linux-amd64',62)]:
   folder=self.source/'server/access-points/bin'/platform;folder.mkdir(parents=True)
   elf=bytearray(20);elf[:6]=b'\x7fELF\x02\x01';elf[18:20]=machine.to_bytes(2,'little')
   for name in ['frpc','frps']:(folder/name).write_bytes(elf)
   (folder/'LICENSE').write_text('license')
   (folder/'manifest.json').write_text(json.dumps({'version':'1','sha256':assets['assets'][platform],'files':{name:hashlib.sha256((folder/name).read_bytes()).hexdigest() for name in ['frpc','frps','LICENSE']}}))
  self.assertIn('frp-linux-arm64',reuse.reuse(self.source,self.target,'linux-arm64'))
  self.assertFalse((self.target/'server/access-points/bin/linux-amd64').exists())
  shutil.rmtree(self.target/'server/access-points/bin/linux-arm64')
  folder=self.source/'server/access-points/bin/linux-arm64';(folder/'frpc').write_bytes(b'wrong architecture')
  manifest=json.loads((folder/'manifest.json').read_text());manifest['files']['frpc']=hashlib.sha256((folder/'frpc').read_bytes()).hexdigest();(folder/'manifest.json').write_text(json.dumps(manifest))
  self.assertNotIn('frp-linux-arm64',reuse.reuse(self.source,self.target,'linux-arm64'))
 def test_tampered_or_wrong_architecture_cache_is_rejected(self):
  (self.source/'server/outline/bin/linux-arm64/outline-bridge').write_bytes(b'bad')
  self.assertEqual(set(reuse.reuse(self.source,self.target,'linux-arm64')),{'tor','lantern'})
  self.assertFalse((self.target/'server/outline/bin/linux-arm64').exists())
  self.assertEqual(reuse.reuse(self.source,self.target,'linux-amd64'),[])

class IntermediateModuleTests(unittest.TestCase):
 setUp=ReuseTests.setUp
 def test_core_keeps_verified_old_pins_and_target_sources_unchanged(self):
  from release_artifacts import write_metadata,verify
  metadata={'commit':'a'*40,'localChanges':False,'source':'archive'}
  write_metadata(self.source,metadata)
  (self.target/'packaging/geph.lock.json').write_text(json.dumps({'version':'new'}))
  (self.target/'packaging/tor.lock.json').write_text(json.dumps({'version':'new'}))
  write_metadata(self.target,{'commit':'b'*40,'localChanges':False,'source':'archive'})
  core=pathlib.Path(self.tmp.name)/'core';shutil.copytree(self.target,core)
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  module.stage(self.source,core,'linux-arm64')
  self.assertEqual(json.loads((core/'packaging/tor.lock.json').read_text())['version'],'1')
  self.assertEqual(json.loads((self.target/'packaging/tor.lock.json').read_text())['version'],'new')
  self.assertFalse((core/'server/geph/bin').exists())
  self.assertEqual(verify(core)['updatePhase'],'modules-pending')
  self.assertEqual(verify(core)['commit'],'b'*40)
  self.assertTrue(reuse.bundles.verify(core,'linux-arm64'))
  verify(self.source)
 def test_unchanged_modules_produce_identical_core_and_final_file_inventories(self):
  from release_artifacts import write_metadata
  # Production locks use canonical formatting; only pending metadata differs.
  for path in (self.source/'packaging').glob('*.json'):
   path.write_text(json.dumps(json.loads(path.read_text()),indent=2)+'\n')
  write_metadata(self.source,{'commit':'a'*40,'localChanges':False,'source':'archive'})
  shutil.rmtree(self.target);shutil.copytree(self.source,self.target);write_metadata(self.target,{'commit':'b'*40,'localChanges':False,'source':'archive'})
  core=pathlib.Path(self.tmp.name)/'core';shutil.copytree(self.target,core)
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);module.stage(self.source,core,'linux-arm64')
  self.assertEqual(json.loads((core/'release-manifest.json').read_text())['files'],json.loads((self.target/'release-manifest.json').read_text())['files'])
 def test_damaged_old_module_cannot_enter_intermediate_release(self):
  from release_artifacts import write_metadata
  write_metadata(self.source,{'commit':'a'*40,'localChanges':False,'source':'archive'})
  (self.source/'server/outline/bin/linux-arm64/outline-bridge').write_bytes(b'corrupt')
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  with self.assertRaises(ValueError):module.stage(self.source,self.target,'linux-arm64')

 def test_legacy_core_uses_only_complete_verified_target(self):
  from release_artifacts import write_metadata,verify
  shutil.rmtree(self.target);shutil.copytree(self.source,self.target)
  write_metadata(self.target,{'commit':'b'*40,'localChanges':False,'source':'archive'})
  (self.source/'server/outline/bin/linux-arm64/outline-bridge').write_bytes(b'unknown old binary')
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  module.stage(self.source,self.target,'linux-arm64')
  self.assertEqual(verify(self.target)['updatePhase'],'modules-pending');self.assertTrue(reuse.bundles.verify(self.target,'linux-arm64'));self.assertFalse((self.source/'release-manifest.json').exists())
 def test_legacy_without_target_bundles_fails_closed(self):
  from release_artifacts import write_metadata
  write_metadata(self.target,{'commit':'b'*40,'localChanges':False,'source':'archive'})
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  with self.assertRaises((ValueError,FileNotFoundError)):module.stage(self.source,self.target,'linux-arm64')
 def test_legacy_with_damaged_target_fails_closed(self):
  from release_artifacts import write_metadata
  shutil.rmtree(self.target);shutil.copytree(self.source,self.target);write_metadata(self.target,{'commit':'b'*40,'localChanges':False,'source':'archive'})
  (self.target/'server/outline/bin/linux-arm64/outline-bridge').write_bytes(b'corrupt')
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  with self.assertRaises(ValueError):module.stage(self.source,self.target,'linux-arm64')

 def test_dangling_old_manifest_is_not_legacy(self):
  from release_artifacts import write_metadata
  shutil.rmtree(self.target);shutil.copytree(self.source,self.target);write_metadata(self.target,{'commit':'b'*40,'localChanges':False,'source':'archive'})
  (self.source/'release-manifest.json').symlink_to('missing-manifest')
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  with self.assertRaisesRegex(ValueError,'symlink'):module.stage(self.source,self.target,'linux-arm64')
 def test_intermediate_paths_must_not_overlap(self):
  spec=importlib.util.spec_from_file_location('core_modules',ROOT/'scripts/stage-core-modules.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  for installed,target in [(self.source,self.source/'child'),(self.source/'child',self.source)]:
   with self.assertRaisesRegex(ValueError,'separate'):module.stage(installed,target,'linux-arm64')

if __name__=='__main__':unittest.main()
