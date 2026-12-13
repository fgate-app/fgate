#!/usr/bin/env python3
"""Download a signed ready release using only Python and system OpenSSL."""
import argparse,base64,hashlib,json,pathlib,re,subprocess,tempfile,urllib.request
import importlib.util
ROOT=pathlib.Path(__file__).resolve().parents[1]
REPOSITORY='https://github.com/fgate-app/fgate/releases/download/'
def get(url,path,limit):
 request=urllib.request.Request(url,headers={'User-Agent':'FreedomGate'})
 total=0
 with urllib.request.urlopen(request,timeout=60) as response,path.open('wb') as output:
  while chunk:=response.read(1024*1024):
   total+=len(chunk)
   if total>limit:raise ValueError('Release download exceeds its size limit')
   output.write(chunk)
def download_asset(base,asset,path,expected_name):
 if asset.get('name')!=expected_name or not isinstance(asset.get('size'),int) or not 0<asset['size']<=2*1024**3 or not re.fullmatch('[a-f0-9]{64}',asset.get('sha256','')):raise ValueError('Invalid release asset')
 if path.exists() or path.is_symlink():raise ValueError('Download destination must not exist')
 get(base+asset['name'],path,asset['size'])
 with path.open('rb') as stream:checksum=hashlib.file_digest(stream,'sha256').hexdigest()
 if path.stat().st_size!=asset['size'] or checksum!=asset['sha256']:raise ValueError('Release archive checksum mismatch')

def main():
 p=argparse.ArgumentParser();p.add_argument('--install',action='store_true');p.add_argument('--platform',choices=['linux-arm64','linux-amd64']);p.add_argument('--version');p.add_argument('--output',type=pathlib.Path);p.add_argument('--sources-output',type=pathlib.Path);a=p.parse_args()
 import platform
 target={'aarch64':'linux-arm64','arm64':'linux-arm64','x86_64':'linux-amd64'}.get(platform.machine())
 if platform.system()!='Linux' or not target:raise ValueError('Prepared installation requires Linux ARM64 or x86-64')
 if a.platform and a.platform!=target:raise ValueError('Release platform does not match the build host')
 with tempfile.TemporaryDirectory(prefix='freedomgate-release-',dir='/var/tmp') as tmp:
  work=pathlib.Path(tmp)
  if a.version:version=a.version.removeprefix('v')
  else:
   get('https://api.github.com/repos/fgate-app/fgate/releases/latest',work/'latest.json',2*1024**2)
   release=json.loads((work/'latest.json').read_text())
   if release.get('draft') or release.get('prerelease'):raise ValueError('A normal release is required')
   version=release['tag_name'].removeprefix('v')
  if not re.fullmatch(r'\d+\.\d+\.\d+',version):raise ValueError('Invalid release version')
  base=REPOSITORY+'v'+version+'/'
  get(base+'release-index.json',work/'index.json',1024**2);get(base+'release-index.sig',work/'index.sig',1024**2)
  (work/'signature').write_bytes(base64.b64decode((work/'index.sig').read_bytes().strip(),validate=True))
  subprocess.run(['openssl','pkeyutl','-verify','-pubin','-inkey',str(ROOT/'packaging/release-signing.pem'),'-rawin','-in',str(work/'index.json'),'-sigfile',str(work/'signature')],check=True)
  index=json.loads((work/'index.json').read_text());asset=index['assets'][target]
  if index.get('schema')!=1 or index['version']!=version or not re.fullmatch('[a-f0-9]{40}',index['commit']) or asset['name']!=f'freedomgate-{version}-{target}.tar.gz' or not 0<asset['size']<=2*1024**3:raise ValueError('Invalid release inventory')
  archive=work/'release.tar.gz';download_asset(base,asset,archive,f'freedomgate-{version}-{target}.tar.gz')
  if a.sources_output:download_asset(base,index['sources'][target],a.sources_output,f'freedomgate-{version}-sources-{target}.tar.gz')
  spec=importlib.util.spec_from_file_location('ready_release',ROOT/'scripts/ready-release.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  destination=a.output or work/'release';module.extract(archive,destination,target,index['commit'])
  if a.install:subprocess.run(['sh',str(destination/'scripts/install.sh'),'--release'],check=True,cwd=destination)
  else:print(destination)
if __name__=='__main__':main()
