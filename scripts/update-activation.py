#!/usr/bin/env python3
"""Reuse a healthy intermediate release only when final activation is a no-op."""
import argparse,hashlib,json,os,pathlib,re,shutil,stat,subprocess,tempfile
from release_artifacts import verify,files,excluded,METADATA,MANIFEST
from install_support import digest
UNITS=('freedomgate.service','freedomgate-network.service')
GENERATED={'.install-ready.json'}

def stamp(path):
    value=path.lstat()
    if path.is_symlink():return {'link':os.readlink(path),'resolved':str(path.resolve(strict=True))}
    if path.is_dir():return {'directory':True,'mode':stat.S_IMODE(value.st_mode)}
    if not path.is_file():raise ValueError('Unsupported activation input.')
    return {'device':value.st_dev,'inode':value.st_ino,'size':value.st_size,'mode':stat.S_IMODE(value.st_mode),'mtime':value.st_mtime_ns,'ctime':value.st_ctime_ns}

def atomic_json(path,value,mode=0o600):
    path=pathlib.Path(path);temporary=None
    try:
        with tempfile.NamedTemporaryFile(mode='w',dir=path.parent,prefix='.activation-',delete=False) as out:
            temporary=pathlib.Path(out.name);os.fchmod(out.fileno(),mode);json.dump(value,out,indent=2);out.write('\n');out.flush();os.fsync(out.fileno())
        os.replace(temporary,path);temporary=None
        fd=os.open(path.parent,os.O_RDONLY)
        try:os.fsync(fd)
        finally:os.close(fd)
    finally:
        if temporary is not None:temporary.unlink(missing_ok=True)

