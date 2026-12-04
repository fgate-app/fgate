#!/usr/bin/env python3
"""Migrate metadata only after proving the old worker's source matches its archive."""
import hashlib,json,pathlib,shutil,subprocess,sys,tempfile
from release_artifacts import excluded

def verify(work):
    work=pathlib.Path(work)
    job=json.loads((work/'job.json').read_text())
    archive=work/'source.tar.gz'
    if archive.stat().st_size>128*1024*1024:raise ValueError('Source archive is too large')
    with archive.open('rb') as stream:checksum=hashlib.file_digest(stream,'sha256').hexdigest()
    if checksum!=job.get('sha256'):raise ValueError('Legacy source archive checksum mismatch')
    source=work/'source'
    def inventory(root):
        result={}
        for path in root.rglob('*'):
            relative=path.relative_to(root)
            if any(excluded(part) for part in relative.parts):continue
            if path.is_symlink():raise ValueError('Legacy source links are not supported')
            if relative.as_posix() in ('system-release.json','release-manifest.json'):continue
            if path.is_file():
                with path.open('rb') as stream:result[relative.as_posix()]=hashlib.file_digest(stream,'sha256').hexdigest()
        return result
    with tempfile.TemporaryDirectory(prefix='legacy-verify-',dir=work) as temporary:
        verified=pathlib.Path(temporary)/'source'
        subprocess.run([sys.executable,str(source/'scripts/extract-system.py'),str(archive),str(verified),job['commit']],check=True)
        if inventory(verified)!=inventory(source):raise ValueError('Legacy source does not match the downloaded archive')
        for name in ('system-release.json','release-manifest.json'):
            pending=source/(name+'.verified')
            shutil.copyfile(verified/name,pending)
            pending.replace(source/name)

if __name__=='__main__':verify(sys.argv[1])
