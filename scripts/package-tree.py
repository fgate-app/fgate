#!/usr/bin/env python3
"""Assemble a release from explicit inputs; local diagnostics and state never enter it."""
import argparse,json,pathlib,re,shutil,subprocess
from release_artifacts import excluded,provenance,write_metadata,verify
from install_support import public_tree
DIRECTORIES=['shared','server','packaging','docs','tests','.storybook']
FILES=['package.json','package-lock.json','README.md','LICENSE','Dockerfile','compose.yaml','.dockerignore','install.sh']
WEB=['src','public','dist','index.html','vite.config.js']
def ignored(folder,names):
    path=pathlib.Path(folder)
    if path.parent.name=='bin' and path.name in ['linux-arm64','linux-amd64'] and path.parent.parent.name in ['tor','lantern','geph']:
        id=path.parent.parent.name;version=json.loads((path.parents[3]/'packaging'/(id+'.lock.json')).read_text())['version'];return [name for name in names if name!=version]
    return [name for name in names if excluded(name) or name=='node_modules' or path.name=='bin' and str(path).endswith(('server/outline/bin','server/access-points/bin','server/lantern/bin','server/tor/bin','server/geph/bin')) and name not in ['linux-arm64','linux-amd64']]
def assemble(source,target,installer=False):
    source,target=pathlib.Path(source).resolve(),pathlib.Path(target).resolve()
    if source==target or any(target.is_relative_to(source/name) for name in [*DIRECTORIES,'scripts','web']):raise ValueError('Release destination must not overlap release inputs')
    if target.exists() and any(target.iterdir()):raise ValueError('Release destination must be empty')
    scripts=json.loads((source/'packaging/release-scripts.json').read_text())
    if any(not isinstance(name,str) or not re.fullmatch(r'[\w.-]+',name) or name in ['.','..'] for name in scripts):raise ValueError('Invalid release script name')
    required=[*(source/name for name in FILES),*(source/name for name in DIRECTORIES if name not in ['tests','.storybook','docs']),*(source/'web'/name for name in WEB),*(source/'scripts'/name for name in scripts)]
    if any(not path.exists() for path in required):raise ValueError('A required release input is missing')
    runtime=json.loads((source/'packaging/runtime-packages.json').read_text())
    if not isinstance(runtime,dict) or not runtime or any(not re.fullmatch(r'[a-z0-9][a-z0-9._-]*',name) or not isinstance(files,list) or not files or any(not isinstance(file,str) or pathlib.PurePosixPath(file).is_absolute() or '..' in pathlib.PurePosixPath(file).parts for file in files) for name,files in runtime.items()):raise ValueError('Invalid runtime dependency manifest')
    lock=json.loads((source/'package-lock.json').read_text())
    for name in runtime:
        package=source/'node_modules'/name
        if any(not (package/file).is_file() for file in ['package.json','LICENSE',*runtime[name]]):raise ValueError('Prepared runtime dependency is missing: '+name)
        manifest=json.loads((package/'package.json').read_text())
        expected=lock.get('packages',{}).get('node_modules/'+name,{}).get('version')
        if not isinstance(expected,str) or not expected or manifest.get('version')!=expected:raise ValueError('Runtime dependency does not match package-lock: '+name)
    version={**provenance(source),'version':json.loads((source/'package.json').read_text())['version']}
    # Reject escaping symlinks before any copy follows an explicit root/file.
    for path in [*required,*(source/'node_modules'/name for name in runtime)]:
        if path.is_symlink() or path.exists() and not path.resolve().is_relative_to(source):raise ValueError('Release input escapes the source tree')
    tracked=None
    if (source/'.git').exists():
        try:tracked=set(subprocess.check_output(['git','-C',str(source),'ls-files','-z'],text=True).split('\0'))
        except (OSError,subprocess.SubprocessError):pass
    target.mkdir(parents=True,exist_ok=True)
    for name in runtime:
        shutil.copytree(source/'node_modules'/name,target/'node_modules'/name,ignore=ignored,symlinks=True)
    def selected(folder,names):
        excluded=ignored(folder,names)
        if pathlib.Path(folder)==source/'docs':return [name for name in names if name!='licenses']
        if pathlib.Path(folder)==source/'packaging':excluded.append('prebuilt')
        if installer and pathlib.Path(folder)==source/'packaging':excluded.append('release-bundles')
        if installer and pathlib.Path(folder).name in ['outline','access-points','lantern','tor','geph'] and pathlib.Path(folder).parent.name=='server':excluded.append('bin')
        if tracked is not None and pathlib.Path(folder).is_relative_to(source/'tests'):
            excluded.extend(name for name in names if not any(item==str((pathlib.Path(folder)/name).relative_to(source)) or item.startswith(str((pathlib.Path(folder)/name).relative_to(source))+'/') for item in tracked))
        return excluded
    for name in DIRECTORIES:
        if (source/name).exists():shutil.copytree(source/name,target/name,ignore=selected,symlinks=True)
    for name in FILES:shutil.copy2(source/name,target/name)
    (target/'web').mkdir()
    for name in WEB:
        src,dest=source/'web'/name,target/'web'/name
        if src.is_dir():shutil.copytree(src,dest,ignore=ignored,symlinks=True)
        else:shutil.copy2(src,dest)
    (target/'scripts').mkdir()
    for name in scripts:shutil.copy2(source/'scripts'/name,target/'scripts'/name)
    # All links must remain within the packaged tree; no local private files via symlinks.
    for path in target.rglob('*'):
        if path.is_symlink() and (not path.resolve().is_relative_to(target) or not path.exists()):raise ValueError('Release symlink escapes the package or is broken')
    write_metadata(target,version)
    verify(target)
    public_tree(target)
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--source',required=True);parser.add_argument('--target');parser.add_argument('--verify',action='store_true');parser.add_argument('--inputs-only',action='store_true');parser.add_argument('--installer',action='store_true',help='Exclude binaries fetched or built at installation');args=parser.parse_args();verify(args.source,strict=not args.inputs_only) if args.verify else assemble(args.source,args.target,installer=args.installer)