class Activation:
    def __init__(self,base='/opt/freedomgate',etc='/etc',proc='/proc',run=subprocess.run,dpkg='/var/lib/dpkg/status'):
        self.base=pathlib.Path(base).resolve();self.etc=pathlib.Path(etc);self.proc=pathlib.Path(proc);self.run=run;self.dpkg=pathlib.Path(dpkg)
    def current(self):
        path=(self.base/'current').resolve(strict=True)
        if path.parent!=self.base/'releases':raise ValueError('Invalid active release.')
        return path
    def inventory(self,root):
        if any((root/name).is_symlink() for name in [MANIFEST,METADATA]):raise ValueError('Activation metadata must be regular files.')
        data=json.loads((root/MANIFEST).read_text())
        if not isinstance(data,dict) or data.get('version')!=1 or not isinstance(data.get('files'),dict) or not data['files']:raise ValueError('Invalid activation inventory.')
        actual={p.relative_to(root).as_posix() for p in files(root) if not any(excluded(part) for part in p.relative_to(root).parts) and p.relative_to(root).as_posix() not in GENERATED}
        if actual!=set(data['files']):raise ValueError('Unrecorded activation inputs.')
        return data['files']
    def stamps(self,root):
        inventory=self.inventory(root)
        return {name:stamp(root/name) for name in [*sorted(inventory),MANIFEST,METADATA]}
    def verified(self,root):
        before=self.stamps(root);metadata=verify(root,strict=False)
        if before!=self.stamps(root):raise ValueError('Activation inputs changed during verification.')
        return metadata,before
    def services(self):
        result={}
        for unit in UNITS:
            row=self.run(['systemctl','show',unit,'--property=MainPID,ActiveState,SubState,ExecMainStartTimestampMonotonic'],check=True,capture_output=True,text=True,timeout=5)
            state=dict(line.split('=',1) for line in row.stdout.splitlines() if '=' in line)
            if state.get('ActiveState')!='active' or state.get('SubState')!='running' or not re.fullmatch('[1-9][0-9]*',state.get('MainPID','')):raise ValueError('A gateway service is not running.')
            process=self.proc/state['MainPID'];fields=(process/'stat').read_text().rsplit(')',1)
            if len(fields)!=2 or len(fields[1].split())<20:raise ValueError('Service process evidence is unavailable.')
            state['cwd']=str((process/'cwd').resolve(strict=True));state['exe']=str((process/'exe').resolve(strict=True));state['start']=fields[1].split()[19]
            result[unit]=state
        return result
    def runtime(self):
        modules={};root=self.base/'modules'
        for folder in sorted(root.iterdir()) if root.exists() else []:
            if not folder.is_dir():continue
            current=folder/'current'
            if not current.exists() and not current.is_symlink():continue
            target=current.resolve(strict=True)
            if not target.is_dir() or not target.is_relative_to(self.base):raise ValueError('Module activation path escapes the installation.')
            paths=[target,*sorted(target.rglob('*'))]
            if any(path.is_symlink() for path in paths):raise ValueError('Nested module links require full activation.')
            modules[folder.name]={'current':stamp(current),'files':{str(p.relative_to(target)):stamp(p) for p in paths}}
        node=self.base/'runtime/node';binary=node/'bin/node'
        if not binary.is_file() or not node.resolve(strict=True).is_relative_to(self.base):raise ValueError('Invalid active runtime.')
        paths=[self.etc/'freedomgate/freedomgate.env',self.etc/'systemd/journald.conf.d/freedomgate.conf']
        for unit in UNITS:
            paths.append(self.etc/'systemd/system'/unit)
            directory=self.etc/'systemd/system'/(unit+'.d')
            if directory.exists():paths.extend(sorted(p for p in directory.rglob('*') if p.is_file()))
        configuration={}
        for path in paths:
            if not path.exists():configuration[str(path)]=None;continue
            # Custom EnvironmentFile expansions cannot be proved unchanged here.
            if path.suffix in ['.service','.conf'] and 'systemd' in path.parts:
                for line in path.read_text().splitlines():
                    if line.strip().startswith('EnvironmentFile=') and line.strip().split('=',1)[1] not in ['', '-/etc/freedomgate/freedomgate.env','/etc/freedomgate/freedomgate.env']:raise ValueError('Custom service environment requires activation.')
            configuration[str(path)]={'state':stamp(path),'sha256':digest(path)}
        return {'modules':modules,'node':{'link':stamp(node),'mode':stat.S_IMODE(binary.stat().st_mode),'sha256':digest(binary)},'configuration':configuration,'packages':digest(self.dpkg) if self.dpkg.is_file() else None,'services':self.services()}
    def proof(self,path):
        path=pathlib.Path(path)
        if path.is_symlink() or not path.is_file() or path.stat().st_size>32*1024*1024 or path.stat().st_uid!=os.geteuid() or path.stat().st_mode&0o077:raise ValueError('Invalid activation proof.')
        data=json.loads(path.read_text())
        if not isinstance(data,dict) or data.get('schema')!=1:raise ValueError('Unsupported activation proof.')
        return data
    def capture(self,proof,commit):
        current=self.current();metadata=json.loads((current/METADATA).read_text())
        if not isinstance(metadata,dict) or metadata.get('updatePhase')!='modules-pending' or metadata.get('commit')!=commit:return False
        metadata,state=self.verified(current)
        runtime=self.runtime()
        if self.current()!=current or self.stamps(current)!=state:return False
        atomic_json(proof,{'schema':1,'current':str(current),'commit':commit,'files':state,'runtime':runtime})
        return True
    def unchanged(self,data,commit):
        current=self.current()
        return data.get('commit')==commit and data.get('current')==str(current) and data.get('files')==self.stamps(current) and data.get('runtime')==self.runtime()
    def candidate(self,path):
        path=pathlib.Path(path)
        if path.is_symlink() or path.resolve().parent!=self.base/'releases' or path.resolve()==self.current():raise ValueError('Invalid final release candidate.')
        return path.resolve()
    def check(self,proof,candidate,commit):
        candidate=self.candidate(candidate);metadata,state=self.verified(candidate)
        if metadata.get('commit')!=commit or metadata.get('updatePhase')=='modules-pending':raise ValueError('The final release is incomplete.')
        try:data=self.proof(proof);current=self.current();old=json.loads((current/METADATA).read_text())
        except (OSError,ValueError,TypeError):return False
        if not isinstance(old,dict) or old.get('updatePhase')!='modules-pending' or old.get('localChanges')!=metadata.get('localChanges'):return False
        try:
            if not self.unchanged(data,commit):return False
            old_inventory=self.inventory(current);new_inventory=self.inventory(candidate)
            if old_inventory!=new_inventory:return False
            if any(stat.S_IMODE((current/name).stat().st_mode)!=stat.S_IMODE((candidate/name).stat().st_mode) for name in new_inventory):return False
        except (OSError,ValueError,subprocess.SubprocessError):return False
        data['checked']={'candidate':str(candidate),'files':state};atomic_json(proof,data);return True
    def finalize(self,proof,candidate,commit):
        data=self.proof(proof);candidate=self.candidate(candidate);checked=data.get('checked',{})
        if checked.get('candidate')!=str(candidate) or checked.get('files')!=self.stamps(candidate) or not self.unchanged(data,commit):raise ValueError('Activation inputs changed before finalization.')
        current=self.current();metadata=json.loads((candidate/METADATA).read_text())
        if metadata.get('commit')!=commit or metadata.get('updatePhase')=='modules-pending':raise ValueError('The final release is incomplete.')
        # Inventories were independently verified and identical: retain the
        # standard manifest, rather than rebuilding it over runtime files.
        atomic_json(current/METADATA,metadata,0o644)
        shutil.rmtree(candidate)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('op',choices=['capture','check','finalize']);parser.add_argument('--proof',required=True);parser.add_argument('--candidate');parser.add_argument('--commit',required=True);parser.add_argument('--base',default='/opt/freedomgate');parser.add_argument('--etc',default='/etc');parser.add_argument('--proc',default='/proc');parser.add_argument('--dpkg',default='/var/lib/dpkg/status');args=parser.parse_args()
    if not re.fullmatch('[a-f0-9]{40}',args.commit):parser.error('Invalid update revision.')
    if args.op!='capture' and not args.candidate:parser.error('A final release candidate is required.')
    activation=Activation(args.base,args.etc,args.proc,dpkg=args.dpkg)
    if args.op=='capture':
        try:ok=activation.capture(args.proof,args.commit)
        except (OSError,ValueError,RuntimeError,subprocess.SubprocessError):ok=False
        raise SystemExit(0 if ok else 3)
    if args.op=='check':raise SystemExit(0 if activation.check(args.proof,args.candidate,args.commit) else 3)
    activation.finalize(args.proof,args.candidate,args.commit)
