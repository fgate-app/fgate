import importlib.util,io,pathlib,tarfile,tempfile,unittest,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
spec=importlib.util.spec_from_file_location('release_sources',pathlib.Path(__file__).resolve().parents[1]/'scripts/release-sources.py');sources=importlib.util.module_from_spec(spec);spec.loader.exec_module(sources)
class SourceArchiveTests(unittest.TestCase):
 def test_live_dependency_trees_exclude_metadata_and_keep_sources_and_licenses(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=pathlib.Path(tmp)
   for name in ['src/library.go','LICENSE','.DS_Store','nested/.DS_Store','target/build.o','.git/config','__pycache__/cache.pyc']:
    p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(name)
   data=io.BytesIO()
   with tarfile.open(fileobj=data,mode='w') as archive:
    emitted=set()
    for prefix in ['go-modules/example','cargo-sources/example']:sources.add_dependency_tree(archive,root,prefix,emitted)
   data.seek(0)
   with tarfile.open(fileobj=data) as archive:
    names=archive.getnames()
    for prefix in ['go-modules/example','cargo-sources/example']:
     self.assertIn(prefix+'/src/library.go',names);self.assertIn(prefix+'/LICENSE',names)
    self.assertFalse(any(sources.excluded_source(name) for name in names))
 def test_reused_source_cache_is_filtered_and_ordinary_sources_are_preserved(self):
  data=io.BytesIO()
  with tarfile.open(fileobj=data,mode='w') as archive:
   for name in ['go-modules/example/src.go','cargo-sources/example/LICENSE','go-modules/example/.DS_Store','cargo-sources/example/nested/.DS_Store','other/file']:
    content=name.encode();info=tarfile.TarInfo(name);info.size=len(content);archive.addfile(info,io.BytesIO(content))
  data.seek(0);out=io.BytesIO()
  with tarfile.open(fileobj=data) as previous,tarfile.open(fileobj=out,mode='w') as archive:sources.copy_dependency_sources(archive,previous)
  out.seek(0)
  with tarfile.open(fileobj=out) as archive:
   self.assertEqual(archive.getnames(),['go-modules/example/src.go','cargo-sources/example/LICENSE']);self.assertEqual(archive.extractfile('go-modules/example/src.go').read(),b'go-modules/example/src.go')
 def test_source_cache_rejects_traversal_and_links(self):
  for name,kind in [('go-modules/../escape',tarfile.REGTYPE),('go-modules/link',tarfile.SYMTYPE)]:
   data=io.BytesIO()
   with tarfile.open(fileobj=data,mode='w') as archive:
    info=tarfile.TarInfo(name);info.type=kind;info.linkname='outside';archive.addfile(info)
   data.seek(0)
   with tarfile.open(fileobj=data) as previous,tarfile.open(fileobj=io.BytesIO(),mode='w') as archive:
    with self.assertRaises(ValueError):sources.copy_dependency_sources(archive,previous)
if __name__=='__main__':unittest.main()
