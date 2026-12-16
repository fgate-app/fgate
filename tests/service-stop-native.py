#!/usr/bin/env python3
"""Disposable systemd unit: no production services or network are changed."""
import json,os,pathlib,subprocess,time,uuid
root=pathlib.Path(__file__).resolve().parents[1]
name='fg-resilience-'+uuid.uuid4().hex[:8]+'.service';runtime=pathlib.Path('/run')/name.removesuffix('.service');path=pathlib.Path('/run/systemd/system')/name

def run(*args,check=True):return subprocess.run(args,check=check,capture_output=True,text=True).stdout.strip()
def pid():return int(run('systemctl','show',name,'-p','MainPID','--value') or '0')
def wait(predicate):
 for _ in range(100):
  if predicate():return
  time.sleep(.05)
 raise AssertionError('Disposable service did not reach the expected state')
try:
 for unit in ['freedomgate','freedomgate-network']:assert 'Restart=always' in (root/'packaging/systemd'/(unit+'.service')).read_text()
 assert 'RuntimeDirectoryPreserve=restart' in (root/'packaging/systemd/freedomgate-network.service').read_text()
 assert 'Wants=freedomgate-network.service' not in (root/'packaging/systemd/freedomgate.service').read_text()
 path.write_text('''[Unit]
Description=Isolated FreedomGate recovery policy test
[Service]
User=freedomgate
WorkingDirectory=/
ExecStart=/opt/freedomgate/runtime/node/bin/node -e "process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1000)"
Restart=always
RestartSec=100ms
PrivateTmp=true
PrivateNetwork=true
NoNewPrivileges=true
ProtectSystem=strict
'''.replace('Restart=always','RuntimeDirectory='+name.removesuffix('.service')+'\nRuntimeDirectoryPreserve=restart\nRestart=always'));path.chmod(0o644)
 run('systemctl','daemon-reload');run('systemctl','start',name);wait(lambda:pid()>0);first=pid();(runtime/'lease-fixture').write_text('synthetic');time.sleep(.2);os.kill(first,15);wait(lambda:pid()>0 and pid()!=first)
 assert (runtime/'lease-fixture').exists();run('systemctl','stop',name);assert not runtime.exists()
 for _ in range(5):assert pid()==0;time.sleep(.15)
 run('systemctl','start',name);wait(lambda:pid()>0)
 print(json.dumps({'disposableUnit':True,'unexpectedSigtermRecovered':True,'systemctlStopStayedStopped':True,'explicitStartWorked':True,'leasesRetainedOnRestartOnly':True,'productionServicesUntouched':True}))
finally:
 run('systemctl','stop',name,check=False);path.unlink(missing_ok=True);run('systemctl','daemon-reload');run('systemctl','reset-failed',name,check=False)
