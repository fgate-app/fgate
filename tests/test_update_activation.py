"""Offline activation proof and real shell-branch checks; never touches host services."""
import importlib.util,json,os,pathlib,shutil,stat,subprocess,sys,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from release_artifacts import write_metadata,verify
spec=importlib.util.spec_from_file_location('update_activation',ROOT/'scripts/update-activation.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
COMMIT='b'*40

class Fixture:
    def __init__(self,root):
        self.root=root.resolve();self.base=self.root/'app';self.etc=self.root/'etc';self.proc=self.root/'proc';self.work=self.root/'work';self.work.mkdir(parents=True);self.proof=self.work/'proof.json';self.current=self.base/'releases/core';self.candidate=self.base/'releases/final';self.original=self.base/'releases/original';self.dpkg=self.root/'dpkg'
        for path in [self.current,self.candidate,self.original,self.proc,self.base/'runtime/node-v1/bin',self.base/'modules/mihomo/v1',self.etc/'systemd/system',self.etc/'systemd/journald.conf.d',self.etc/'freedomgate',self.root/'state']:path.mkdir(parents=True,exist_ok=True)
        (self.base/'current').symlink_to(self.current);(self.base/'runtime/node').symlink_to('node-v1');self.node=self.base/'runtime/node-v1/bin/node';self.node.write_text('node fixture');self.node.chmod(0o755);self.binary=self.base/'modules/mihomo/v1/mihomo';self.binary.write_text('module fixture');self.binary.chmod(0o755);(self.base/'modules/mihomo/current').symlink_to('v1');self.dpkg.write_text('packages fixture')
        for unit in module.UNITS:(self.etc/'systemd/system'/unit).write_text('[Service]\n')
        (self.etc/'freedomgate/freedomgate.env').write_text('PORT=80\n');(self.etc/'systemd/journald.conf.d/freedomgate.conf').write_text('[Journal]\n')
        for release in [self.current,self.candidate]:
            (release/'server').mkdir();(release/'server/app.js').write_text('verified application fixture');write_metadata(release,{'commit':COMMIT,'localChanges':False,'version':'0.2.8','source':'archive',**({'updatePhase':'modules-pending','moduleSourceCommit':'a'*40} if release==self.current else {})})
        (self.current/'.install-ready.json').write_text('{}')
        for pid in ['100','101']:
            folder=self.proc/pid;folder.mkdir();(folder/'cwd').symlink_to(self.current if pid=='100' else self.root);(folder/'exe').symlink_to(self.node);(folder/'stat').write_text(pid+' (fixture) '+' '.join(['S']+['0']*18+['123']))
        self.active=True;self.pid='100';self.activation=module.Activation(self.base,self.etc,self.proc,self.run,self.dpkg)
    def run(self,args,**kwargs):
        pid=self.pid if args[2]=='freedomgate.service' else '101'
        return subprocess.CompletedProcess(args,0,stdout=f'MainPID={pid}\nActiveState={"active" if self.active else "inactive"}\nSubState={"running" if self.active else "dead"}\nExecMainStartTimestampMonotonic=123\n')
    def capture(self):assert self.activation.capture(self.proof,COMMIT)
    def check(self):return self.activation.check(self.proof,self.candidate,COMMIT)
    def shell(self,health=True):
        bins=self.root/'commands';bins.mkdir();systemctl=bins/'systemctl';systemctl.write_text('#!/bin/sh\ncase "$2" in freedomgate.service) pid=100;; *) pid=101;; esac\nprintf "MainPID=%s\\nActiveState=active\\nSubState=running\\nExecMainStartTimestampMonotonic=123\\n" "$pid"\n');systemctl.chmod(0o755)
        source=(ROOT/'scripts/install.sh').read_text();fragment=source[source.index('reuse_activation=0\n'):source.index('if [ "$ready" = 1 ] && [ "$install_phase" = full ];then python3 scripts/ready-release.py complete')]
        fragment=fragment.replace('/opt/freedomgate',str(self.base)).replace('/var/lib/freedomgate',str(self.root/'state')).replace('/etc/',str(self.etc)+'/')
        # Shell functions log actual control requests, Python runs the real checker.
        prelude=f'''set -eu
cd "{ROOT}"
activation_proof="{self.proof}"
release_dir="{self.candidate}"
FREEDOMGATE_UPDATER_COMMIT={COMMIT}
install_backup="{self.work}"
node_dir="{self.base}/runtime/node"
activation_started=0
update_stage() {{ printf 'STAGE:%s\\n' "$1"; }}
systemctl() {{ printf 'CONTROL:%s\\n' "$*"; }}
journalctl() {{ :; }}
chown() {{ :; }}
activate_release() {{ rm "{self.base}/current"; ln -s "$1" "{self.base}/current"; }}
restart_gateway() {{ systemctl restart freedomgate-network.service freedomgate.service; }}
wait_for_admin() {{ return {0 if health else 1}; }}
python3() {{
 if [ "$1" = scripts/update-activation.py ];then
  shift
  command "{sys.executable}" "{ROOT}/scripts/update-activation.py" "$@" --base "{self.base}" --etc "{self.etc}" --proc "{self.proc}" --dpkg "{self.dpkg}"
 else printf 'TRANSACTION:%s\\n' "$*";fi
}}
'''
        return subprocess.run(['sh','-c',prelude+fragment],env={**os.environ,'PATH':str(bins)+os.pathsep+os.environ['PATH']},capture_output=True,text=True,timeout=20)

class ActivationTests(unittest.TestCase):
    def setUp(self):self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name).resolve();self.f=Fixture(self.root/'default')
    def tearDown(self):self.temp.cleanup()
    def test_identical_bundle_finalizes_without_switch_and_preserves_manifest(self):
        f=self.f;manifest=(f.current/'release-manifest.json').read_bytes();f.capture();self.assertEqual(stat.S_IMODE(f.proof.stat().st_mode),0o600);self.assertTrue(f.check());f.activation.finalize(f.proof,f.candidate,COMMIT)
        self.assertEqual((f.base/'current').resolve(),f.current);self.assertFalse(f.candidate.exists());self.assertTrue(f.original.exists());self.assertNotIn('updatePhase',verify(f.current,strict=False));self.assertNotIn('moduleSourceCommit',json.loads((f.current/'system-release.json').read_text()));self.assertEqual((f.current/'release-manifest.json').read_bytes(),manifest)
    def test_app_or_bundle_changed_requires_activation_even_with_same_commit(self):
        f=self.f;f.capture();(f.candidate/'server/app.js').write_text('changed module bytes');write_metadata(f.candidate,{'commit':COMMIT,'localChanges':False});self.assertFalse(f.check());self.assertEqual((f.base/'current').resolve(),f.current)
    def test_runtime_changes_cannot_skip_activation(self):
        changes={
          'module-bytes':lambda f:f.binary.write_text('new binary'),
          'module-mode':lambda f:f.binary.chmod(0o644),
          'module-file-added':lambda f:(f.binary.parent/'lua').write_text('new script'),
          'node':lambda f:f.node.write_text('new node'),
          'unit':lambda f:(f.etc/'systemd/system/freedomgate.service').write_text('changed unit'),
          'env':lambda f:(f.etc/'freedomgate/freedomgate.env').write_text('PORT=8080'),
          'packages':lambda f:f.dpkg.write_text('new package'),
          'service-stopped':lambda f:setattr(f,'active',False),
          'new-module':lambda f:shutil.copytree(f.binary.parent,f.base/'modules/new/current'),
        }
        for name,change in changes.items():
            with self.subTest(name=name):
                f=Fixture(self.root/name);f.capture();change(f);self.assertFalse(f.check());self.assertIn('updatePhase',json.loads((f.current/'system-release.json').read_text()));self.assertTrue(f.candidate.exists())
    def test_module_link_and_same_content_replacement_are_detected(self):
        f=self.f;f.capture();folder=f.base/'modules/mihomo/v2';shutil.copytree(f.binary.parent,folder);link=f.base/'modules/mihomo/current';link.unlink();link.symlink_to('v2');self.assertFalse(f.check())
        f=Fixture(self.root/'replacement');f.capture();value=f.binary.read_bytes();f.binary.unlink();f.binary.write_bytes(value);f.binary.chmod(0o755);self.assertFalse(f.check())
    def test_noop_permissions_and_global_module_inventory_do_not_force_restart(self):
        f=self.f;f.capture();f.node.chmod(0o755);f.binary.parent.chmod(0o755);(f.base/'modules/manifest.json').write_text('inventory rewritten by verified reuse');self.assertTrue(f.check())
    def test_current_link_or_service_generation_changed_requires_activation(self):
        f=self.f;f.capture();(f.proc/'100/stat').write_text('100 (fixture) '+' '.join(['S']+['0']*18+['999']));self.assertFalse(f.check())
        f=Fixture(self.root/'link');f.capture();(f.base/'current').unlink();(f.base/'current').symlink_to(f.original);self.assertFalse(f.check())
    def test_missing_corrupt_or_public_proof_is_conservative(self):
        f=self.f;self.assertFalse(f.check())
        for text in ['broken','[]','{}']:
            f.proof.write_text(text);f.proof.chmod(0o600);self.assertFalse(f.check())
        f.capture();f.proof.chmod(0o644);self.assertFalse(f.check())
    def test_candidate_corruption_or_unknown_inputs_never_finalize(self):
        f=self.f;f.capture();(f.candidate/'server/app.js').write_text('corrupt');self.assertRaises(ValueError,f.check);self.assertTrue(f.candidate.exists())
        f=Fixture(self.root/'extra');f.capture();(f.current/'server/unknown.js').write_text('unrecorded');self.assertFalse(f.check())
    def test_finalize_rechecks_receipt_and_has_no_partial_effect_on_failure(self):
        f=self.f;f.capture();self.assertTrue(f.check());before=(f.current/'system-release.json').read_bytes();f.binary.write_text('changed after health');self.assertRaises(ValueError,f.activation.finalize,f.proof,f.candidate,COMMIT);self.assertEqual((f.current/'system-release.json').read_bytes(),before);self.assertTrue(f.candidate.exists())
        f=Fixture(self.root/'candidate-change');f.capture();self.assertTrue(f.check());(f.candidate/'server/app.js').write_text('changed after comparison');self.assertRaises(ValueError,f.activation.finalize,f.proof,f.candidate,COMMIT);self.assertIn('updatePhase',json.loads((f.current/'system-release.json').read_text()))
    def test_finalizer_requires_successful_check_and_rejects_external_candidate(self):
        f=self.f;f.capture();self.assertRaises(ValueError,f.activation.finalize,f.proof,f.candidate,COMMIT);self.assertRaises(ValueError,f.activation.check,f.proof,self.root,COMMIT)
    def test_nested_module_alias_cannot_hide_runtime_mutation(self):
        f=self.f;f.capture();(f.binary.parent/'alias').symlink_to(f.node);self.assertFalse(f.check())
    def test_proof_alias_is_not_trusted(self):
        f=self.f;f.capture();other=f.work/'original-proof.json';f.proof.rename(other);f.proof.symlink_to(other.name);self.assertFalse(f.check())
    def test_env_is_fingerprinted_without_exposing_its_contents(self):
        f=self.f;secret='PRIVATE_ENV_FIXTURE_TOKEN';(f.etc/'freedomgate/freedomgate.env').write_text('TOKEN='+secret);f.capture();self.assertNotIn(secret,f.proof.read_text());self.assertTrue(f.check())
    def test_file_change_during_capture_verification_is_rejected(self):
        from unittest.mock import patch
        f=self.f;original=module.verify
        def mutate(root,**kwargs):
            value=original(root,**kwargs);(root/'server/app.js').write_text('modified during verification');return value
        with patch.object(module,'verify',side_effect=mutate):self.assertRaises(ValueError,f.capture)
        self.assertFalse(f.proof.exists())
    def test_regular_release_does_not_create_activation_proof(self):
        f=self.f;write_metadata(f.current,{'commit':COMMIT,'localChanges':False});self.assertFalse(f.activation.capture(f.proof,COMMIT));self.assertFalse(f.proof.exists())
    def test_custom_env_and_inactive_service_disable_optimization(self):
        f=self.f;f.active=False;self.assertRaises(ValueError,f.capture);self.assertFalse(f.proof.exists());f.active=True;(f.etc/'systemd/system/freedomgate.service').write_text('EnvironmentFile=/custom/private.env');self.assertRaises(ValueError,f.capture);self.assertFalse(f.proof.exists())
    def test_real_shell_reuses_healthy_identical_core_without_service_commands(self):
        f=self.f;f.capture();result=f.shell();self.assertEqual(result.returncode,0,result.stderr);self.assertIn('FG_UPDATE_RESTART skipped',result.stdout);self.assertNotIn('CONTROL:',result.stdout);self.assertNotIn('TRANSACTION:',result.stdout);self.assertFalse(f.candidate.exists());self.assertNotIn('updatePhase',verify(f.current,strict=False))
    def test_real_shell_restarts_when_a_module_changed(self):
        f=self.f;f.capture();f.binary.write_text('module updated');result=f.shell();self.assertEqual(result.returncode,0,result.stderr);self.assertEqual(result.stdout.count('CONTROL:restart freedomgate-network.service freedomgate.service'),1);self.assertIn('CONTROL:stop freedomgate.service',result.stdout);self.assertEqual((f.base/'current').resolve(),f.candidate);self.assertIn('updatePhase',verify(f.current,strict=False));self.assertNotIn('FG_UPDATE_RESTART skipped',result.stdout)
    def test_real_shell_health_failure_does_not_mark_partial_as_complete(self):
        f=self.f;f.capture();result=f.shell(health=False);self.assertNotEqual(result.returncode,0);self.assertTrue(f.candidate.exists());self.assertIn('updatePhase',verify(f.current,strict=False));self.assertNotIn('CONTROL:',result.stdout)

if __name__=='__main__':unittest.main()
