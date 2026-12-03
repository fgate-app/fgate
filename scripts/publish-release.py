#!/usr/bin/env python3
"""Offline signing: the private release key never enters GitHub or the archives."""
import argparse,base64,json,pathlib,re,subprocess
from install_support import digest

def main():
 p=argparse.ArgumentParser();p.add_argument('op',choices=['sign','verify']);p.add_argument('directory',type=pathlib.Path);p.add_argument('--key',type=pathlib.Path);p.add_argument('--version',required=True);a=p.parse_args()
 if not re.fullmatch(r'\d+\.\d+\.\d+',a.version):raise ValueError('Invalid release version')
 if a.op=='sign':
  rows=[json.loads((a.directory/(platform+'.json')).read_text()) for platform in ['linux-arm64','linux-amd64']]
  if len({r['buildTag'] for r in rows})!=1 or len({r['commit'] for r in rows})!=1 or any(r['version']!=a.version for r in rows):raise ValueError('Release builds do not match')
  index={'schema':1,'version':a.version,'commit':rows[0]['commit'],'buildTag':rows[0]['buildTag'],'assets':{r['platform']:r['asset'] for r in rows},'sources':{r['platform']:json.loads((a.directory/(r['platform']+'-sources.json')).read_text()) for r in rows}}
  (a.directory/'release-index.json').write_text(json.dumps(index,indent=2)+'\n')
 else:index=json.loads((a.directory/'release-index.json').read_text())
 if not re.fullmatch('build-v'+re.escape(a.version)+r'(?:-[a-z0-9.]+)?',index.get('buildTag','')):raise ValueError('Invalid release build tag')
 if index.get('schema')!=1 or index.get('version')!=a.version or not re.fullmatch('[a-f0-9]{40}',index.get('commit','')) or set(index['assets'])!={'linux-arm64','linux-amd64'}:raise ValueError('Invalid release inventory')
 for platform,asset in index['assets'].items():
  if asset['name']!=f'freedomgate-{a.version}-{platform}.tar.gz':raise ValueError('Invalid release archive name')
  path=a.directory/asset['name']
  if path.stat().st_size!=asset['size'] or digest(path)!=asset['sha256']:raise ValueError('Release archive checksum mismatch')
 for platform,asset in index.get('sources',{}).items():
  if asset['name']!=f'freedomgate-{a.version}-sources-{platform}.tar.gz':raise ValueError('Invalid source archive name')
  path=a.directory/asset['name']
  if path.stat().st_size!=asset['size'] or digest(path)!=asset['sha256']:raise ValueError('Source archive checksum mismatch')
 if a.op=='sign':
  if not a.key or a.key.stat().st_mode&0o077:raise ValueError('A private signing key with mode 600 is required')
  signature=subprocess.check_output(['openssl','pkeyutl','-sign','-inkey',str(a.key),'-rawin','-in',str(a.directory/'release-index.json')])
  (a.directory/'release-index.sig').write_bytes(base64.b64encode(signature))
 print('Release inventory verified: '+a.version)
if __name__=='__main__':main()
