#!/usr/bin/env python3
"""Conservative native release retention. Never manages user configuration backups."""
import argparse,fcntl,json,math,os,pathlib,re,shutil,time

class Retention:
    def __init__(self,base='/opt/freedomgate',etc='/etc',proc='/proc'):
        self.base=pathlib.Path(base).resolve();self.etc=pathlib.Path(etc);self.proc=pathlib.Path(proc)
        self.releases=self.base/'releases'
    def release(self,path):
        try:return self.releases/pathlib.Path(path).resolve().relative_to(self.releases).parts[0]
        except (ValueError,IndexError):return None
    def reference_roots(self):
        return [self.releases,self.base/'deploy-backups',self.base/'.retention-trash',self.base/'build-tools']
    def references(self,paths):
        found=set()
        roots=self.reference_roots()
        for path in paths:
            if path.is_symlink():
                resolved=path.resolve()
                for root in roots:
                    try:found.add(root/resolved.relative_to(root).parts[0])
                    except (ValueError,IndexError):pass
            elif path.is_file():
                if path.stat().st_size>4*1024*1024:raise ValueError('Reference evidence exceeds the safe scan limit.')
                data=path.read_bytes().decode('utf8',errors='replace')
                for root in roots:
                    for name in re.findall(re.escape(str(root))+r"/([^/\s\x00\"'\;]+)",data):found.add(root/name)
        return found
    def protected(self,current,previous):
        protected={current,previous}-{None}
        # Symlinks outside releases include installed module/runtime references.
        paths=[]
        unit_roots=[self.etc/'systemd/system',self.etc.parent/'run/systemd/system',self.etc.parent/'run/systemd/transient',self.etc.parent/'usr/lib/systemd/system',self.etc.parent/'lib/systemd/system']
        for root in [self.base/'modules',self.base/'runtime',*unit_roots]:
            if root.exists():paths.extend(p for p in root.rglob('*') if p.is_symlink() or root in unit_roots)
        protected.update(self.references(paths))
        # Unreadable process evidence aborts cleanup rather than guessing.
        for process in self.proc.iterdir():
            if not process.name.isdigit():continue
            try:
                protected.update(self.references([process/'cwd',process/'exe',process/'cmdline',process/'environ']))
                fd=process/'fd'
                if fd.exists():protected.update(self.references(fd.iterdir()))
                maps=process/'maps'
                if maps.exists():protected.update(self.references([maps]))
            except (FileNotFoundError,ProcessLookupError):pass
        return protected
    def snapshot_references(self,path):
        data=json.loads((path/'transaction.json').read_text())
        found=self.references([path/name for name in ['freedomgate.service','freedomgate-network.service','env']])
        for row in data.get('records',{}).values():
            target=row.get('target')
            if target:
                resolved=pathlib.Path(target) if os.path.isabs(target) else pathlib.Path(row.get('path',str(self.base/'current'))).parent/target
                release=self.release(resolved)
                if release:found.add(release)
        return found
    def snapshot_candidates(self,selected,marker,ready,protected,prune):
        # Older installers did not write completion markers. Once a later
        # installation is ready, their snapshots cannot remain pending forever.
        cutoff=marker.stat().st_mtime_ns
        confirmed=ready.get('time')
        if isinstance(confirmed,(int,float)) and not isinstance(confirmed,bool) and math.isfinite(confirmed) and confirmed>0:
            cutoff=min(cutoff,int(confirmed*1_000_000_000))
        candidates=[]
        root=self.base/'deploy-backups'
        for path in root.iterdir() if root.exists() else []:
            if path.is_symlink() or not path.is_dir() or '-installer-' not in path.name:continue
            transaction=path/'transaction.json'
            if transaction.is_symlink() or not transaction.is_file():continue
            done=path/'install-complete.json'
            if done.is_symlink():raise ValueError('Invalid installer completion record.')
            if done.is_file():
                completed=json.loads(done.read_text())
                if not isinstance(completed,dict) or not self.release(completed.get('release','')):raise ValueError('Invalid completed installer snapshot.')
            stale=transaction.stat().st_mtime_ns<cutoff
            removable=path!=selected and stale
            if removable:candidates.append(path)
            if not removable or not prune:
                # Only the chosen rollback, recent work or externally referenced
                # snapshots need to retain their application dependencies.
                protected.add(path)
        return candidates
    def protect_dependencies(self,protected):
        # A worklist handles shared dependencies/cycles without rereading every
        # snapshot and walking its tree on each closure iteration.
        pending=list(protected);scanned=set()
        while pending:
            path=pending.pop()
            if path in scanned:continue
            scanned.add(path)
            if not path.exists():continue
            extra=self.references(p for p in path.rglob('*') if p.is_symlink())
            if path.parent==self.base/'deploy-backups' and (path/'transaction.json').is_file():extra.update(self.snapshot_references(path))
            for dependency in extra-protected:
                protected.add(dependency);pending.append(dependency)
    def build_candidates(self,protected):
        # Only private scratch directories made by our builder. Toolchains and
        # reusable Cargo/Go/npm/download caches are deliberately outside this list.
        root=self.base/'build-tools'
        if root.is_symlink() or not root.is_dir():return []
        cutoff=time.time()-3600
        return [p for p in root.iterdir() if not p.is_symlink() and p.is_dir()
                and p.name.startswith(('.geph-build-','.geph-rust-'))
                and p.stat().st_mtime<cutoff and p not in protected]
    def run(self,previous,prune_snapshots=False,apply=False):
        self.base.mkdir(parents=True,exist_ok=True)
        with (self.base/'.retention.lock').open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            current=self.release(self.base/'current');previous=self.release(previous) if previous else None
            if not current or not current.is_dir() or current.is_symlink() or (self.base/'current').resolve()!=current:raise ValueError('Current release is not a managed directory.')
            if previous and (not previous.is_dir() or previous.is_symlink()):raise ValueError('Rollback release is not a managed directory.')
            # The caller must have completed readiness; direct CLI use also requires its marker.
            marker=current/'.install-ready.json'
            if marker.is_symlink() or not marker.is_file():raise ValueError('Release readiness has not been confirmed.')
            ready=json.loads(marker.read_text())
            if ready.get('previous')!=(str(previous) if previous else None):raise ValueError('Rollback release does not match readiness record.')
            selected_backup=pathlib.Path(ready.get('backup','')).resolve()
            if selected_backup.parent!=self.base/'deploy-backups' or (selected_backup/'transaction.json').is_symlink() or not (selected_backup/'transaction.json').is_file():raise ValueError('The rollback snapshot is missing or invalid.')
            protected=self.protected(current,previous)
            update=self.base/'module-updates/system.json'
            if update.is_file() and json.loads(update.read_text()).get('state') in ['downloading','verifying','installing','restarting']:
                protected.update(self.references([update]))
            protected.add(selected_backup)
            snapshot_candidates=self.snapshot_candidates(selected_backup,marker,ready,protected,prune_snapshots)
            self.protect_dependencies(protected)
            snapshot_candidates=[p for p in snapshot_candidates if p not in protected]
            candidates=[p for p in self.releases.iterdir() if p.is_dir() and not p.is_symlink() and p not in protected]
            builds=self.build_candidates(protected)
            report={'buildCandidates':sorted(map(str,builds)),'version':1,'time':time.time(),'current':str(current),'rollback':str(previous) if previous else None,'protected':sorted(map(str,protected)),'releaseCandidates':sorted(map(str,candidates)),'snapshotCandidates':sorted(map(str,snapshot_candidates)),'removed':[],'freedBytes':0,'applied':apply}
            if apply:
                def save():
                    pending=self.base/'retention-report.next';pending.write_text(json.dumps(report));pending.chmod(0o600);pending.replace(self.base/'retention-report.json')
                report['state']='running';save()
                before=shutil.disk_usage(self.base).free
                for path in ([*snapshot_candidates] if prune_snapshots else [])+candidates+builds:
                    # A rename confines interrupted deletion to a resumable quarantine.
                    if self.release(self.base/'current')!=current:raise ValueError('Current release changed during retention.')
                    trash=self.base/'.retention-trash';trash.mkdir(exist_ok=True,mode=0o700)
                    target=trash/(path.parent.name+'--'+path.name)
                    if target.exists():raise ValueError('Retention quarantine name already exists.')
                    report['pendingRemoval']=str(path);save()
                    path.rename(target);shutil.rmtree(target);report['removed'].append(str(path));report['pendingRemoval']=None;save()
                trash=self.base/'.retention-trash'
                if trash.exists():
                    for path in trash.iterdir():
                        if path not in protected and path.is_dir() and not path.is_symlink() and path.name.startswith(('releases--','deploy-backups--','build-tools--')):shutil.rmtree(path)
                report['freedBytes']=max(0,shutil.disk_usage(self.base).free-before)
                report['state']='complete';save()
            return report

