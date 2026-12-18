#!/usr/bin/env python3
"""Real systemctl only for a unique throwaway unit; no production services."""
import json,os,pathlib,pwd,shutil,signal,subprocess,tempfile,time,uuid
ROOT=pathlib.Path(__file__).resolve().parents[2]
def main():
 if os.geteuid()!=0:raise SystemExit('Root is required for the isolated temporary unit.')
 folder=pathlib.Path(tempfile.mkdtemp(prefix='fg-recovery-systemd-',dir='/var/tmp'));unit='fg-audit-recovery-'+uuid.uuid4().hex[:10];user=pwd.getpwnam('freedomgate')
 unitfile=pathlib.Path('/run/systemd/system')/(unit+'.service');assert not unitfile.exists()
 node=os.environ.get('FREEDOMGATE_NODE','/opt/freedomgate/runtime/node/bin/node')
 def run(*args,check=True):return subprocess.run(args,capture_output=True,text=True,check=check)
 def snapshot():
  try:return json.loads((folder/'snapshot.json').read_text())
  except (OSError,ValueError):return {}
 def wait(predicate):
  end=time.monotonic()+15
  while time.monotonic()<end:
   value=snapshot()
   if predicate(value):return value
   time.sleep(.05)
  raise AssertionError('Temporary recovery unit deadline exceeded')
 try:
  (folder/'boot-id').write_text('fixture-boot-one');os.chown(folder,user.pw_uid,user.pw_gid);os.chown(folder/'boot-id',user.pw_uid,user.pw_gid)
  unitfile.write_text('[Service]\nType=simple\nUser=freedomgate\nGroup=freedomgate\nRestart=on-failure\nRestartSec=100ms\nPrivateNetwork=yes\nNoNewPrivileges=yes\nProtectSystem=strict\nReadWritePaths='+str(folder)+'\nEnvironment=FG_RECOVERY_FIXTURE='+str(folder)+'\nExecStart='+node+' '+str(ROOT/'tests/fixtures/recovery-systemd.mjs')+'\n')
  run('systemctl','daemon-reload');run('systemctl','start',unit)

  first=wait(lambda s:s.get('runs')==1);os.kill(first['pid'],signal.SIGKILL)
  recovered=wait(lambda s:s.get('starts',0)>first['starts'] and s.get('runs',0)>first['runs']);assert recovered['pid']!=first['pid']
  run('systemctl','stop',unit);time.sleep(.35);assert run('systemctl','is-active','--quiet',unit,check=False).returncode!=0;assert snapshot()['starts']==recovered['starts']
  run('systemctl','start',unit);active=wait(lambda s:s.get('starts',0)>recovered['starts'] and s.get('runs',0)>recovered['runs'])
  (folder/'command.json').write_text('{"stop":true}');os.chown(folder/'command.json',user.pw_uid,user.pw_gid);paused=wait(lambda s:s.get('stopped') is True)
  run('systemctl','restart',unit);same_boot=wait(lambda s:s.get('starts',0)>paused['starts']);time.sleep(.15);assert snapshot()['runs']==paused['runs'];assert same_boot['stopped'] is True
  run('systemctl','stop',unit);(folder/'boot-id').write_text('fixture-boot-two');run('systemctl','start',unit);new_boot=wait(lambda s:s.get('runs',0)>paused['runs']);assert new_boot['stopped'] is False
  print(json.dumps({'temporaryUnit':unit,'killRecovered':True,'systemctlStopStayedStopped':True,'explicitStartWorked':True,'uiStopSurvivedSameBootRestart':True,'newBootClearedStop':True,'productionServicesTouched':False}))
 finally:
  run('systemctl','stop',unit,check=False);run('systemctl','reset-failed',unit,check=False);unitfile.unlink(missing_ok=True);run('systemctl','daemon-reload',check=False);shutil.rmtree(folder)
if __name__=='__main__':main()
