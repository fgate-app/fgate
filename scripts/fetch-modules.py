#!/usr/bin/env python3
"""Download locked upstream binaries, verify SHA256, stage without activation."""
import platform
import argparse, gzip, json, pathlib, shutil, tarfile, zipfile

from install_support import digest,verified_download,initial_link,public_directory,public_tree,module_stage,installed_locked_module

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--platform',choices=['linux-arm64','linux-amd64'],default='linux-'+{'aarch64':'arm64','arm64':'arm64','x86_64':'amd64','AMD64':'amd64'}.get(platform.machine(),'unsupported'))
    parser.add_argument('--output',required=True,type=pathlib.Path)
    parser.add_argument('--only',action='append',default=[],help='Fetch only these module ids')
    parser.add_argument('--reuse-installed',action='store_true',help='Preserve verified active independent modules during an application update')
    args=parser.parse_args()
    lock=json.loads((pathlib.Path(__file__).resolve().parents[1]/'packaging/modules.lock.json').read_text())
    public_directory(args.output,args.output)
    manifest=[]
    modules=[m for m in lock['modules'] if not args.only or m['id'] in args.only]
    plans=[]
    for original in modules:
        platform_asset=original.get('platforms',{}).get(args.platform)
        if not platform_asset: raise SystemExit('Unsupported module platform: '+args.platform)
        module={**original,**platform_asset}
        module_stage(module['id'],'checking',5)
        installed=installed_locked_module(args.output,module,args.platform) if args.reuse_installed else None
        plans.append((module,installed))
    for module,installed in plans:
        if installed:
            folder,record,unchanged=installed
            unchanged()
            initial_link(args.output/module['id']/'current',folder.relative_to((args.output/module['id']).resolve()).as_posix())
            manifest.append(record)
            module_stage(module['id'],'reuse',100)
            print(module['id']+' '+record['version']+': verified installed files reused',flush=True)
            continue
        folder=args.output/module['id']/module['version']
        public_directory(folder,args.output)
        module_stage(module['id'],'checking',5)
        existing=folder/'manifest.json'
        if existing.is_file():
            try:cached=json.loads(existing.read_text())
            except ValueError:cached={}
            binary=folder/module['binary']
            if cached.get('sha256')==module['sha256'] and cached.get('platform')==args.platform and binary.is_file() and cached.get('binarySha256')==digest(binary):
                manifest.append(cached);initial_link(args.output/module['id']/'current',module['version']);module_stage(module['id'],'reuse',100);continue
        archive=folder/module['asset']
        url=f"https://github.com/{module['repository']}/releases/download/{module['version']}/{module['asset']}"
        if not archive.exists() or digest(archive)!=module['sha256']:
            pending=folder/(module['asset']+'.part')
            module_stage(module['id'],'downloading',20)
            verified_download(url,pending,module['sha256'])
            pending.replace(archive)
        module_stage(module['id'],'extracting',70)
        target=folder/module['binary']
        temporary=folder/(module['binary']+'.next')
        with temporary.open('wb') as out:
            if module['format']=='gzip':
                with gzip.open(archive,'rb') as data: shutil.copyfileobj(data,out)
            elif module['format']=='zip':
                with zipfile.ZipFile(archive) as bundle, bundle.open(module['member']) as data: shutil.copyfileobj(data,out)
            else:
                with tarfile.open(archive,'r:gz') as bundle:
                    member=bundle.getmember(module['member'])
                    if not member.isfile(): raise SystemExit('Invalid archive member')
                    with bundle.extractfile(member) as data: shutil.copyfileobj(data,out)
        temporary.chmod(0o755)
        temporary.replace(target)
        record={**module,'platform':args.platform,'url':url,'binarySha256':digest(target)}
        (folder/'manifest.json').write_text(json.dumps(record,indent=2)+'\n')
        public_tree(folder)
        initial_link(args.output/module['id']/'current',module['version'])
        manifest.append(record)
        module_stage(module['id'],'complete',100)
        print(module['id']+' '+module['version']+': SHA256 verified; staged, not activated',flush=True)
    (args.output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    (args.output/'manifest.json').chmod(0o644)

if __name__=='__main__': main()
