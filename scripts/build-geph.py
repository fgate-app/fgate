#!/usr/bin/env python3
"""Build the pinned Geph module, including the FreedomGate SOCKS egress adapter."""
import argparse,hashlib,importlib.util,json,os,pathlib,shutil,subprocess,tarfile,tempfile
from install_support import verified_download,elf_architecture,public_tree,module_stage,run_build
ROOT=pathlib.Path(__file__).resolve().parents[1]
def toolchain(lock,platform,cache):
 prefix=cache/'rust'/lock['rustVersion']/platform;cargo=prefix/'bin/cargo'
 if cargo.exists():return cargo
 descriptor=lock['toolchains'][platform]
 cache.mkdir(parents=True,exist_ok=True)
 with tempfile.TemporaryDirectory(prefix='.geph-rust-',dir=cache) as work:
  work=pathlib.Path(work);staged=prefix.with_name(prefix.name+'.stage');shutil.rmtree(staged,ignore_errors=True);staged.mkdir(parents=True)
  try:
   for component in descriptor['components']:
    archive=work/(component['name']+'.tar.xz');verified_download(component['url'],archive,component['sha256'])
    destination=work/component['name'];destination.mkdir()
    with tarfile.open(archive) as package:package.extractall(destination,filter='data')
    roots=list(destination.iterdir())
    if len(roots)!=1:raise ValueError('Invalid Rust component archive')
    subprocess.run(['sh',str(roots[0]/'install.sh'),'--prefix='+str(staged),'--disable-ldconfig'],check=True)
   if not (staged/'bin/cargo').is_file() or not (staged/'bin/rustc').is_file():raise ValueError('Rust toolchain is incomplete')
   prefix.parent.mkdir(parents=True,exist_ok=True);staged.rename(prefix)
  finally:
   if staged.exists():shutil.rmtree(staged)

 return cargo

def build(platform,output,cargo=None,target=None):
 if platform not in ['linux-arm64','linux-amd64']:raise ValueError('Unsupported Geph platform')
 lock=json.loads((ROOT/'packaging/geph.lock.json').read_text());output=pathlib.Path(output).resolve()/lock['version'];module_stage('geph','checking',5)
 if output.exists():raise ValueError('Geph build destination already exists')
 archive=ROOT/lock['source']['path']
 if hashlib.sha256(archive.read_bytes()).hexdigest()!=lock['source']['sha256']:raise ValueError('Geph source checksum mismatch')
 cache=pathlib.Path(os.environ.get('FREEDOMGATE_BUILD_CACHE','/opt/freedomgate/build-tools')).resolve();cache.mkdir(parents=True,exist_ok=True);cargo=pathlib.Path(cargo) if cargo else toolchain(lock,platform,cache)
 with tempfile.TemporaryDirectory(prefix='.geph-build-',dir=cache) as work:
  work=pathlib.Path(work)
  with tarfile.open(archive) as source:source.extractall(work/'source',filter='data')
  spec=importlib.util.spec_from_file_location('geph_patch',ROOT/'scripts/patch-geph.py');patch=importlib.util.module_from_spec(spec);spec.loader.exec_module(patch);patch.patch(work/'source')
  env={**os.environ,'PATH':str(cargo.parent)+os.pathsep+os.environ.get('PATH',''),'CARGO_BUILD_JOBS':os.environ.get('CARGO_BUILD_JOBS','1'),'CARGO_PROFILE_RELEASE_LTO':'false','CARGO_PROFILE_RELEASE_CODEGEN_UNITS':'16'}
  env.setdefault('CARGO_HOME',str(cache/'cargo'));module_stage('geph','building',20)
  command=[str(cargo),'build','--locked','--release','--manifest-path',str(work/'source/binaries/geph5-client/Cargo.toml'),'--bin','geph5-client']
  if target:command+=['--target',target]
  run_build(command,cwd=work/'source',env=env,check=True)
  binary=pathlib.Path(env.get('CARGO_TARGET_DIR',work/'source/target'))
  if not binary.is_absolute():binary=work/'source'/binary
  binary=binary/target if target else binary;binary=binary/'release/geph5-client';module_stage('geph','verifying',85)
  return publish_build(lock,platform,binary,output)

def publish_build(lock,platform,binary,output):
 """Publish a trusted compiled artifact using the same checks as the builder."""
 binary,output=pathlib.Path(binary),pathlib.Path(output)
 if output.exists():raise ValueError('Geph build destination already exists')
 archive=ROOT/lock['source']['path']
 if hashlib.sha256(archive.read_bytes()).hexdigest()!=lock['source']['sha256']:raise ValueError('Geph source checksum mismatch')
 if elf_architecture(binary)!=platform:raise ValueError('Geph binary has an unexpected architecture')
 output.parent.mkdir(parents=True,exist_ok=True)
 with tempfile.TemporaryDirectory(prefix='.geph-',dir=output.parent) as stage:
  stage=pathlib.Path(stage);shutil.copy2(binary,stage/'geph-client');shutil.copy2(ROOT/'server/geph/COPYING.txt',stage/'COPYING.txt')
  manifest={**lock,'platform':platform,'binarySha256':hashlib.sha256(binary.read_bytes()).hexdigest()};(stage/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
  with tarfile.open(stage/'corresponding-source.tar.gz','w:gz') as source:
   for path in ['server/geph/egress.rs','server/geph/bootstrap.json','scripts/build-geph.py','scripts/patch-geph.py','scripts/install_support.py','packaging/geph.lock.json',lock['source']['path'],'server/geph/COPYING.txt']:
    source.add(ROOT/path,arcname=path)
  public_tree(stage);stage.rename(output)
 module_stage('geph','complete',100)
 return output


if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--platform',required=True);p.add_argument('--output',required=True);p.add_argument('--cargo');p.add_argument('--target');a=p.parse_args();print(build(a.platform,a.output,a.cargo,a.target))
