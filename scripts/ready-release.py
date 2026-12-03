#!/usr/bin/env python3
"""Bounded extraction and local verification of a prepared installation kit."""
import argparse,json,pathlib,re,shutil,tarfile
from release_artifacts import verify,excluded
from install_support import digest,elf_architecture,module_stage

def extract(archive,destination,platform,commit):
    root=pathlib.Path(destination)
    if root.exists():raise ValueError('Release destination must not exist')
    root.mkdir(mode=0o700,parents=True)
    seen=set();total=0
    try:
        with tarfile.open(archive,'r:gz') as bundle:
            for member in bundle:
                name=member.name.removeprefix('./').rstrip('/')
                if not name and member.isdir():continue
                relative=pathlib.PurePosixPath(name)
                if not name or relative.is_absolute() or '..' in relative.parts or str(relative)!=name or any(excluded(p) for p in relative.parts) or name in seen:raise ValueError('Unsafe release archive path')
                seen.add(name)
                if not (member.isdir() or member.isfile()):raise ValueError('Release archive links are not allowed')
                total+=member.size
                if member.size>1024**3 or total>6*1024**3 or len(seen)>100000:raise ValueError('Release archive exceeds extraction limits')
                target=root/relative
                if member.isdir():target.mkdir(parents=True,exist_ok=True);continue
                target.parent.mkdir(parents=True,exist_ok=True)
                with bundle.extractfile(member) as source,target.open('xb') as output:shutil.copyfileobj(source,output)
                target.chmod(0o755 if member.mode&0o111 else 0o644)
        metadata=verify(root)
        if metadata.get('commit')!=commit or metadata.get('localChanges'):raise ValueError('Release revision mismatch')
        validate(root,platform)
    except BaseException:
        shutil.rmtree(root);raise

def validate(root,platform):
    root=pathlib.Path(root);kit=json.loads((root/'packaging/prebuilt/kit.json').read_text())
    if kit.get('schema')!=1 or kit.get('platform')!=platform:raise ValueError('Prepared release architecture mismatch')
    if not re.fullmatch(r'[0-9.]+',str(kit.get('nodeVersion',''))) or not isinstance(kit.get('files'),dict) or not kit['files']:raise ValueError('Invalid prepared release inventory')
    for id,version in kit.get('modules',{}).items():
        if not re.fullmatch(r'[a-z][a-z0-9-]{0,47}',id) or id in ['constructor','prototype','__proto__'] or not re.fullmatch(r'(?:\.\./zapret2/)?[A-Za-z0-9._-]+',version) or version in ['.','..']:raise ValueError('Invalid prepared module version')
    actual={str(f.relative_to(root)) for f in (root/'packaging/prebuilt').rglob('*') if f.is_file() and f.name!='kit.json'}
    if set(kit['files'])!=actual:raise ValueError('Prepared release inventory is incomplete')
    for name,row in kit['files'].items():
        if not name.startswith('packaging/prebuilt/') or '..' in pathlib.PurePosixPath(name).parts:raise ValueError('Invalid prepared release path')
        path=root/name
        if not path.resolve().is_relative_to(root.resolve()) or path.is_symlink() or digest(path)!=row['sha256']:raise ValueError('Prepared release file mismatch')
    if elf_architecture(root/'packaging/prebuilt/runtime/bin/node')!=platform:raise ValueError('Prepared Node architecture mismatch')
    return kit

def announce(root,complete=False):
    root=pathlib.Path(root)
    versions={id:json.loads((root/'packaging'/(id+'.lock.json')).read_text())['version'] for id in ['tor','lantern','geph']}
    lock=json.loads((root/'packaging/modules.lock.json').read_text())
    versions['outline']=next(m['bridgeVersion'] for m in lock['bundledModules'] if m['id']=='outline')
    versions['frp']=json.loads((root/'server/access-points/assets.json').read_text())['version']
    for id,version in versions.items():
        print('FG_MODULE_INFO '+json.dumps({'id':id,'name':{'tor':'Tor / Snowflake','lantern':'Lantern','geph':'Geph','outline':'Shadowsocks Outline SDK','frp':'frp'}[id],'version':version}),flush=True)
        module_stage(id,'complete' if complete else 'verifying',100 if complete else 60)

def stage(root,base,platform):
    root,base=map(pathlib.Path,(root,base));kit=validate(root,platform)
    for name in ['runtime','modules']:
        source=root/'packaging/prebuilt'/name
        target=base/('runtime/node-'+kit['nodeVersion']+'-'+platform.split('-')[1] if name=='runtime' else 'modules')
        target.mkdir(parents=True,exist_ok=True);target.chmod(0o755)
        retained=[]
        if name=='modules':
            for id,version in kit['modules'].items():
                current=base/'modules'/id/'current'
                if current.exists():retained.append((source/id/version).resolve())
        for path in source.rglob('*'):
            if any(path.resolve().is_relative_to(prefix) for prefix in retained):continue
            relative=path.relative_to(source);dest=target/relative
            if not dest.resolve().is_relative_to(target.resolve()):raise ValueError('Installed module path escapes its root')
            if path.is_dir():dest.mkdir(parents=True,exist_ok=True);dest.chmod(0o755);continue
            if dest.is_file() and not dest.is_symlink() and digest(path)==digest(dest):continue
            if name=='modules' and dest.exists():raise ValueError('Existing module version differs from the prepared release')
            dest.parent.mkdir(parents=True,exist_ok=True);pending=dest.with_name(dest.name+'.ready-next');shutil.copy2(path,pending);pending.chmod(0o755 if path.stat().st_mode&0o111 else 0o644);pending.replace(dest)
    # Activation links are transaction-owned and restored on a failed startup.
    for id,version in kit['modules'].items():
        module_stage(id,'extracting',70)
        folder=base/'modules'/id;folder.mkdir(parents=True,exist_ok=True)
        if (folder/'current').exists():module_stage(id,'reuse',100);continue
        pending=folder/'current.ready-next';pending.unlink(missing_ok=True);pending.symlink_to(version);pending.replace(folder/'current')
        module_stage(id,'complete',100)
    return kit

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('op',choices=['extract','validate','stage','complete']);p.add_argument('--root',required=True);p.add_argument('--platform',required=True,choices=['linux-arm64','linux-amd64']);p.add_argument('--archive');p.add_argument('--commit');p.add_argument('--base',default='/opt/freedomgate');a=p.parse_args()
    if a.op=='extract':extract(a.archive,a.root,a.platform,a.commit)
    elif a.op=='stage':stage(a.root,a.base,a.platform)
    elif a.op=='complete':announce(a.root,complete=True)
    else:validate(a.root,a.platform);announce(a.root)
