"""Shared verified downloads and relocatable links for installation tools."""
import os
import subprocess
import hashlib
import pathlib
import shutil
import urllib.request
import urllib.error
import threading
import time
import socket
import json
import re
import uuid


def digest(path):
    with pathlib.Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def download_notice(path,received,total,started,last,state):
    module=os.environ.get('FREEDOMGATE_ACTIVE_MODULE','system')
    if module not in ['system','tor','lantern','geph','outline','frp','mihomo','xray','adguard','zapret']:module='system'
    resource=pathlib.Path(path).name
    if not re.fullmatch(r'[A-Za-z0-9_.-]{1,80}',resource):resource='archive'
    value={'id':module,'resource':resource,'receivedBytes':received,'totalBytes':total,'startedAt':int(started*1000),'lastProgressAt':int(last*1000),'state':state}
    if os.environ.get('FREEDOMGATE_RESOURCE_JOB'):print('FG_DOWNLOAD_PROGRESS '+json.dumps(value),flush=True)
    else:
        amount=f'{received/1048576:.1f} MiB'+(f' / {total/1048576:.1f} MiB' if total else '')
        print(f'Download {module}/{resource}: {amount}; last data {max(0,int(time.time()-last))}s ago; {state}',flush=True)


def trim_download_cache(folder,keep):
    files=[p for p in folder.iterdir() if re.fullmatch(r'[a-f0-9]{64}',p.name) and not p.is_symlink() and p.is_file()]
    total=sum(p.stat().st_size for p in files)
    for item in sorted(files,key=lambda p:p.stat().st_mtime):
        if total<=512*1024*1024:break
        if item==keep:continue
        size=item.stat().st_size;item.unlink(missing_ok=True);total-=size


def verified_download(url, path, sha256):
    if not re.fullmatch(r'[a-f0-9]{64}',sha256):raise ValueError('Invalid download checksum')
    path=pathlib.Path(path);started=time.time();cache=None
    if path.is_file() and digest(path)==sha256:
        download_notice(path,path.stat().st_size,path.stat().st_size,started,started,'reuse');return
    cache_root=os.environ.get('FREEDOMGATE_DOWNLOAD_CACHE')
    if cache_root:
        folder=pathlib.Path(cache_root);folder.mkdir(parents=True,exist_ok=True,mode=0o700)
        if folder.is_symlink() or folder.stat().st_uid!=os.geteuid() or folder.stat().st_mode&0o077:raise ValueError('Download cache must be private and owned by the installer user')
        cache=folder/sha256
        if cache.is_file() and not cache.is_symlink() and digest(cache)==sha256:
            shutil.copyfile(cache,path);download_notice(path,path.stat().st_size,path.stat().st_size,started,started,'reuse');return
        cache.unlink(missing_ok=True)
    temporary=path.with_name(path.name+'.download-'+uuid.uuid4().hex)
    count=0;total=None;last=started;stopped=threading.Event()
    def report(state):download_notice(path,count,total,started,last,state)
    def heartbeat():
        while not stopped.wait(1):report('waiting' if time.time()-last>=5 else 'downloading')
    external=bool(os.environ.get('FREEDOMGATE_RESOURCE_JOB'))
    watcher=None
    try:
        if external:
            # URL and credentials never enter process arguments or a CalledProcessError.
            adapter=pathlib.Path(__file__).with_name('fetch-update-resource.mjs')
            if not adapter.is_file():raise ValueError('The installer download adapter is missing')
            result=subprocess.run([os.environ['FREEDOMGATE_RESOURCE_NODE'],str(adapter),str(temporary),sha256],input=url.encode(),stderr=subprocess.PIPE,timeout=630)
            if result.returncode:raise ValueError('Could not download the resource through the available paths')
        else:
            report('downloading');watcher=threading.Thread(target=heartbeat,daemon=True);watcher.start()
            request=urllib.request.Request(url,headers={'User-Agent':'FreedomGate-installer'})
            with urllib.request.urlopen(request,timeout=30) as response,temporary.open('wb') as out:
                length=getattr(response,'headers',{}).get('Content-Length')
                total=int(length) if length and str(length).isdigit() else None
                read=getattr(response,'read1',response.read);notice=0
                while True:
                    chunk=read(64*1024)
                    if not chunk:break
                    out.write(chunk);count+=len(chunk);last=time.time()
                    if last-started>600:raise TimeoutError()
                    if last-notice>=.5:report('downloading');notice=last
                if total is not None and count!=total:raise ValueError('The download was interrupted before all bytes arrived')
        if digest(temporary)!=sha256:raise ValueError('The download checksum does not match')
        if cache and temporary.stat().st_size<=512*1024*1024:
            pending=cache.with_name(cache.name+'.'+uuid.uuid4().hex)
            try:shutil.copyfile(temporary,pending);pending.chmod(0o600);pending.replace(cache);trim_download_cache(cache.parent,cache)
            finally:pending.unlink(missing_ok=True)
        temporary.replace(path)
        count=path.stat().st_size;total=count;last=time.time();report('complete')
    except urllib.error.HTTPError as error:
        report('failed');raise ValueError('Download failed (HTTP '+str(error.code)+'); check connectivity and retry') from None
    except (TimeoutError,socket.timeout):
        report('failed');raise ValueError('Download timed out while waiting for data; check connectivity and retry') from None
    except ValueError:
        report('failed');raise
    except (urllib.error.URLError,subprocess.SubprocessError,OSError):
        report('failed');raise ValueError('Download could not finish; check connectivity and retry') from None
    finally:
        stopped.set()
        if watcher:watcher.join(timeout=2)
        temporary.unlink(missing_ok=True)


