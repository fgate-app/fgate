import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
test('installer reuses verified active independent modules offline without changing build pins',()=>{
 const result=spawnSync('python3',['-m','unittest','discover','-s','tests','-p','test_core_module_reuse.py'],{encoding:'utf8',timeout:30000});assert.equal(result.status,0,result.stderr);
 const installer=readFileSync('scripts/install.sh','utf8');assert.match(installer,/prepare-modules\.py --platform "linux-\$arch" --output \/opt\/freedomgate\/modules --reuse-installed/);
 const docker=readFileSync('Dockerfile','utf8');assert.ok(!docker.includes('--reuse-installed'));
});
