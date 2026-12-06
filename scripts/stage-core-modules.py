#!/usr/bin/env python3
"""Carry verified installed bundles into an intermediate application release.

Only the staged release is changed. Target build inputs and the installed release
remain untouched; the full installation later replaces these temporary pins.
"""
import argparse,importlib.util,json,pathlib,shutil
from release_artifacts import verify,write_metadata
from install_support import public_tree
spec=importlib.util.spec_from_file_location('release_bundles',pathlib.Path(__file__).with_name('release-bundles.py'))
bundles=importlib.util.module_from_spec(spec);spec.loader.exec_module(bundles)
def mark_pending(target,metadata,module_commit):
    metadata['updatePhase']='modules-pending'
    metadata['moduleSourceCommit']=module_commit
    write_metadata(target,metadata);public_tree(target)

def stage(installed,target,platform):
    installed,target=pathlib.Path(installed).resolve(),pathlib.Path(target).resolve()
    if installed==target or installed in target.parents or target in installed.parents:raise ValueError('The intermediate release must be separate from the installed release')
    # Legacy installations have no inventory to trust. Use only a complete,
    # independently verified target bundle; never invent an old manifest.
    manifest=installed/'release-manifest.json'
    if manifest.is_symlink():raise ValueError('The installed release manifest must not be a symlink')
    if not manifest.exists():
        metadata=verify(target,strict=False);bundles.verify(target,platform)
        mark_pending(target,metadata,metadata.get('commit'))
        return
    # Verify both source code and every previously pinned native bundle.
    verify(installed,strict=False);bundles.verify(installed,platform)
    metadata=json.loads((target/'system-release.json').read_text())
    for name in ['tor','lantern','geph','outline','access-points']:
        origin=installed/'server'/name/'bin';destination=target/'server'/name/'bin'
        if destination.exists():shutil.rmtree(destination)
        if origin.exists():shutil.copytree(origin,destination,symlinks=False)
        if name in ['tor','lantern','geph'] and (installed/'packaging'/(name+'.lock.json')).is_file():
            shutil.copy2(installed/'packaging'/(name+'.lock.json'),target/'packaging'/(name+'.lock.json'))
    # Outline's runtime version is part of the shared module lock.
    lock=json.loads((target/'packaging/modules.lock.json').read_text());previous=json.loads((installed/'packaging/modules.lock.json').read_text())
    lock['bundledModules']=previous.get('bundledModules',[])
    (target/'packaging/modules.lock.json').write_text(json.dumps(lock,indent=2)+'\n')
    shutil.copy2(installed/'server/access-points/assets.json',target/'server/access-points/assets.json')
    (target/'packaging/release-bundles').mkdir(exist_ok=True)
    shutil.copy2(installed/'packaging/release-bundles'/(platform+'.json'),target/'packaging/release-bundles'/(platform+'.json'))
    mark_pending(target,metadata,json.loads((installed/'system-release.json').read_text()).get('commit'))
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--installed',required=True,type=pathlib.Path);parser.add_argument('--target',required=True,type=pathlib.Path);parser.add_argument('--platform',required=True,choices=['linux-arm64','linux-amd64']);args=parser.parse_args();stage(args.installed,args.target,args.platform)
