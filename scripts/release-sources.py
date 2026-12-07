#!/usr/bin/env python3
"""Publish corresponding GPL/AGPL sources and dependency sources beside binaries."""
import argparse,json,os,pathlib,subprocess,tarfile,tempfile,urllib.request
from install_support import digest
ROOT=pathlib.Path(__file__).resolve().parents[1]
def excluded_source(name):
 return any(part in {'.git','__pycache__','target','.DS_Store'} for part in pathlib.PurePosixPath(name).parts)
def copy_dependency_sources(archive,previous):
 for member in previous:
  name=pathlib.PurePosixPath(member.name)
  if name.is_absolute() or '..' in name.parts:raise ValueError('Unsafe dependency source path')
  if not member.name.startswith(('go-modules/','cargo-sources/')) or excluded_source(name):continue
  if not (member.isdir() or member.isfile()):raise ValueError('Dependency source links are not supported')
  archive.addfile(member,previous.extractfile(member) if member.isfile() else None)
def add_dependency_tree(archive,path,name,emitted):
 for item in [path,*sorted(path.rglob('*'))]:
  relative=item.relative_to(path);entry=name+('/'+relative.as_posix() if relative.parts else '')
  if entry in emitted or excluded_source(relative):continue
  archive.add(item,arcname=entry,recursive=False);emitted.add(entry)

def main():
 p=argparse.ArgumentParser();p.add_argument('--platform',required=True);p.add_argument('--output',required=True,type=pathlib.Path);p.add_argument('--dependency-sources',type=pathlib.Path);a=p.parse_args()
 version=json.loads((ROOT/'package.json').read_text())['version'];lock=json.loads((ROOT/'packaging/modules.lock.json').read_text())
 with tempfile.TemporaryDirectory(prefix='fg-sources-') as tmp:
  work=pathlib.Path(tmp)
  for module in lock['modules']:
   url=f"https://codeload.github.com/{module['repository']}/tar.gz/{module['version']}"
   with urllib.request.urlopen(url,timeout=120) as source,(work/(module['id']+'-source.tar.gz')).open('wb') as target:
    import shutil;shutil.copyfileobj(source,target)
  zapret=next(m for m in lock['sourceModules'] if m['id']=='zapret2')
  from install_support import verified_download
  verified_download(f"https://codeload.github.com/{zapret['repository']}/tar.gz/{zapret['commit']}",work/'zapret2-source.tar.gz',zapret['sourceSha256'])
  asset=a.output/f'freedomgate-{version}-sources-{a.platform}.tar.gz';a.output.mkdir(parents=True,exist_ok=True)
  with tarfile.open(asset,'w:gz',dereference=True,compresslevel=3) as archive:
   def selected(info):return None if excluded_source(info.name) or 'bin' in pathlib.PurePosixPath(info.name).parts else info
   for name in ['LICENSE','package.json','packaging','scripts','server/outline','server/lantern/source','server/lantern/upstream.go','server/geph/source','server/geph/egress.rs']:
    archive.add(ROOT/name,arcname='freedomgate/'+name,filter=selected)
   for path in work.iterdir():archive.add(path,arcname='upstream/'+path.name)
   for id in ['geph','lantern']:
    lockfile=json.loads((ROOT/'packaging'/(id+'.lock.json')).read_text())
    archive.add(ROOT/'server'/id/'bin'/a.platform/lockfile['version']/'corresponding-source.tar.gz',arcname=id+'/corresponding-source.tar.gz')
   if a.dependency_sources:
    with tarfile.open(a.dependency_sources,'r:gz') as previous:
     copy_dependency_sources(archive,previous)
   emitted={member.name for member in archive.members}
   def dependency_tree(path,name):add_dependency_tree(archive,path,name,emitted)
   gomod=pathlib.Path(subprocess.check_output(['go','env','GOMODCACHE'],text=True).strip())
   if gomod.exists():
    for path in gomod.iterdir():
     if path.name!='cache':dependency_tree(path,'go-modules/'+path.name)
   cargo_home=pathlib.Path(os.environ.get('CARGO_HOME',str(pathlib.Path(os.environ['FREEDOMGATE_BUILD_CACHE'])/'cargo')))
   cargo=cargo_home/'registry/src'
   if cargo.exists():dependency_tree(cargo,'cargo-sources')
  (a.output/(a.platform+'-sources.json')).write_text(json.dumps({'name':asset.name,'size':asset.stat().st_size,'sha256':digest(asset)},indent=2)+'\n')
if __name__=='__main__':main()