def run_build(command,**options):
    """Transparent transport telemetry: preserve compiler arguments and custom Go sources."""
    env=options.get('env',os.environ)
    if command[:2]==['go','build'] and env.get('FREEDOMGATE_DOWNLOAD_PROGRESS')=='1' and not env.get('FREEDOMGATE_BUILD_PROXY'):
        effective=subprocess.check_output(['go','env','GOPROXY','GOSUMDB'],env=env,text=True,stderr=subprocess.PIPE,timeout=10).splitlines()
        if len(effective)==2 and effective[0] in ['https://proxy.golang.org,direct','https://proxy.golang.org'] and effective[1]=='sum.golang.org':
            module=os.environ.get('FREEDOMGATE_ACTIVE_MODULE','system')
            if module not in ['system','lantern']:module='system'
            command=['node',str(pathlib.Path(__file__).with_name('build-with-progress.mjs')),module,*command]
    if pathlib.Path(command[0]).name=='cargo' and env.get('FREEDOMGATE_DOWNLOAD_PROGRESS')=='1':
        command=['node',str(pathlib.Path(__file__).with_name('build-with-progress.mjs')),'geph','cargo',*command[1:]]
    return subprocess.run(command,**options)


def initial_link(link, target):
    """Seed a module only on first install; preserve separately installed updates."""
    link = pathlib.Path(link)
    if link.exists():
        return
    pending = link.with_name(link.name + '.next')
    pending.unlink(missing_ok=True)
    pending.symlink_to(target, target_is_directory=True)
    pending.replace(link)


def public_directory(path, root):
    """Public artifacts only; never change permissions above the explicit output root."""
    path, root = pathlib.Path(path).resolve(), pathlib.Path(root).resolve()
    path.relative_to(root)
    path.mkdir(parents=True, exist_ok=True)
    for directory in [path, *path.parents]:
        directory.chmod(0o755)
        if directory == root: break


def public_tree(root):
    root = pathlib.Path(root)
    for path in [root, *root.rglob('*')]:
        if path.is_symlink(): continue
        path.chmod(0o755 if path.is_dir() or path.stat().st_mode & 0o111 else 0o644)


def elf_architecture(path):
    with pathlib.Path(path).open('rb') as source: header = source.read(20)
    if len(header) != 20 or header[:4] != b'\x7fELF' or header[4] != 2 or header[5] not in (1, 2):
        raise ValueError('A 64-bit ELF binary is required')
    machine = int.from_bytes(header[18:20], 'little' if header[5] == 1 else 'big')
    if machine not in (62, 183): raise ValueError('Unsupported module architecture')
    return {62: 'linux-amd64', 183: 'linux-arm64'}[machine]


