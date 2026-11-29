import json,pathlib,subprocess,sys,tempfile,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
from release_artifacts import provenance,write_metadata,verify,manifest,excluded
class ReleaseArtifacts(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name).resolve();self.source=self.root/'source';self.source.mkdir();(self.source/'app.js').write_text('public')
    def tearDown(self):self.temp.cleanup()
    def git(self,*args):return subprocess.check_output(['git','-C',str(self.source),*args],text=True).strip()
    def test_git_revision_clean_dirty_and_export_without_git(self):
        self.git('init','-q');self.git('add','.');self.git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture')
        clean=provenance(self.source);self.assertEqual(clean['commit'],self.git('rev-parse','HEAD'));self.assertFalse(clean['localChanges'])
        (self.source/'app.js').write_text('modified');self.assertTrue(provenance(self.source)['localChanges'])
        target=self.root/'export';target.mkdir();(target/'app.js').write_text('modified');write_metadata(target,provenance(self.source));self.assertEqual(provenance(target)['commit'],clean['commit']);self.assertTrue(provenance(target)['localChanges']);verify(target)
    def test_clean_archive_modified_missing_and_unexpected_files(self):
        write_metadata(self.source,{'commit':'a'*40,'localChanges':False});self.assertFalse(provenance(self.source)['localChanges'])
        (self.source/'app.js').write_text('changed');self.assertTrue(provenance(self.source)['localChanges'])
        with self.assertRaises(ValueError):verify(self.source)
        (self.source/'app.js').write_text('public');(self.source/'extra').write_text('extra')
        with self.assertRaises(ValueError):verify(self.source)
        (self.source/'extra').unlink();(self.source/'app.js').unlink()
        with self.assertRaises(ValueError):verify(self.source)
    def test_added_code_in_archive_is_marked_local_but_generated_binary_is_not(self):
        (self.source/'server').mkdir();(self.source/'server/app.js').write_text('public');write_metadata(self.source,{'commit':'a'*40,'localChanges':False})
        binary=self.source/'server/outline/bin/linux-arm64/tool';binary.parent.mkdir(parents=True);binary.write_text('generated');self.assertFalse(provenance(self.source)['localChanges'])
        (self.source/'server/extra.js').write_text('new code');self.assertTrue(provenance(self.source)['localChanges'])
    def test_unknown_and_legacy_revision_are_explicitly_local(self):
        self.assertEqual(provenance(self.source),{'commit':None,'localChanges':True,'source':'local'})
        (self.source/'system-release.json').write_text(json.dumps({'commit':'b'*40}));self.assertEqual(provenance(self.source)['commit'],'b'*40);self.assertTrue(provenance(self.source)['localChanges'])
        (self.source/'system-release.json').write_text(json.dumps({'commit':'invented','localChanges':False}));self.assertIsNone(provenance(self.source)['commit'])
        (self.source/'system-release.json').write_text('[]');self.assertIsNone(provenance(self.source)['commit'])
    def test_manifest_rejects_escape_private_data_and_external_links(self):
        for name in ['._app.js','.DS_Store','.env.local','data.sqlite','server.key','export.fgbackup']:self.assertTrue(excluded(name))
        write_metadata(self.source,{'commit':None,'localChanges':True})
        (self.source/'server.key').write_text('private')
        with self.assertRaises(ValueError):verify(self.source)
        (self.source/'server.key').unlink();(self.source/'app.js').write_text('-----BEGIN PRIVATE KEY-----\n'+'A'*40)
        with self.assertRaises(ValueError):verify(self.source)
        (self.source/'app.js').write_text('public');data=manifest(self.source);data['files']['../private']={'size':1,'sha256':'0'*64};(self.source/'release-manifest.json').write_text(json.dumps(data))
        with self.assertRaises(ValueError):verify(self.source)
        (self.source/'link').symlink_to(self.root/'private')
        with self.assertRaises(ValueError):manifest(self.source)
    def test_extracted_official_source_records_revision_and_filters_macos(self):
        import tarfile,io
        commit='c'*40;archive=self.root/'source.tgz';prefix='fgate-'+commit+'/'
        with tarfile.open(archive,'w:gz') as bundle:
            for name in ['install.sh','package.json','scripts/install.sh','packaging/modules.lock.json','web/src/._page','web/src/.DS_Store']:
                value=b'public';entry=tarfile.TarInfo(prefix+name);entry.size=len(value);bundle.addfile(entry,io.BytesIO(value))
        target=self.root/'extracted';subprocess.run([sys.executable,'scripts/extract-system.py',str(archive),str(target),commit],check=True)
        version=verify(target);self.assertEqual(version['commit'],commit);self.assertFalse(version['localChanges']);self.assertFalse((target/'web/src/._page').exists())
    def test_internal_links_are_recorded_and_verified(self):
        (self.source/'link').symlink_to('app.js');write_metadata(self.source,{'commit':None,'localChanges':True});verify(self.source)
        (self.source/'other').write_text('public');(self.source/'link').unlink();(self.source/'link').symlink_to('other')
        with self.assertRaises(ValueError):verify(self.source)
if __name__=='__main__':unittest.main()
