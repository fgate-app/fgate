"""Offline installer tests: no real host modules or external downloads."""
import contextlib,gzip,importlib.util,io,json,os,pathlib,sys,tempfile,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import install_support as support
spec=importlib.util.spec_from_file_location('fetch_core_modules',ROOT/'scripts/fetch-modules.py')
fetch=importlib.util.module_from_spec(spec);spec.loader.exec_module(fetch)

def elf(platform):
    value=bytearray(64);value[:6]=b'\x7fELF\x02\x01';value[18:20]=(183 if platform=='linux-arm64' else 62).to_bytes(2,'little');return bytes(value)

class CoreReuse(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name);self.output=self.root/'modules'
        self.module=next(m for m in json.loads((ROOT/'packaging/modules.lock.json').read_text())['modules'] if m['id']=='mihomo')
    def tearDown(self):self.temp.cleanup()
    def install(self,version='v1.19.35',platform='linux-arm64',current=True):
        folder=self.output/'mihomo'/version;folder.mkdir(parents=True,exist_ok=True)
        binary=folder/'mihomo';binary.write_bytes(elf(platform));binary.chmod(0o755)
        manifest={'version':version,'sha256':'a'*64,'binarySha256':support.digest(binary)}
        (folder/'manifest.json').write_text(json.dumps(manifest));(folder/'private.conf').write_text('private fixture');(folder/'private.conf').chmod(0o600)
        if current:(folder.parent/'current').symlink_to(version)
        return folder,manifest
    def run_fetch(self,reuse=True,platform='linux-arm64',download=None,only='mihomo'):
        args=['fetch-modules.py','--platform',platform,'--output',str(self.output),*(['--only',only] if only else []),*(['--reuse-installed'] if reuse else [])]
        with patch.object(sys,'argv',args),patch.object(fetch,'verified_download',side_effect=download or AssertionError('Unexpected network download')) as request,contextlib.redirect_stdout(io.StringIO()) as output:
            fetch.main()
        return request,output.getvalue()
    def test_offline_reuses_older_and_newer_current_on_both_architectures(self):
        for platform in ['linux-arm64','linux-amd64']:
            for version in ['v1.19.35','v99.0.0']:
                with self.subTest(platform=platform,version=version):
                    self.output=self.root/(platform+version);folder,manifest=self.install(version,platform)
                    original=(folder/'manifest.json').read_bytes();request,output=self.run_fetch(platform=platform)
                    request.assert_not_called();self.assertIn('FG_MODULE_STAGE mihomo reuse 100',output)
                    self.assertEqual(os.readlink(folder.parent/'current'),version);self.assertEqual((folder/'manifest.json').read_bytes(),original)
                    self.assertEqual((folder/'private.conf').stat().st_mode&0o777,0o600)
                    self.assertFalse((folder.parent/self.module['version']).exists())
                    row=json.loads((self.output/'manifest.json').read_text())[0]
                    self.assertEqual(row['version'],version);self.assertEqual(row['binarySha256'],manifest['binarySha256']);self.assertEqual(row['sha256'],'a'*64)
    def test_fresh_install_still_downloads_pin_and_initializes_current(self):
        def download(url,path,sha):
            self.assertIn('/'+self.module['version']+'/',url);self.assertEqual(sha,self.module['platforms']['linux-arm64']['sha256']);path.write_bytes(gzip.compress(elf('linux-arm64')))
        request,_=self.run_fetch(download=download);request.assert_called_once()
        self.assertEqual(os.readlink(self.output/'mihomo/current'),self.module['version'])
        self.assertEqual((self.output/'mihomo/current/mihomo').read_bytes(),elf('linux-arm64'))
    def test_build_without_reuse_still_prepares_exact_pin(self):
        folder,_=self.install()
        request,_=self.run_fetch(reuse=False,download=lambda _url,path,_sha:path.write_bytes(gzip.compress(elf('linux-arm64'))));request.assert_called_once()
        self.assertTrue((folder.parent/self.module['version']/'mihomo').is_file())
        self.assertEqual(json.loads((self.output/'manifest.json').read_text())[0]['version'],self.module['version'])
        self.assertEqual(os.readlink(folder.parent/'current'),'v1.19.35')
    def test_legacy_verified_directory_seeds_link_to_old_binary_offline(self):
        folder,_=self.install('v1.19.33',current=False);request,_=self.run_fetch();request.assert_not_called()
        self.assertEqual(os.readlink(folder.parent/'current'),'v1.19.33');self.assertFalse((folder.parent/self.module['version']).exists())
    def test_current_is_preferred_to_an_old_legacy_directory(self):
        self.install('v1.19.33',current=False);folder,_=self.install('v1.19.35');self.run_fetch()
        self.assertEqual(os.readlink(folder.parent/'current'),'v1.19.35')
    def test_all_independently_updated_core_modules_are_reused(self):
        self.install()
        for id,binary,version in [('xray','xray','v26.12.22'),('adguard','AdGuardHome','v0.107.80')]:
            folder=self.output/id/version;folder.mkdir(parents=True);(folder/binary).write_bytes(elf('linux-arm64'));(folder/binary).chmod(0o755)
            (folder/'manifest.json').write_text(json.dumps({'version':version,'binarySha256':support.digest(folder/binary)}));(folder.parent/'current').symlink_to(version)
        request,_=self.run_fetch(only=None);request.assert_not_called()
        self.assertEqual({row['id']:row['version'] for row in json.loads((self.output/'manifest.json').read_text())},{'mihomo':'v1.19.35','xray':'v26.12.22','adguard':'v0.107.80'})
    def test_corrupt_later_module_fails_before_any_missing_module_download(self):
        folder=self.output/'xray'/'broken';folder.mkdir(parents=True);(folder.parent/'current').symlink_to('broken')
        with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch(only=None)
        self.assertFalse((self.output/'mihomo'/self.module['version']).exists())
    def test_relative_output_directory_can_reuse_existing_module(self):
        self.output=self.root/'relative';self.install()
        with contextlib.chdir(self.root):
            self.output=pathlib.Path('relative');self.run_fetch()
        self.assertEqual(os.readlink(self.root/'relative/mihomo/current'),'v1.19.35')
    def test_unverifiable_or_damaged_current_fails_without_download(self):
        for case in ['hash','missing-hash','manifest','architecture','executable','missing-binary','extra-file','manifest-symlink','binary-symlink','platform']:
            with self.subTest(case=case):
                self.output=self.root/case;folder,record=self.install()
                if case=='hash':(folder/'mihomo').write_bytes(b'corrupt')
                elif case=='missing-hash':record.pop('binarySha256')
                elif case=='architecture':
                    (folder/'mihomo').write_bytes(elf('linux-amd64'));record['binarySha256']=support.digest(folder/'mihomo')
                elif case=='executable':(folder/'mihomo').chmod(0o644)
                elif case=='missing-binary':(folder/'mihomo').unlink()
                elif case=='extra-file':record['files']={'missing.dat':'b'*64}
                elif case=='platform':record['platform']='linux-amd64'
                (folder/'manifest.json').write_text(json.dumps(record))
                if case=='manifest':(folder/'manifest.json').write_text('not-json')
                elif case=='manifest-symlink':
                    other=folder/'other.json';other.write_text(json.dumps(record));(folder/'manifest.json').unlink();(folder/'manifest.json').symlink_to(other.name)
                elif case=='binary-symlink':
                    (folder/'mihomo').rename(folder/'other');(folder/'mihomo').symlink_to('other')
                with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch()
                self.assertEqual(os.readlink(folder.parent/'current'),'v1.19.35');self.assertFalse((folder.parent/self.module['version']).exists())
    def test_broken_and_escaping_links_fail_instead_of_hiding_problem(self):
        for target in ['absent','../outside']:
            with self.subTest(target=target):
                self.output=self.root/('broken' if target=='absent' else 'escape');directory=self.output/'mihomo';directory.mkdir(parents=True)
                if target!='absent':
                    outside=self.output/'outside';outside.mkdir();(outside/'mihomo').write_bytes(elf('linux-arm64'));(outside/'mihomo').chmod(0o755)
                    (outside/'manifest.json').write_text(json.dumps({'version':'v1.19.35','binarySha256':support.digest(outside/'mihomo')}))
                (directory/'current').symlink_to(target)
                with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch()
                self.assertEqual(os.readlink(directory/'current'),target)
    def test_module_directory_cannot_redirect_verification_outside_the_module_root(self):
        folder,_=self.install();module=folder.parent;external=self.root/'external-module';module.rename(external);module.symlink_to(external,target_is_directory=True)
        with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch()
        self.assertEqual(os.readlink(module/'current'),'v1.19.35')
    def test_files_hash_manifest_from_legacy_install_can_be_reused(self):
        folder,record=self.install();record['files']={'mihomo':record.pop('binarySha256')};(folder/'manifest.json').write_text(json.dumps(record))
        self.run_fetch();self.assertEqual(json.loads((self.output/'manifest.json').read_text())[0]['files'],record['files'])
    def test_public_inventory_does_not_copy_arbitrary_private_metadata(self):
        folder,record=self.install();record['privateToken']='PRIVATE_METADATA_FIXTURE';manifest=folder/'manifest.json';manifest.write_text(json.dumps(record));manifest.chmod(0o600)
        self.run_fetch();self.assertNotIn('PRIVATE_METADATA_FIXTURE',(self.output/'manifest.json').read_text())
        self.assertEqual(json.loads(manifest.read_text()),record);self.assertEqual(manifest.stat().st_mode&0o777,0o600)
    def test_file_change_during_checksum_verification_is_rejected(self):
        folder,_=self.install();original=support.digest
        def changing_digest(path):
            value=original(path)
            if path.name=='mihomo':path.write_bytes(elf('linux-arm64')+b'changed')
            return value
        with patch.object(support,'digest',side_effect=changing_digest):
            with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch()
        self.assertFalse((folder.parent/self.module['version']).exists())
    def test_manifest_change_during_verification_is_rejected(self):
        folder,record=self.install();original=support.digest
        def changing_digest(path):
            value=original(path);(folder/'manifest.json').write_text(json.dumps({**record,'version':'v99.0.0'}));return value
        with patch.object(support,'digest',side_effect=changing_digest):
            with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch()
    def test_current_change_between_planning_and_reuse_is_rejected(self):
        folder,_=self.install();newer,_=self.install('v99.0.0',current=False);original=fetch.installed_locked_module
        def changed_selection(*args):
            result=original(*args);current=folder.parent/'current';current.unlink();current.symlink_to(newer.name);return result
        with patch.object(fetch,'installed_locked_module',side_effect=changed_selection):
            with self.assertRaisesRegex(ValueError,'Repair the module'):self.run_fetch()
        self.assertEqual(os.readlink(folder.parent/'current'),'v99.0.0');self.assertFalse((folder.parent/self.module['version']).exists())
    def test_prepare_forwards_reuse_only_when_installer_requests_it(self):
        spec=importlib.util.spec_from_file_location('prepare_core_modules',ROOT/'scripts/prepare-modules.py');prepare=importlib.util.module_from_spec(spec);spec.loader.exec_module(prepare)
        for reuse in [False,True]:
            output=self.root/('prepare-reuse' if reuse else 'prepare-build');args=['prepare-modules.py','--platform','linux-arm64','--output',str(output),*(['--reuse-installed'] if reuse else [])]
            with patch.object(sys,'argv',args),patch.object(prepare.subprocess,'run') as run,patch.object(prepare,'build_zapret'),contextlib.redirect_stdout(io.StringIO()):prepare.main()
            self.assertEqual('--reuse-installed' in run.call_args.args[0],reuse)

if __name__=='__main__':unittest.main()