def installed_locked_module(root, module, platform):
    """Reuse a verified active independent module, never infer it from a pin."""
    directory = pathlib.Path(root) / module['id']
    current = directory / 'current'
    selected = current if current.exists() or current.is_symlink() else None
    if selected is None:
        for version in module.get('legacyVersions', []):
            if not isinstance(version, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,79}', version):
                raise ValueError('Invalid legacy module version')
            candidate = directory / version
            if (candidate / module['binary']).exists():
                selected = candidate
                break
    if selected is None:
        return None
    failure = 'Installed module is damaged or cannot be verified: ' + module['id'] + '. Repair the module before updating.'
    try:
        folder = selected.resolve(strict=True)
        if directory.is_symlink() or folder == directory.resolve() or not folder.is_relative_to(directory.resolve()) or not folder.is_dir():
            raise ValueError(failure)
        manifest = folder / 'manifest.json'
        if manifest.is_symlink() or not manifest.is_file() or manifest.stat().st_size > 1048576:
            raise ValueError(failure)
        def signature(path):
            value = path.stat()
            return value.st_dev, value.st_ino, value.st_mode, value.st_size, value.st_mtime_ns, value.st_ctime_ns
        verified = {manifest: signature(manifest)}
        record = json.loads(manifest.read_text())
        if not isinstance(record, dict) or not isinstance(record.get('version'), str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,79}', record['version']):
            raise ValueError(failure)
        if record.get('id', module['id']) != module['id'] or record.get('binary', module['binary']) != module['binary'] or record.get('platform', platform) != platform:
            raise ValueError(failure)
        files = record.get('files', {})
        if not isinstance(files, dict) or len(files) > 64:
            raise ValueError(failure)
        hashes = dict(files)
        binary_hash = record.get('binarySha256')
        if binary_hash is not None:
            if module['binary'] in hashes and hashes[module['binary']] != binary_hash:
                raise ValueError(failure)
            hashes[module['binary']] = binary_hash
        if module['binary'] not in hashes:
            raise ValueError(failure)
        for name, expected in hashes.items():
            if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*', name) or any(part in ['.', '..'] for part in name.split('/')):
                raise ValueError(failure)
            if not isinstance(expected, str) or not re.fullmatch(r'[a-f0-9]{64}', expected):
                raise ValueError(failure)
            path = folder / name
            if path.is_symlink() or not path.resolve().is_relative_to(folder) or not path.is_file() or not 0 < path.stat().st_size <= 128 * 1024 * 1024:
                raise ValueError(failure)
            verified[path] = signature(path)
            if digest(path) != expected:
                raise ValueError(failure)
        binary = folder / module['binary']
        if not binary.stat().st_mode & 0o111 or elf_architecture(binary) != platform:
            raise ValueError(failure)
        def unchanged():
            try:
                if directory.is_symlink() or folder.resolve(strict=True) != folder or not folder.is_relative_to(directory.resolve()):
                    raise ValueError(failure)
                if selected == current and current.resolve(strict=True) != folder:
                    raise ValueError(failure)
                for path, identity in verified.items():
                    if path.is_symlink() or not path.resolve().is_relative_to(folder) or signature(path) != identity:
                        raise ValueError(failure)
            except (OSError, ValueError, RuntimeError):
                raise ValueError(failure) from None
        unchanged()
        # The public aggregate inventory needs evidence, not arbitrary local metadata.
        summary = {'id': module['id'], 'version': record['version'], 'binary': module['binary'], 'platform': platform, 'binarySha256': hashes[module['binary']]}
        if files:
            summary['files'] = files
        if isinstance(record.get('sha256'), str) and re.fullmatch(r'[a-f0-9]{64}', record['sha256']):
            summary['sha256'] = record['sha256']
        return folder, summary, unchanged
    except (OSError, ValueError, RuntimeError, TypeError):
        raise ValueError(failure) from None


def module_stage(module, action, progress):
    if module=='frp':progress=int(os.environ.get('FREEDOMGATE_MODULE_PROGRESS_BASE',0))+progress*int(os.environ.get('FREEDOMGATE_MODULE_PROGRESS_SPAN',100))//100
    os.environ['FREEDOMGATE_ACTIVE_MODULE']=module
    print(f'FG_MODULE_STAGE {module} {action} {progress}',flush=True)
