import base64,hashlib,importlib.util,json,pathlib,shutil,subprocess,sys,tempfile,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
def load(name,file):
 spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/file);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
seed=load('cache_seed','seed-release-build.py');reuse=load('cache_reuse','reuse-release-modules.py');downloader=load('cache_download','get-release.py')
import test_release_bundles as bundle_fixture
class ReleaseCache(unittest.TestCase):
 def release(self,version,platform='linux-arm64',**extra):
  return dict(tag_name='v'+version,assets=[{'name':n} for n in ['release-index.json','release-index.sig',f'freedomgate-{version}-{platform}.tar.gz',f'freedomgate-{version}-sources-{platform}.tar.gz']],**extra)
 def test_selects_newest_older_complete_normal_release_numerically(self):
  rows=[self.release(v) for v in ['0.2.1','0.2.9','0.2.10','0.2.12','0.2.11']]+[self.release('0.2.13',prerelease=True),self.release('0.2.14',draft=True),self.release('0.2.15','linux-amd64')]
  rows+=[{'tag_name':'build-v0.2.19','assets':[]},self.release('1.0.0'),{'tag_name':'v0.2.18','assets':[]}]
  self.assertEqual(seed.candidates(rows,'0.2.20','linux-arm64'),['0.2.12','0.2.11','0.2.10','0.2.9','0.2.1'])
  self.assertEqual(seed.candidates(rows,'0.2.12','linux-arm64')[0],'0.2.11')
 def test_n_plus_one_selects_n_without_a_pinned_baseline(self):
  self.assertEqual(seed.candidates([self.release('0.2.0'),self.release('0.2.3')],'0.2.4','linux-arm64'),['0.2.3','0.2.0'])
 def test_unverified_or_unavailable_candidate_is_cleaned_and_older_is_tried(self):
  with tempfile.TemporaryDirectory() as tmp:
   work=pathlib.Path(tmp);calls=[]
   def download(args,**kwargs):
    calls.append(args);dest=pathlib.Path(args[args.index('--output')+1]);dest.mkdir();(dest/'partial').write_text('not trusted')
    if len(calls)==1:raise subprocess.CalledProcessError(1,args)
    pathlib.Path(args[args.index('--sources-output')+1]).write_text('verified sources')
   previous,version=seed.select_base(ROOT,work,'linux-arm64',['0.2.3','0.2.2'],download)
   self.assertEqual(version,'0.2.2');self.assertEqual(previous,work/'release');self.assertEqual(len(list(work.glob('candidate-*'))),0)
   self.assertEqual(calls[0][calls[0].index('--platform')+1],'linux-arm64')
 def test_no_cache_leaves_no_partial_output(self):
  with tempfile.TemporaryDirectory() as tmp:
   with patch('subprocess.run',side_effect=OSError('offline')):
    result=seed.select_base(ROOT,pathlib.Path(tmp),'linux-amd64',['0.2.3'],subprocess.run)
   self.assertEqual(result,(None,None));self.assertEqual(list(pathlib.Path(tmp).iterdir()),[])
 def test_discovery_offline_does_not_block_a_fresh_build(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=pathlib.Path(tmp);(root/'package.json').write_text(json.dumps({'version':'0.2.4'}))
   with patch.object(seed,'ROOT',root),patch.object(seed,'discover',side_effect=OSError('offline')),patch.object(sys,'argv',['seed-release-build.py','--platform','linux-arm64','--work',str(root/'work'),'--modules',str(root/'modules')]):seed.main()
   self.assertEqual(list((root/'work').iterdir()),[]);self.assertFalse((root/'modules').exists())
 def test_component_keys_reuse_new_version_but_skip_only_changed_input(self):
  for platform in ['linux-arm64','linux-amd64']:
   fixture=bundle_fixture.ReleaseBundles();fixture.setUp()
   try:
    source=fixture.root
    scripts=source/'scripts';scripts.mkdir()
    for file in ['fetch-tor.py','build-lantern.py','build-outline.sh','build-geph.py','patch-geph.py']:
     shutil.copy2(ROOT/'scripts'/file,scripts/file)
    for name in ['runtime.lock.json','geph.lock.json']:shutil.copy2(ROOT/'packaging'/name,source/'packaging'/name)
    for name in ['lantern','outline','geph']:
     f=source/'server'/name/'input.txt';f.parent.mkdir(parents=True,exist_ok=True);f.write_text('compiler input')
    for name in ['egress.rs','COPYING.txt']:(source/'server/geph'/name).write_text(name)
    (source/'server/access-points').mkdir();shutil.copy2(ROOT/'server/access-points/assets.json',source/'server/access-points/assets.json')
    lantern_lock=source/'packaging/lantern.lock.json';updated=json.loads(lantern_lock.read_text());updated['version']='new-module-in-N';lantern_lock.write_text(json.dumps(updated))
    fixture.seed(platform)
    target=source.parent/(source.name+'-target');shutil.copytree(source,target)
    try:
     for _,folder in reuse.bundles.layout(target,platform).values():shutil.rmtree(folder)
     (target/'server/lantern/input.txt').write_text('changed compiler input')
     copied=reuse.reuse(source,target,platform)
     self.assertEqual(set(copied),{'tor','outline','geph'})
     # A second build with identical inputs reuses the N binaries, including a changed module version.
     (target/'server/lantern/input.txt').write_text('compiler input')
     self.assertEqual(reuse.reuse(source,target,platform),['lantern'])
    finally:shutil.rmtree(target)
   finally:fixture.tearDown()
 def test_corrupt_bundle_does_not_disable_other_component_verification(self):
  fixture=bundle_fixture.ReleaseBundles();fixture.setUp()
  try:
   source=fixture.root
   (source/'scripts').mkdir();shutil.copy2(ROOT/'scripts/fetch-tor.py',source/'scripts/fetch-tor.py')
   fixture.seed('linux-arm64');inventory=reuse.bundles.layout(source,'linux-arm64');(inventory['outline'][1]/'outline-bridge').write_bytes(b'broken')
   (source/'server/access-points').mkdir();shutil.copy2(ROOT/'server/access-points/assets.json',source/'server/access-points/assets.json')
   target=source.parent/(source.name+'-target');shutil.copytree(source,target)
   try:
    for _,folder in reuse.bundles.layout(target,'linux-arm64').values():shutil.rmtree(folder)
    self.assertEqual(reuse.reuse(source,target,'linux-arm64'),['tor'])
    self.assertFalse(reuse.bundles.layout(target,'linux-arm64')['outline'][1].exists())
   finally:shutil.rmtree(target)
  finally:fixture.tearDown()
 def test_binary_modules_are_seeded_independently_of_unrelated_lock_changes(self):
  for platform in ['linux-arm64','linux-amd64']:
   with tempfile.TemporaryDirectory() as tmp:
    base=pathlib.Path(tmp);source=base/'source';target=base/'target';modules=base/'modules'
    for root in [source,target]:
     (root/'packaging').mkdir(parents=True);(root/'scripts').mkdir()
     shutil.copy2(ROOT/'packaging/modules.lock.json',root/'packaging/modules.lock.json')
     for name in ['fetch-modules.py','prepare-modules.py','install_support.py']:shutil.copy2(ROOT/'scripts'/name,root/'scripts'/name)
    lock=json.loads((source/'packaging/modules.lock.json').read_text());prebuilt=source/'packaging/prebuilt';header=bytearray(32);header[:6]=bytes.fromhex('7f454c460201');header[18:20]=(183 if platform=='linux-arm64' else 62).to_bytes(2,'little')
    versions={}
    for row in lock['modules']:
     folder=prebuilt/'modules'/row['id']/row['version'];folder.mkdir(parents=True);(folder/row['binary']).write_bytes(header);versions[row['id']]=row['version']
    zapret=next(r for r in lock['sourceModules'] if r['id']=='zapret2');folder=prebuilt/'modules/zapret2'/zapret['commit'];folder.mkdir(parents=True);(folder/'nfqws2').write_bytes(header);(folder/'lua').mkdir();versions['zapret']='../zapret2/'+zapret['commit']
    (prebuilt/'runtime/bin').mkdir(parents=True);(prebuilt/'runtime/bin/node').write_bytes(header)
    kit={'schema':1,'platform':platform,'nodeVersion':'24.1.0','modules':versions,'files':{str(p.relative_to(source)):{'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in prebuilt.rglob('*') if p.is_file()}}
    (prebuilt/'kit.json').write_text(json.dumps(kit))
    lock['modules'][0]['version']='next';lock['sourceModules'].append({'id':'unrelated-data','commit':'new'})
    (target/'packaging/modules.lock.json').write_text(json.dumps(lock))
    self.assertEqual(set(seed.seed_modules(source,target,platform,modules)),{'xray','adguard','zapret'})
    self.assertFalse((modules/'mihomo').exists());self.assertTrue((modules/'zapret/current/nfqws2').is_file())
    (target/'scripts/prepare-modules.py').write_text('changed compiler recipe')
    self.assertEqual(set(seed.seed_modules(source,target,platform,base/'recipe-changed')),{'xray','adguard'})
    # A signed kit can still contain an incompatible component; retain the others.
    xray=prebuilt/'modules/xray'/versions['xray']/'xray';bad_header=bytearray(header);bad_header[18:20]=(62 if platform=='linux-arm64' else 183).to_bytes(2,'little');xray.write_bytes(bad_header)
    kit['files'][str(xray.relative_to(source))]['sha256']=hashlib.sha256(bad_header).hexdigest();(prebuilt/'kit.json').write_text(json.dumps(kit))
    self.assertEqual(seed.seed_modules(source,target,platform,base/'wrong-component'),['adguard'])
    # Matching a lock is not sufficient for a binary from the wrong architecture.
    modules2=base/'wrong';kit['platform']='linux-amd64' if platform=='linux-arm64' else 'linux-arm64';(prebuilt/'kit.json').write_text(json.dumps(kit))
    with self.assertRaisesRegex(ValueError,'architecture'):seed.seed_modules(source,target,platform,modules2)
 def test_downloader_signature_and_archive_hash_are_mandatory(self):
  with tempfile.TemporaryDirectory() as tmp:
   base=pathlib.Path(tmp);(base/'packaging').mkdir();key=base/'key';public=base/'packaging/release-signing.pem'
   subprocess.run(['openssl','genpkey','-algorithm','ED25519','-out',str(key)],check=True,capture_output=True);subprocess.run(['openssl','pkey','-in',str(key),'-pubout','-out',str(public)],check=True,capture_output=True)
   data=b'fixture archive';asset={'name':'freedomgate-0.2.3-linux-arm64.tar.gz','size':len(data),'sha256':hashlib.sha256(data).hexdigest()};index=json.dumps({'schema':1,'version':'0.2.3','commit':'a'*40,'assets':{'linux-arm64':asset}}).encode();(base/'index').write_bytes(index)
   subprocess.run(['openssl','pkeyutl','-sign','-inkey',str(key),'-rawin','-in',str(base/'index'),'-out',str(base/'sig')],check=True,capture_output=True)
   temporary_directory=tempfile.TemporaryDirectory
   for failure in ['signature','checksum']:
    def get(url,path,limit):
     path.write_bytes((index+b' ' if failure=='signature' else index) if url.endswith('release-index.json') else base64.b64encode((base/'sig').read_bytes()) if url.endswith('release-index.sig') else b'corrupted')
    with patch.object(downloader,'ROOT',base),patch.object(downloader,'get',side_effect=get),patch.object(tempfile,'TemporaryDirectory',side_effect=lambda **kw:temporary_directory(dir=base,prefix=kw['prefix'])),patch('platform.system',return_value='Linux'),patch('platform.machine',return_value='aarch64'),patch.object(sys,'argv',['get-release.py','--version','0.2.3','--platform','linux-arm64','--output',str(base/'out')]):
     with self.assertRaises((ValueError,subprocess.CalledProcessError)):downloader.main()
    self.assertFalse((base/'out').exists())
if __name__=='__main__':unittest.main()
