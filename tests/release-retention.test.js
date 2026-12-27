import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const fixture=String.raw`
import sys,tempfile,pathlib,json,importlib.util,unittest.mock,os,time,collections
spec=importlib.util.spec_from_file_location('retention','scripts/release-retention.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
with tempfile.TemporaryDirectory() as tmp:
 base=pathlib.Path(tmp).resolve()/'app';releases=base/'releases';releases.mkdir(parents=True)
 etc=pathlib.Path(tmp).resolve()/'etc';proc=pathlib.Path(tmp).resolve()/'proc';proc.mkdir()
 for name in ['old','previous','current','dependency','unused']:(releases/name).mkdir()
 (base/'current').symlink_to(releases/'current')
 backups=base/'deploy-backups';backups.mkdir()
 current=backups/'new-installer-1';current.mkdir();(current/'transaction.json').write_text('{}')
 previous=backups/'old-installer-1';previous.mkdir();(previous/'transaction.json').write_text('{}');(previous/'install-complete.json').write_text(json.dumps({'release':str(releases/'old')}))
 manual=backups/'manual';manual.mkdir();(manual/'keep').write_text('private')
 state=base/'configuration-backups';state.mkdir();(state/'user.fgbackup').write_text('encrypted')
 (releases/'current'/'linked').symlink_to(releases/'dependency')
 retention=m.Retention(base,etc,proc)
 case=sys.argv[1]
 if case.startswith('build-'):
  tools=base/'build-tools';tools.mkdir();stale=tools/'.geph-build-old';stale.mkdir();(stale/'object').write_text('scratch');rust=tools/'.geph-rust-old';rust.mkdir()
  for folder in [stale,rust]:os.utime(folder,(time.time()-7200,time.time()-7200))
  fresh=tools/'.geph-build-fresh';fresh.mkdir();(tools/'cargo').mkdir();(tools/'rust').mkdir();(tools/'unknown').mkdir();(tools/'.geph-build-file').write_text('keep')
  outside=pathlib.Path(tmp)/'outside';outside.mkdir();(tools/'.geph-build-link').symlink_to(outside)
  if case=='build-reference':
   process=proc/'13';process.mkdir();(process/'cmdline').write_bytes(('compiler\x00'+str(stale/'object')).encode())
  if case=='build-root-link':
   tools.rename(base/'tool-files');tools.symlink_to(base/'tool-files')

 if case=='keep-snapshots':(previous/'transaction.json').write_text(json.dumps({'records':{'current':{'kind':'link','target':str(releases/'old')}}}))
 if case in ['snapshot-link','active-update']:
  (previous/'transaction.json').write_text(json.dumps({'records':{'current':{'kind':'link','target':str(releases/'old')}}}))
 if case=='active-update':
  updates=base/'module-updates';updates.mkdir();(updates/'system.json').write_text(json.dumps({'state':'installing','backup':str(previous)}))
 if case=='snapshot-link':
  modules=base/'modules';modules.mkdir();(modules/'active').symlink_to(previous)
 if case=='unready':
  try:retention.run(releases/'previous',apply=True);assert False
  except ValueError:pass
  assert (releases/'old').exists()
 else:
  if case in ['rollback','two-phase']:
   spec=importlib.util.spec_from_file_location('transaction','scripts/install-transaction.py');txm=importlib.util.module_from_spec(spec);spec.loader.exec_module(txm)
   import subprocess
   tx=txm.InstallTransaction(base,etc,base/'state',lambda *a,**k:subprocess.CompletedProcess(a,0))
   (base/'current').unlink();(base/'current').symlink_to(releases/'previous');current=tx.snapshot()
   (base/'current').unlink();(base/'current').symlink_to(releases/'current')
  if case=='two-phase':
   (releases/'intermediate').mkdir();(base/'current').unlink();(base/'current').symlink_to(releases/'intermediate');inner=tx.snapshot()
   (base/'current').unlink();(base/'current').symlink_to(releases/'current');m.mark_ready(base,releases/'previous',inner)
  m.mark_ready(base,releases/'previous',current)
  if case=='references':
   modules=base/'modules';modules.mkdir();(modules/'active').symlink_to(releases/'old')
   service=etc/'systemd/system';service.mkdir(parents=True);(service/'worker.service').write_text('ExecStart='+str(releases/'unused'/'worker'))
   process=proc/'12';process.mkdir();(process/'environ').write_bytes(('ROOT='+str(releases/'old')+'/worker').encode())
  if case in ['incomplete','stale-incomplete','stale-active-snapshot']:
   failed=backups/'failed-installer-2';failed.mkdir();(failed/'transaction.json').write_text(json.dumps({'records':{'current':{'target':str(releases/'old')}}}))
  if case in ['stale-incomplete','stale-active-snapshot']:
   earlier=time.time()-86400;os.utime(failed/'transaction.json',(earlier,earlier))
   if case=='stale-active-snapshot':
    process=proc/'99';process.mkdir();(process/'cmdline').write_bytes(('worker\x00'+str(failed/'state')).encode())
  if case=='fresh-complete':
   failed=backups/'fresh-installer-3';failed.mkdir();(failed/'transaction.json').write_text(json.dumps({'records':{'current':{'target':str(releases/'old')}}}));(failed/'install-complete.json').write_text(json.dumps({'release':str(releases/'old')}))
  if case=='selected-dependency':(current/'transaction.json').write_text(json.dumps({'records':{'current':{'target':str(releases/'old')}}}))
  if case=='legacy-ready':
   record=releases/'current'/'.install-ready.json';data=json.loads(record.read_text());data.pop('time');record.write_text(json.dumps(data))
  if case=='snapshot-symlink':
   outside=pathlib.Path(tmp)/'outside-snapshot';outside.mkdir();(outside/'transaction.json').write_text('{}');(outside/'keep').write_text('private');(backups/'linked-installer-4').symlink_to(outside,target_is_directory=True)
  if case in ['ready-symlink','transaction-symlink','single-pass']:
   path=releases/'current'/'.install-ready.json' if case=='ready-symlink' else current/'transaction.json';outside=pathlib.Path(tmp)/'outside-record';outside.write_text(path.read_text());path.unlink();path.symlink_to(outside)
   try:retention.run(releases/'previous',prune_snapshots=True,apply=True);assert False
   except ValueError:pass
   assert (releases/'old').exists() and previous.exists() and outside.is_file()
   print('ok');sys.exit(0)
  if case=='malformed-snapshot':
   broken=backups/'broken-installer-3';broken.mkdir();(broken/'transaction.json').write_text('{}');(broken/'install-complete.json').write_text('{')
   try:retention.run(releases/'previous',prune_snapshots=True,apply=True);assert False
   except ValueError:pass
   assert (releases/'old').exists() and previous.exists()
   print('ok');sys.exit(0)
  if case=='unreadable-proc':
   with unittest.mock.patch.object(retention,'protected',side_effect=PermissionError('No process evidence')):
    try:retention.run(releases/'previous',prune_snapshots=True,apply=True);assert False
    except PermissionError:pass
   assert (releases/'old').exists() and previous.exists()
   print('ok');sys.exit(0)
  if case=='single-pass':
   (current/'transaction.json').write_text(json.dumps({'records':{'current':{'target':str(releases/'old')}}}));(releases/'old'/'cycle').symlink_to(releases/'current');reads=collections.Counter();original=retention.snapshot_references
   def counted(path):reads[path]+=1;return original(path)
   retention.snapshot_references=counted
  report=retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=False)
  if case=='single-pass':assert reads and max(reads.values())==1;reads.clear()
  assert (releases/'old').exists() and previous.exists()
  if case=='interrupt':
   original=m.shutil.rmtree
   with unittest.mock.patch.object(m.shutil,'rmtree',side_effect=OSError('interrupted')):
    try:retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=True);assert False
    except OSError:pass
   assert (releases/'current').exists() and (releases/'previous').exists()
  if case=='build-interrupt':
   original=m.shutil.rmtree
   def fail_scratch(path):
    if path.name.startswith('build-tools--'):raise OSError('Interrupted build cleanup')
    return original(path)
   with unittest.mock.patch.object(m.shutil,'rmtree',side_effect=fail_scratch):
    try:retention.run(releases/'previous',prune_snapshots=True,apply=True);assert False
    except OSError:pass
  report=retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=True)
  if case=='single-pass':assert reads and max(reads.values())==1;reads.clear()
  assert (releases/'current').exists() and (releases/'previous').exists() and (releases/'dependency').exists()
  assert (releases/'old').exists()==(case in ['references','incomplete','fresh-complete','selected-dependency','single-pass','stale-active-snapshot','keep-snapshots','snapshot-link','active-update'])
  assert (releases/'unused').exists()==(case=='references')
  assert current.exists() and previous.exists()==(case in ['snapshot-link','keep-snapshots','active-update']) and manual.exists() and (state/'user.fgbackup').read_text()=='encrypted'
  if case=='fresh-complete':assert failed.exists()
  if case=='snapshot-symlink':assert (outside/'keep').read_text()=='private'
  if case in ['incomplete','stale-incomplete','stale-active-snapshot']:assert failed.exists()==(case!='stale-incomplete')
  if case.startswith('build-'):
   assert (tools/'cargo').exists() and (tools/'rust').exists() and fresh.exists() and (tools/'unknown').exists() and outside.exists() and (tools/'.geph-build-link').is_symlink()
   assert stale.exists()==(case in ['build-reference','build-root-link'])
   assert rust.exists()==(case=='build-root-link')
   assert (tools/'.geph-build-file').is_file()
  assert report['rollback']==str(releases/'previous') and report['freedBytes']>=0
  again=retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=True);assert again['removed']==[]
  if case in ['rollback','two-phase']:
   if case=='two-phase':assert not inner.exists() and not (releases/'intermediate').exists()
   tx.restore(current);assert (base/'current').resolve()==releases/'previous'
print('ok')
`;
for(const scenario of ['unready','normal','references','incomplete','interrupt','snapshot-link','rollback','keep-snapshots','build-temp','build-reference','build-root-link','build-interrupt','two-phase','active-update','stale-incomplete','stale-active-snapshot','malformed-snapshot','unreadable-proc','fresh-complete','selected-dependency','legacy-ready','snapshot-symlink','ready-symlink','transaction-symlink','single-pass'])test('release retention: '+scenario,()=>{
 assert.match(execFileSync('python3',['-c',fixture,scenario],{encoding:'utf8'}),/ok/);
});