def mark_ready(base,previous,backup):
    root=pathlib.Path(base).resolve();current=(root/'current').resolve();releases=root/'releases'
    if current.parent!=releases or current.is_symlink():raise ValueError('Invalid active release.')
    prior=pathlib.Path(previous).resolve() if previous else None
    if prior and prior.parent!=releases:raise ValueError('Invalid rollback release.')
    backup=pathlib.Path(backup).resolve()
    if backup.parent!=root/'deploy-backups' or not (backup/'transaction.json').is_file():raise ValueError('Invalid installer snapshot.')
    record={'previous':str(prior) if prior else None,'backup':str(pathlib.Path(backup).resolve()),'time':time.time()}
    pending=current/'.install-ready.next';pending.write_text(json.dumps(record));pending.replace(current/'.install-ready.json')
    pending=pathlib.Path(backup)/'install-complete.next';pending.write_text(json.dumps({'release':str(current),'time':time.time()}));pending.replace(pathlib.Path(backup)/'install-complete.json')

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--base',default='/opt/freedomgate');parser.add_argument('--previous',default='');parser.add_argument('--backup');parser.add_argument('--mark-ready',action='store_true');parser.add_argument('--apply',action='store_true');parser.add_argument('--prune-snapshots',action='store_true');parser.add_argument('--complete-backup');args=parser.parse_args()
    if args.complete_backup:
        backup=pathlib.Path(args.complete_backup);pending=backup/'install-complete.next';pending.write_text(json.dumps({'release':str((pathlib.Path(args.base)/'current').resolve()),'time':time.time()}));pending.replace(backup/'install-complete.json')
    if not args.previous and not args.mark_ready:
        args.previous=json.loads((pathlib.Path(args.base)/'current/.install-ready.json').read_text()).get('previous') or ''
    if args.mark_ready:mark_ready(args.base,args.previous,args.backup)
    else:print(json.dumps(Retention(args.base).run(args.previous,prune_snapshots=args.prune_snapshots,apply=args.apply)))
