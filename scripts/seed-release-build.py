#!/usr/bin/env python3
"""Seed CI from a compatible signed release; unavailable caches never block builds."""
import argparse,importlib.util,json,pathlib,re,shutil,subprocess,tempfile,time,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
PLATFORMS=['linux-arm64','linux-amd64']

def load(name,file):
 spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

def version_tuple(value):
 if not isinstance(value,str) or not re.fullmatch(r'v?\d+\.\d+\.\d+',value):return None
 return tuple(map(int,value.removeprefix('v').split('.')))

def candidates(releases,current,platform):
 """Metadata discovers candidates only; the downloader authenticates every byte."""
 current=version_tuple(current)
 if current is None or platform not in PLATFORMS:raise ValueError('Invalid build version or platform')
 versions=set()
 if not isinstance(releases,list):raise ValueError('Invalid release list')
 for row in releases:
  if not isinstance(row,dict) or row.get('draft') or row.get('prerelease'):continue
  tag=row.get('tag_name');version=version_tuple(tag)
  if version is None or tag!='v'+'.'.join(map(str,version)) or version>=current:continue
  names={a.get('name') for a in row.get('assets',[]) if isinstance(a,dict)}
  if {'release-index.json','release-index.sig',f'freedomgate-{tag[1:]}-{platform}.tar.gz',f'freedomgate-{tag[1:]}-sources-{platform}.tar.gz'}.issubset(names):versions.add(version)
 return ['.'.join(map(str,v)) for v in sorted(versions,reverse=True)[:8]]

def discover(current,platform):
 request=urllib.request.Request('https://api.github.com/repos/fgate-app/fgate/releases?per_page=100',headers={'User-Agent':'FreedomGate','Accept':'application/vnd.github+json'})
 with urllib.request.urlopen(request,timeout=30) as response:
  data=response.read(4*1024**2+1)
 if len(data)>4*1024**2:raise ValueError('Release list exceeds its size limit')
 return candidates(json.loads(data),current,platform)

def select_base(root,work,platform,versions,run=subprocess.run):
 deadline=time.monotonic()+900
 for version in versions:
  remaining=deadline-time.monotonic()
  if remaining<=0:break
  with tempfile.TemporaryDirectory(prefix='candidate-',dir=work) as temporary:
   folder=pathlib.Path(temporary)
   try:
    run(['python3',str(root/'scripts/get-release.py'),'--version',version,'--platform',platform,'--output',str(folder/'release'),'--sources-output',str(folder/'sources.tar.gz')],check=True,timeout=max(1,remaining))
   except (OSError,subprocess.SubprocessError,ValueError):
    print('Release cache '+version+' unavailable or failed verification; trying another candidate.',flush=True);continue
   previous=work/'release';sources=work/'dependency-sources.tar.gz'
   if previous.exists() or sources.exists():raise ValueError('Seed work directory must be empty')
   (folder/'release').replace(previous);(folder/'sources.tar.gz').replace(sources)
   return previous,version
 return None,None

def seed_modules(source,target,platform,modules):
 """Compare each component, never the entire modules.lock.json as one cache key."""
 ready=load('seed_ready','ready-release.py');reuse=load('seed_reuse','reuse-release-modules.py')
 kit=ready.validate(source,platform);old=json.loads((source/'packaging/modules.lock.json').read_text());new=json.loads((target/'packaging/modules.lock.json').read_text());selected=[]
 def asset(row):return {k:v for k,v in {**row,**row['platforms'][platform]}.items() if k!='platforms'}
 def copy(id,version,binary):
  origin=(source/'packaging/prebuilt/modules'/id/version).resolve()
  if not origin.resolve().is_relative_to((source/'packaging/prebuilt/modules').resolve()):raise ValueError('Seed module escapes input')
  if ready.elf_architecture(origin/binary)!=platform:raise ValueError('Seed module architecture mismatch')
  (modules/id).mkdir(parents=True,exist_ok=True)
  destination=modules/id/version
  if destination.exists() or (modules/id/'current').exists():return
  destination.parent.mkdir(parents=True,exist_ok=True)
  try:
   shutil.copytree(origin,destination);(modules/id/'current').symlink_to(version)
  except BaseException:
   if destination.exists():shutil.rmtree(destination)
   raise
  selected.append(id)
 for row in new['modules']:
  id=row['id'];previous=next((r for r in old['modules'] if r['id']==id),None)
  try:
   if previous is None or asset(previous)!=asset(row) or reuse.fingerprint(source,['scripts/fetch-modules.py','scripts/install_support.py'])!=reuse.fingerprint(target,['scripts/fetch-modules.py','scripts/install_support.py']):continue
   if kit['modules'].get(id)!=row['version']:continue
   copy(id,row['version'],row['binary'])
  except (OSError,ValueError,KeyError):print('Initial module cache rejected: '+id,flush=True)
 old_zapret=next((r for r in old.get('sourceModules',[]) if r['id']=='zapret2'),None);zapret=next((r for r in new.get('sourceModules',[]) if r['id']=='zapret2'),None)
 try:
  if zapret and old_zapret==zapret and kit['modules'].get('zapret')=='../zapret2/'+zapret['commit'] and reuse.fingerprint(source,['scripts/prepare-modules.py','scripts/install_support.py'])==reuse.fingerprint(target,['scripts/prepare-modules.py','scripts/install_support.py']):
   copy('zapret','../zapret2/'+zapret['commit'],'nfqws2')
 except (OSError,ValueError,KeyError):print('Initial module cache rejected: zapret',flush=True)
 return selected

def main():
 p=argparse.ArgumentParser();p.add_argument('--version');p.add_argument('--platform',required=True,choices=PLATFORMS);p.add_argument('--work',type=pathlib.Path,required=True);p.add_argument('--modules',type=pathlib.Path,required=True);a=p.parse_args();a.work.mkdir(parents=True,exist_ok=True)
 current=json.loads((ROOT/'package.json').read_text())['version']
 try:
  if a.version:
   if version_tuple(a.version) is None or version_tuple(a.version)>=version_tuple(current):raise ValueError('Seed must precede the build version')
   versions=[a.version.removeprefix('v')]
  else:versions=discover(current,a.platform)
 except (OSError,ValueError):print('Release discovery unavailable; building native inputs normally.',flush=True);return
 previous,version=select_base(ROOT,a.work,a.platform,versions)
 if previous is None:print('No verified release cache available; building native inputs normally.',flush=True);return
 reused=load('seed_reuse_main','reuse-release-modules.py').reuse(previous,ROOT,a.platform)
 initial=seed_modules(previous,ROOT,a.platform,a.modules)
 print(json.dumps({'baseVersion':version,'platform':a.platform,'bundles':reused,'initialModules':initial}),flush=True)
if __name__=='__main__':main()
