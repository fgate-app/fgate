#!/usr/bin/env python3
"""Package native, already built inputs; run on the target Linux architecture."""
import argparse,hashlib,json,os,pathlib,shutil,subprocess,tarfile,tempfile
from release_artifacts import write_metadata,verify,provenance
from install_support import digest

def run(*args):subprocess.run(args,check=True)
def main():
 p=argparse.ArgumentParser();p.add_argument('--platform',required=True,choices=['linux-arm64','linux-amd64']);p.add_argument('--output',required=True,type=pathlib.Path);p.add_argument('--modules',required=True,type=pathlib.Path);p.add_argument('--runtime',required=True,type=pathlib.Path);a=p.parse_args()
 root=pathlib.Path(__file__).resolve().parents[1];a.output.mkdir(parents=True,exist_ok=True)
 version=json.loads((root/'package.json').read_text())['version'];metadata=provenance(root)
 if metadata['localChanges'] or not metadata['commit']:raise ValueError('Releases require a clean committed source tree')
 run('python3',str(root/'scripts/release-bundles.py'),'--platform',a.platform)
 with tempfile.TemporaryDirectory(prefix='fg-release-') as work:
  target=pathlib.Path(work)/'release';run('python3',str(root/'scripts/package-tree.py'),'--source',str(root),'--target',str(target))
  # A platform archive contains only its own executable bundles.
  for folder in ['outline','access-points','lantern','tor','geph']:
   bins=target/'server'/folder/'bin'
   if bins.exists():
    for child in bins.iterdir():
     if child.name!=a.platform:shutil.rmtree(child) if child.is_dir() else child.unlink()
  debug=target/'server/tor/bin'/a.platform/json.loads((root/'packaging/tor.lock.json').read_text())['version']/'debug'
  if debug.exists():shutil.rmtree(debug)
  import importlib.util
  spec=importlib.util.spec_from_file_location('release_bundles',root/'scripts/release-bundles.py');bundles=importlib.util.module_from_spec(spec);spec.loader.exec_module(bundles)
  (target/'packaging/release-bundles'/(a.platform+'.json')).write_text(json.dumps(bundles.inventory(target,a.platform),indent=2)+'\n')
  prebuilt=target/'packaging/prebuilt';(prebuilt/'runtime/bin').mkdir(parents=True)
  for name in ['bin/node','LICENSE']:
   src=a.runtime/name
   if src.is_file():shutil.copy2(src,prebuilt/'runtime'/name)
  modules={}
  for folder in sorted(a.modules.iterdir()):
   current=folder/'current'
   if not folder.is_dir() or not current.is_symlink():continue
   source=current.resolve()
   if not source.is_relative_to(a.modules.resolve()):raise ValueError('Module escapes build input')
   modules[folder.name]=os.path.relpath(source,folder)
   dest=prebuilt/'modules'/source.relative_to(a.modules.resolve())
   if dest.exists():continue
   shutil.copytree(source,dest,symlinks=False)
   for path in dest.rglob('*'):
    if path.is_file() and (path.name.endswith(('.zip','.gz','.xz')) and path.name!='corresponding-source.tar.gz'):path.unlink()
  lock=json.loads((root/'packaging/modules.lock.json').read_text())
  if not {'zapret',*(m['id'] for m in lock['modules'])}.issubset(modules):raise ValueError('Prepared initial modules are incomplete')
  files={str(f.relative_to(target)):{'sha256':digest(f)} for f in prebuilt.rglob('*') if f.is_file()}
  node=json.loads((root/'packaging/runtime.lock.json').read_text())['node']['version']
  kit={'schema':1,'platform':a.platform,'nodeVersion':node,'modules':modules,'files':files}
  (prebuilt/'kit.json').write_text(json.dumps(kit,indent=2)+'\n')
  write_metadata(target,{**metadata,'version':version});verify(target)
  asset=a.output/f'freedomgate-{version}-{a.platform}.tar.gz'
  # Regular files/directories only: the extractor rejects all archive links.
  with tarfile.open(asset,'w:gz',dereference=True) as archive:
   for f in sorted(target.iterdir()):archive.add(f,arcname=f.name)
  entry={'name':asset.name,'size':asset.stat().st_size,'sha256':digest(asset)}
  (a.output/(a.platform+'.json')).write_text(json.dumps({'version':version,'commit':metadata['commit'],'platform':a.platform,'buildTag':os.environ.get('GITHUB_REF_NAME','build-v'+version+'-local'),'asset':entry},indent=2)+'\n')
  print(json.dumps(entry))
if __name__=='__main__':main()
