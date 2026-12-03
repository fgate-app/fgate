#!/usr/bin/env python3
"""Publish corresponding GPL/AGPL sources and dependency sources beside binaries."""
import argparse,json,os,pathlib,subprocess,tarfile,tempfile,urllib.request
from install_support import digest
ROOT=pathlib.Path(__file__).resolve().parents[1]
def main():
 p=argparse.ArgumentParser();p.add_argument('--platform',required=True);p.add_argument('--output',required=True,type=pathlib.Path);a=p.parse_args()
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
  with tarfile.open(asset,'w:gz',dereference=True) as archive:
   def selected(info):return None if any(part in ['.git','__pycache__','target','bin'] for part in pathlib.PurePosixPath(info.name).parts) else info
   for name in ['LICENSE','package.json','packaging','scripts','server/outline','server/lantern/source','server/lantern/upstream.go','server/geph/source','server/geph/egress.rs']:
    archive.add(ROOT/name,arcname='freedomgate/'+name,filter=selected)
   for path in work.iterdir():archive.add(path,arcname='upstream/'+path.name)
   for id in ['geph','lantern']:
    lockfile=json.loads((ROOT/'packaging'/(id+'.lock.json')).read_text())
    archive.add(ROOT/'server'/id/'bin'/a.platform/lockfile['version']/'corresponding-source.tar.gz',arcname=id+'/corresponding-source.tar.gz')
   gomod=pathlib.Path(subprocess.check_output(['go','env','GOMODCACHE'],text=True).strip())
   if gomod.exists():
    for path in gomod.iterdir():
     if path.name!='cache':archive.add(path,arcname='go-modules/'+path.name,filter=selected)
   cargo=pathlib.Path(os.environ['FREEDOMGATE_BUILD_CACHE'])/'cargo/registry/src'
   if cargo.exists():archive.add(cargo,arcname='cargo-sources',filter=selected)
  (a.output/(a.platform+'-sources.json')).write_text(json.dumps({'name':asset.name,'size':asset.stat().st_size,'sha256':digest(asset)},indent=2)+'\n')
if __name__=='__main__':main()
