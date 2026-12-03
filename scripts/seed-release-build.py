#!/usr/bin/env python3
"""Reuse unchanged native inputs from a previous signed FreedomGate release."""
import argparse,json,pathlib,shutil,subprocess
ROOT=pathlib.Path(__file__).resolve().parents[1]
def main():
 p=argparse.ArgumentParser();p.add_argument('--version',required=True);p.add_argument('--platform',required=True);p.add_argument('--work',type=pathlib.Path,required=True);p.add_argument('--modules',type=pathlib.Path,required=True);a=p.parse_args();a.work.mkdir(parents=True,exist_ok=True)
 previous=a.work/'release';sources=a.work/'dependency-sources.tar.gz'
 subprocess.run(['python3',str(ROOT/'scripts/get-release.py'),'--version',a.version,'--output',str(previous),'--sources-output',str(sources)],check=True)
 subprocess.run(['python3',str(ROOT/'scripts/reuse-release-modules.py'),'--source',str(previous),'--target',str(ROOT),'--platform',a.platform],check=True)
 if json.loads((previous/'packaging/modules.lock.json').read_text())==json.loads((ROOT/'packaging/modules.lock.json').read_text()):
  subprocess.run(['python3',str(ROOT/'scripts/ready-release.py'),'stage','--root',str(previous),'--platform',a.platform,'--base',str(a.work/'seed')],check=True)
  shutil.copytree(a.work/'seed/modules',a.modules,symlinks=True,dirs_exist_ok=True)
 if (previous/'server/access-points/assets.json').read_bytes()==(ROOT/'server/access-points/assets.json').read_bytes():
  target=ROOT/'server/access-points/bin'/a.platform
  if not target.exists():shutil.copytree(previous/'server/access-points/bin'/a.platform,target)
 print('Verified previous release native inputs are available; changed inputs still build normally.')
if __name__=='__main__':main()
