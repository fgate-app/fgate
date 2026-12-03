"""Release provenance and integrity; hashes are not a signature or secret scanner."""
import json,pathlib,re,subprocess
from install_support import digest
METADATA='system-release.json'
MANIFEST='release-manifest.json'
PRIVATE_SUFFIXES=('.key','.p12','.pfx','.sqlite','.sqlite3','.db','.fgbackup','.fgconfig','.pcap','.pcapng','.har','.bak','.log','.part','.pyc')
def excluded(name):
    return name in {'.git','.data','.DS_Store','.env','__pycache__','.ssh','.aws','.codex','.agents','AGENTS.md','PROJECT_STATUS.md'} or name.startswith(('._','.env.','.stage-')) or name.endswith(PRIVATE_SUFFIXES)
def files(root):
    root=pathlib.Path(root)
    for path in sorted(root.rglob('*')):
        if path.is_symlink() and not path.resolve().is_relative_to(root.resolve()):raise ValueError('Release symlink escapes the package.')
        if (path.is_symlink() or path.is_file()) and path.relative_to(root).as_posix() not in (METADATA,MANIFEST):yield path

def validate_private_files(root):
    for path in files(root):
        if any(excluded(part) for part in path.relative_to(root).parts):raise ValueError('A private or local file entered the release.')
        if path.is_symlink() or path.stat().st_size>8*1024*1024 or path.suffix not in ('.js','.mjs','.vue','.py','.go','.sh','.json','.md','.txt','.pem'):continue
        data=path.read_bytes()
        if re.search(rb'-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{32,}',data):raise ValueError('A private key entered the release.')

def manifest(root):
    root=pathlib.Path(root)
    result={}
    for path in files(root):
        result[path.relative_to(root).as_posix()]={'link':str(path.readlink())} if path.is_symlink() else {'size':path.stat().st_size,'sha256':digest(path)}
    return {'version':1,'files':result}

def verify(root,strict=True):
    root=pathlib.Path(root)
    if strict:validate_private_files(root)
    data=json.loads((root/MANIFEST).read_text())
    if not isinstance(data,dict) or data.get('version')!=1 or not isinstance(data.get('files'),dict) or not data['files']:raise ValueError('Invalid release manifest.')
    for name,row in data['files'].items():
        if not isinstance(name,str) or not isinstance(row,dict):raise ValueError('Invalid release manifest entry.')
        relative=pathlib.PurePosixPath(name)
        if any(excluded(part) for part in relative.parts) or relative.is_absolute() or '..' in relative.parts or str(relative)!=name or not relative.parts:raise ValueError('Invalid release manifest path.')
        path=root/name
        if not path.resolve().is_relative_to(root.resolve()) or not path.exists():raise ValueError('A release input is missing or unsafe.')
        if 'link' in row:
            if not path.is_symlink() or str(path.readlink())!=row['link']:raise ValueError('A release link does not match its manifest.')
            continue
        if path.is_symlink() or not path.is_file():raise ValueError('Invalid release file type.')
        if path.stat().st_size!=row.get('size') or digest(path)!=row.get('sha256'):raise ValueError('A release input does not match its manifest.')
    if strict and set(data['files'])!={path.relative_to(root).as_posix() for path in files(root)}:raise ValueError('The release contains unexpected files.')
    version=json.loads((root/METADATA).read_text())
    if not isinstance(version,dict):raise ValueError('Invalid release metadata.')
    if version.get('commit') is not None and not re.fullmatch('[a-f0-9]{40}',str(version['commit'])):raise ValueError('Invalid release revision.')
    if not isinstance(version.get('localChanges'),bool):raise ValueError('Invalid local release marker.')
    return version

def provenance(source):
    source=pathlib.Path(source).resolve()
    if (source/'.git').exists():
        try:
            def git(*args):return subprocess.check_output(['git','-C',str(source),*args],stderr=subprocess.DEVNULL,text=True).strip()
            if pathlib.Path(git('rev-parse','--show-toplevel')).resolve()==source:
                commit=git('rev-parse','HEAD')
                if re.fullmatch('[a-f0-9]{40}',commit):return {'commit':commit,'localChanges':bool(git('status','--porcelain','--untracked-files=normal')),'source':'git'}
        except (OSError,subprocess.SubprocessError):pass
    path=source/METADATA
    if path.is_file():
        try:
            value=json.loads(path.read_text())
            if not isinstance(value,dict):raise ValueError('Invalid release metadata.')
            commit=value.get('commit');value.setdefault('localChanges',True)
            if commit is not None and not re.fullmatch('[a-f0-9]{40}',str(commit)):raise ValueError('Invalid release revision.')
            if not isinstance(value.get('localChanges'),bool):raise ValueError('Invalid local release marker.')
            clean=False
            try:
                verify(source,strict=False);clean=True
                recorded=json.loads((source/MANIFEST).read_text())['files']
                for path in files(source):
                    relative=path.relative_to(source);parts=relative.parts
                    code=(parts[0] in ('server','shared','tests','.storybook') or parts[:2]==('web','src'))
                    if code and 'bin' not in parts and 'vendor' not in parts and not any(excluded(part) for part in parts) and relative.as_posix() not in recorded:clean=False

            except (OSError,ValueError,TypeError):pass
            return {'commit':commit,'localChanges':value['localChanges'] or not clean,'source':'archive'}
        except (ValueError,TypeError):pass
    return {'commit':None,'localChanges':True,'source':'local'}

def write_metadata(root,value):
    root=pathlib.Path(root)
    (root/METADATA).write_text(json.dumps(value,indent=2)+'\n')
    (root/MANIFEST).write_text(json.dumps(manifest(root),indent=2)+'\n')
