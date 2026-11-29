import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const fixture=String.raw`
import sys,tempfile,pathlib,json,importlib.util,unittest.mock,os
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
 if case=='keep-snapshots':(previous/'transaction.json').write_text(json.dumps({'records':{'current':{'kind':'link','target':str(releases/'old')}}}))
 if case=='snapshot-link':
  modules=base/'modules';modules.mkdir();(modules/'active').symlink_to(previous)
 if case=='unready':
  try:retention.run(releases/'previous',apply=True);assert False
  except ValueError:pass
  assert (releases/'old').exists()
 else:
  if case=='rollback':
   spec=importlib.util.spec_from_file_location('transaction','scripts/install-transaction.py');txm=importlib.util.module_from_spec(spec);spec.loader.exec_module(txm)
   import subprocess
   tx=txm.InstallTransaction(base,etc,base/'state',lambda *a,**k:subprocess.CompletedProcess(a,0))
   (base/'current').unlink();(base/'current').symlink_to(releases/'previous');current=tx.snapshot()
   (base/'current').unlink();(base/'current').symlink_to(releases/'current')
  m.mark_ready(base,releases/'previous',current)
  if case=='references':
   modules=base/'modules';modules.mkdir();(modules/'active').symlink_to(releases/'old')
   service=etc/'systemd/system';service.mkdir(parents=True);(service/'worker.service').write_text('ExecStart='+str(releases/'unused'/'worker'))
   process=proc/'12';process.mkdir();(process/'environ').write_bytes(('ROOT='+str(releases/'old')+'/worker').encode())
  if case=='incomplete':
   failed=backups/'failed-installer-2';failed.mkdir();(failed/'transaction.json').write_text(json.dumps({'records':{'current':{'target':str(releases/'old')}}}))
  report=retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=False)
  assert (releases/'old').exists() and previous.exists()
  if case=='interrupt':
   original=m.shutil.rmtree
   with unittest.mock.patch.object(m.shutil,'rmtree',side_effect=OSError('interrupted')):
    try:retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=True);assert False
    except OSError:pass
   assert (releases/'current').exists() and (releases/'previous').exists()
  report=retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=True)
  assert (releases/'current').exists() and (releases/'previous').exists() and (releases/'dependency').exists()
  assert (releases/'old').exists()==(case in ['references','incomplete','keep-snapshots'])
  assert (releases/'unused').exists()==(case=='references')
  assert current.exists() and previous.exists()==(case in ['snapshot-link','keep-snapshots']) and manual.exists() and (state/'user.fgbackup').read_text()=='encrypted'
  assert report['rollback']==str(releases/'previous') and report['freedBytes']>=0
  again=retention.run(releases/'previous',prune_snapshots=case!='keep-snapshots',apply=True);assert again['removed']==[]
  if case=='rollback':
   tx.restore(current);assert (base/'current').resolve()==releases/'previous'
print('ok')
`;
for(const scenario of ['unready','normal','references','incomplete','interrupt','snapshot-link','rollback','keep-snapshots'])test('release retention: '+scenario,()=>{
 assert.match(execFileSync('python3',['-c',fixture,scenario],{encoding:'utf8'}),/ok/);
});
